// SPDX-License-Identifier: Apache-2.0

import type {RichEmbedRequest} from '../types/api.generated';

export type EmbedData = RichEmbedRequest;

export interface EmbedField {
	name: string;
	value: string;
	inline?: boolean;
}

export interface EmbedAuthorOptions {
	name: string;
	url?: string;
	iconUrl?: string;
}

export interface EmbedFooterOptions {
	text: string;
	iconUrl?: string;
}

/**
 * A fluent builder for message embeds. `toJSON()` produces the
 * RichEmbedRequest the API expects; builders are accepted anywhere
 * the REST layer takes an embed.
 */
export class EmbedBuilder {
	private data: EmbedData = {};

	setTitle(title: string): this {
		this.data.title = title;
		return this;
	}

	setDescription(description: string): this {
		this.data.description = description;
		return this;
	}

	setURL(url: string): this {
		this.data.url = url;
		return this;
	}

	/** Color as an integer, or a `#RRGGBB` / `RRGGBB` hex string. */
	setColor(color: number | string): this {
		if (typeof color === 'string') {
			const hex = color.replace(/^#/, '');
			if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
				throw new RangeError(`Invalid embed color: ${color}`);
			}
			this.data.color = Number.parseInt(hex, 16);
		} else {
			this.data.color = color;
		}
		return this;
	}

	setTimestamp(when: Date | number | string = new Date()): this {
		const date = when instanceof Date ? when : new Date(when);
		this.data.timestamp = date.toISOString();
		return this;
	}

	setAuthor(author: EmbedAuthorOptions): this {
		this.data.author = {name: author.name, url: author.url, icon_url: author.iconUrl};
		return this;
	}

	setFooter(footer: EmbedFooterOptions): this {
		this.data.footer = {text: footer.text, icon_url: footer.iconUrl};
		return this;
	}

	setImage(url: string): this {
		this.data.image = {url};
		return this;
	}

	setThumbnail(url: string): this {
		this.data.thumbnail = {url};
		return this;
	}

	addField(field: EmbedField): this {
		this.data.fields = [...(this.data.fields ?? []), field];
		return this;
	}

	addFields(...fields: EmbedField[]): this {
		for (const field of fields) {
			this.addField(field);
		}
		return this;
	}

	setFields(...fields: EmbedField[]): this {
		this.data.fields = [...fields];
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): EmbedData {
		return {...this.data, fields: this.data.fields ? [...this.data.fields] : undefined};
	}

	/** Build one embed from plain data (or return a builder as-is). */
	static from(data: EmbedData | EmbedBuilder): EmbedBuilder {
		if (data instanceof EmbedBuilder) {
			return data;
		}
		const builder = new EmbedBuilder();
		builder.data = {...data};
		return builder;
	}
}

/** Normalize an embed given as data or builder into API data. */
export function embedToJSON(embed: EmbedData | EmbedBuilder): EmbedData {
	return embed instanceof EmbedBuilder ? embed.toJSON() : embed;
}
