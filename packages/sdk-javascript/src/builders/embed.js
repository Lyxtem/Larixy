// SPDX-License-Identifier: Apache-2.0

/**
 * A fluent builder for message embeds. `toJSON()` produces the embed
 * object the API expects; builders are accepted anywhere the REST
 * layer and the entities take an embed.
 */
export class EmbedBuilder {
	#data = {};

	setTitle(title) {
		this.#data.title = title;
		return this;
	}

	setDescription(description) {
		this.#data.description = description;
		return this;
	}

	setURL(url) {
		this.#data.url = url;
		return this;
	}

	/** Color as an integer, or a `#RRGGBB` / `RRGGBB` hex string. */
	setColor(color) {
		if (typeof color === 'string') {
			const hex = color.replace(/^#/, '');
			if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
				throw new RangeError(`Invalid embed color: ${color}`);
			}
			this.#data.color = Number.parseInt(hex, 16);
		} else {
			this.#data.color = color;
		}
		return this;
	}

	setTimestamp(when = new Date()) {
		const date = when instanceof Date ? when : new Date(when);
		this.#data.timestamp = date.toISOString();
		return this;
	}

	/** @param {{name: string, url?: string, iconUrl?: string}} author */
	setAuthor(author) {
		this.#data.author = {name: author.name, url: author.url, icon_url: author.iconUrl};
		return this;
	}

	/** @param {{text: string, iconUrl?: string}} footer */
	setFooter(footer) {
		this.#data.footer = {text: footer.text, icon_url: footer.iconUrl};
		return this;
	}

	setImage(url) {
		this.#data.image = {url};
		return this;
	}

	setThumbnail(url) {
		this.#data.thumbnail = {url};
		return this;
	}

	/** @param {{name: string, value: string, inline?: boolean}} field */
	addField(field) {
		this.#data.fields = [...(this.#data.fields ?? []), field];
		return this;
	}

	addFields(...fields) {
		for (const field of fields) {
			this.addField(field);
		}
		return this;
	}

	setFields(...fields) {
		this.#data.fields = [...fields];
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON() {
		return {...this.#data, fields: this.#data.fields ? [...this.#data.fields] : undefined};
	}

	/** Build one embed from plain data (or return a builder as-is). */
	static from(data) {
		if (data instanceof EmbedBuilder) {
			return data;
		}
		const builder = new EmbedBuilder();
		builder.#data = {...data};
		return builder;
	}
}

/** Normalize an embed given as data or builder into API data. */
export function embedToJSON(embed) {
	return embed instanceof EmbedBuilder ? embed.toJSON() : embed;
}
