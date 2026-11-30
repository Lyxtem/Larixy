// SPDX-License-Identifier: AGPL-3.0-or-later

export interface DeveloperApplicationBot {
	id: string;
	username: string;
	discriminator: string;
	avatar: string | null;
	bio?: string | null;
	token?: string;
	banner?: string | null;
	flags?: number;
}

export interface DeveloperApplicationInstall {
	contexts: Array<string>;
	scopes: Array<string>;
	permissions: string | null;
}

export interface DeveloperApplicationWire {
	id: string;
	name: string;
	description?: string | null;
	icon?: string | null;
	tags?: Array<string>;
	terms_of_service_url?: string | null;
	privacy_policy_url?: string | null;
	install?: DeveloperApplicationInstall;
	team_id?: string | null;
	my_role?: string | null;
	redirect_uris: Array<string>;
	bot_public: boolean;
	bot_require_code_grant: boolean;
	client_secret?: string;
	bot?: DeveloperApplicationBot;
}

export type DeveloperApplicationInput = DeveloperApplicationWire | DeveloperApplication;

export class DeveloperApplication {
	readonly id: string;
	readonly name: string;
	readonly description: string | null;
	readonly icon: string | null;
	readonly tags: Array<string>;
	readonly terms_of_service_url: string | null;
	readonly privacy_policy_url: string | null;
	readonly install: DeveloperApplicationInstall;
	readonly team_id: string | null;
	readonly my_role: string | null;
	readonly redirect_uris: Array<string>;
	readonly bot_public: boolean;
	readonly bot_require_code_grant: boolean;
	readonly client_secret?: string;
	readonly bot?: DeveloperApplicationBot;

	constructor(application: DeveloperApplicationInput) {
		this.id = application.id;
		this.name = application.name;
		this.description = application.description ?? null;
		this.icon = application.icon ?? null;
		this.tags = application.tags ? [...application.tags] : [];
		this.terms_of_service_url = application.terms_of_service_url ?? null;
		this.privacy_policy_url = application.privacy_policy_url ?? null;
		this.install = application.install
			? {
					contexts: [...application.install.contexts],
					scopes: [...application.install.scopes],
					permissions: application.install.permissions ?? null,
				}
			: {contexts: [], scopes: [], permissions: null};
		this.team_id = application.team_id ?? null;
		this.my_role = application.my_role ?? null;
		this.redirect_uris = application.redirect_uris ? [...application.redirect_uris] : [];
		this.bot_public = application.bot_public;
		this.bot_require_code_grant = application.bot_require_code_grant;
		if ('client_secret' in application) {
			this.client_secret = application.client_secret;
		}
		if (application.bot) {
			this.bot = {
				id: application.bot.id,
				username: application.bot.username,
				discriminator: application.bot.discriminator,
				avatar: application.bot.avatar,
				bio: application.bot.bio ?? null,
				token: application.bot.token,
				banner: application.bot.banner ?? null,
				flags: application.bot.flags,
			};
		}
	}

	static from(application: DeveloperApplicationInput): DeveloperApplication {
		return new DeveloperApplication(application);
	}
}
