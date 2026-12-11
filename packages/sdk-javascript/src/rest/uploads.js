// SPDX-License-Identifier: Apache-2.0

/**
 * The presigned upload flow, encapsulated: plan the uploads with the
 * API, PUT the bytes to the signed URLs (no Authorization header —
 * the signature is the credential), complete the multipart ones, and
 * hand back the attachment references a message payload expects.
 *
 * Requires the instance feature `presigned_attachment_uploads`; when
 * it is off the plan call answers 403 FEATURE_TEMPORARILY_DISABLED
 * and the caller can fall back to a direct multipart message send.
 *
 * A file input is {name, data: Uint8Array | Blob, contentType?,
 * title?, description?}.
 */
export class AttachmentUploader {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	async upload(channelId, files) {
		if (files.length === 0) {
			return [];
		}
		const prepared = await Promise.all(
			files.map(async (file, index) => ({
				file,
				index,
				bytes: file.data instanceof Blob ? new Uint8Array(await file.data.arrayBuffer()) : file.data,
				contentType: file.contentType ?? (file.data instanceof Blob && file.data.type ? file.data.type : 'application/octet-stream'),
			})),
		);

		const plan = await this.#transport.request('POST', `/channels/${channelId}/attachments`, {
			json: {
				attachments: prepared.map(({file, index, bytes, contentType}) => ({
					id: index,
					filename: file.name,
					file_size: bytes.byteLength,
					content_type: contentType,
				})),
			},
		});

		const completions = [];
		const references = [];
		for (const item of plan.attachments) {
			const source = prepared[item.id];
			if (!source) {
				throw new Error(`Upload plan returned an unknown attachment id ${item.id}`);
			}
			if (item.upload_mode === 'singlepart') {
				await this.#put(item.upload_url, source.bytes, source.contentType);
			} else {
				const parts = [...item.parts].sort((a, b) => a.part_number - b.part_number);
				for (const part of parts) {
					const start = (part.part_number - 1) * item.part_size;
					const chunk = source.bytes.subarray(start, Math.min(start + item.part_size, source.bytes.byteLength));
					await this.#put(part.upload_url, chunk, source.contentType);
				}
				completions.push({upload_filename: item.upload_filename, upload_id: item.upload_id});
			}
			references.push({
				id: item.id,
				filename: item.filename,
				content_type: item.content_type,
				file_size: item.file_size,
				upload_filename: item.upload_filename,
				title: source.file.title,
				description: source.file.description,
			});
		}

		if (completions.length > 0) {
			await this.#transport.request('POST', `/channels/${channelId}/attachments/complete`, {
				json: {uploads: completions},
			});
		}
		return references;
	}

	async #put(url, bytes, contentType) {
		const res = await this.#transport.fetchRaw(url, {
			method: 'PUT',
			headers: {'content-type': contentType},
			body: bytes,
		});
		if (!res.ok) {
			throw new Error(`Attachment upload failed: HTTP ${res.status}`);
		}
	}
}
