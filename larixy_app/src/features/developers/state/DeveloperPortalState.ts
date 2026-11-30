// SPDX-License-Identifier: AGPL-3.0-or-later

import {Endpoints} from '@app/features/app/constants/Endpoints';
import {ResettableStates} from '@app/features/app/state/ResettableStates';
import {
	DeveloperApplication,
	type DeveloperApplicationInput,
} from '@app/features/devtools/models/DeveloperApplication';
import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';
import type {TeamRole} from '@larixy/constants/src/DeveloperConstants';
import type {
	DirectoryListingResponse,
	PublicDirectoryEntry,
} from '@larixy/schema/src/domains/developer/ApplicationDirectorySchemas';
import type {TeamResponse} from '@larixy/schema/src/domains/developer/DeveloperTeamSchemas';
import type {
	ApplicationAnalyticsResponse,
	ApplicationVerificationResponse,
} from '@larixy/schema/src/domains/oauth/OAuthSchemas';
import {makeAutoObservable, runInAction} from 'mobx';

const logger = new Logger('DeveloperPortalState');

export interface ApplicationInstallSettingsBody {
	contexts: Array<'guild' | 'user'>;
	scopes: Array<string>;
	permissions: string | null;
}

export interface AuthorizationUrlBody {
	scope?: string;
	permissions?: string;
	redirect_uri?: string;
	guild_id?: string;
	disable_guild_select?: boolean;
}

class DeveloperPortalState {
	applicationsById: Record<string, DeveloperApplication> = {};
	applicationOrder: Array<string> = [];
	teamsById: Record<string, TeamResponse> = {};
	teamOrder: Array<string> = [];
	analyticsByAppId: Record<string, ApplicationAnalyticsResponse> = {};
	verificationByAppId: Record<string, ApplicationVerificationResponse> = {};
	directoryByAppId: Record<string, DirectoryListingResponse> = {};
	publicDirectory: Array<PublicDirectoryEntry> | null = null;
	isLoadingList = false;
	isLoadingDetail = false;
	error: string | null = null;
	hasLoadedList = false;

	constructor() {
		makeAutoObservable(
			this,
			{
				fetchApplications: false,
				fetchApplication: false,
				fetchTeams: false,
				fetchTeam: false,
			},
			{autoBind: true},
		);
	}

	reset(): void {
		this.applicationsById = {};
		this.applicationOrder = [];
		this.teamsById = {};
		this.teamOrder = [];
		this.analyticsByAppId = {};
		this.verificationByAppId = {};
		this.directoryByAppId = {};
		this.publicDirectory = null;
		this.isLoadingList = false;
		this.isLoadingDetail = false;
		this.error = null;
		this.hasLoadedList = false;
	}

	get applications(): Array<DeveloperApplication> {
		return this.applicationOrder
			.map((id) => this.applicationsById[id])
			.filter((application): application is DeveloperApplication => Boolean(application));
	}

	get teams(): Array<TeamResponse> {
		return this.teamOrder
			.map((id) => this.teamsById[id])
			.filter((team): team is TeamResponse => Boolean(team));
	}

	getApplication(applicationId: string): DeveloperApplication | null {
		return this.applicationsById[applicationId] ?? null;
	}

	getTeam(teamId: string): TeamResponse | null {
		return this.teamsById[teamId] ?? null;
	}

	cacheApplication(application: DeveloperApplicationInput): DeveloperApplication {
		const existing = this.applicationsById[application.id];
		const merged: DeveloperApplicationInput = {
			...application,
			client_secret: application.client_secret ?? existing?.client_secret,
			bot: application.bot
				? {...application.bot, token: application.bot.token ?? existing?.bot?.token}
				: existing?.bot,
		};
		const model = DeveloperApplication.from(merged);
		this.applicationsById[application.id] = model;
		if (!this.applicationOrder.includes(application.id)) {
			this.applicationOrder = [...this.applicationOrder, application.id];
		}
		return model;
	}

	cacheTeam(team: TeamResponse): TeamResponse {
		const existing = this.teamsById[team.id];
		const merged: TeamResponse = team.members ? team : {...team, members: existing?.members};
		this.teamsById[team.id] = merged;
		if (!this.teamOrder.includes(team.id)) {
			this.teamOrder = [...this.teamOrder, team.id];
		}
		return merged;
	}

	async fetchApplications(): Promise<void> {
		this.isLoadingList = true;
		this.error = null;
		try {
			const response = await http.get<Array<DeveloperApplicationInput>>(Endpoints.OAUTH_APPLICATIONS_LIST);
			runInAction(() => {
				const ids: Array<string> = [];
				for (const application of response.body) {
					this.cacheApplication(application);
					ids.push(application.id);
				}
				// Keep previously known applications (e.g. just created) that the list may not include yet.
				for (const id of this.applicationOrder) {
					if (!ids.includes(id)) {
						ids.push(id);
					}
				}
				this.applicationOrder = ids;
				this.hasLoadedList = true;
			});
		} catch (err) {
			logger.error('Failed to fetch applications', err);
			runInAction(() => {
				this.error = 'load_failed';
			});
		} finally {
			runInAction(() => {
				this.isLoadingList = false;
			});
		}
	}

	async fetchApplication(applicationId: string): Promise<DeveloperApplication | null> {
		this.isLoadingDetail = true;
		this.error = null;
		try {
			const response = await http.get<DeveloperApplicationInput>(Endpoints.OAUTH_APPLICATION(applicationId));
			let model: DeveloperApplication | null = null;
			runInAction(() => {
				model = this.cacheApplication(response.body);
			});
			return model;
		} catch (err) {
			logger.error('Failed to fetch application', err);
			runInAction(() => {
				this.error = 'load_failed';
			});
			return null;
		} finally {
			runInAction(() => {
				this.isLoadingDetail = false;
			});
		}
	}

	async updateApplication(
		applicationId: string,
		patch: Record<string, unknown>,
	): Promise<DeveloperApplication | null> {
		const response = await http.patch<DeveloperApplicationInput>(Endpoints.OAUTH_APPLICATION(applicationId), {
			body: patch,
		});
		let model: DeveloperApplication | null = null;
		runInAction(() => {
			model = this.cacheApplication(response.body);
		});
		return model;
	}

	async updateBotProfile(applicationId: string, patch: Record<string, unknown>): Promise<void> {
		await http.patch(Endpoints.OAUTH_APPLICATION_BOT_PROFILE(applicationId), {body: patch});
		await this.fetchApplication(applicationId);
	}

	async updateInstallation(
		applicationId: string,
		body: ApplicationInstallSettingsBody,
	): Promise<DeveloperApplication | null> {
		const response = await http.put<DeveloperApplicationInput>(
			Endpoints.OAUTH_APPLICATION_INSTALLATION(applicationId),
			{body},
		);
		let model: DeveloperApplication | null = null;
		runInAction(() => {
			model = this.cacheApplication(response.body);
		});
		return model;
	}

	async updateIcon(applicationId: string, icon: string | null): Promise<DeveloperApplication | null> {
		const response = await http.post<DeveloperApplicationInput>(Endpoints.OAUTH_APPLICATION_ICON(applicationId), {
			body: {icon},
		});
		let model: DeveloperApplication | null = null;
		runInAction(() => {
			model = this.cacheApplication(response.body);
		});
		return model;
	}

	async generateAuthorizationUrl(applicationId: string, body: AuthorizationUrlBody): Promise<string> {
		const response = await http.post<{url: string}>(Endpoints.OAUTH_APPLICATION_AUTHORIZATION_URL(applicationId), {
			body,
		});
		return response.body.url;
	}

	async resetClientSecret(applicationId: string): Promise<string | null> {
		const response = await http.post<{client_secret?: string}>(
			Endpoints.OAUTH_APPLICATION_CLIENT_SECRET_RESET(applicationId),
			{body: {}},
		);
		const secret = response.body.client_secret ?? null;
		if (secret) {
			runInAction(() => {
				const existing = this.applicationsById[applicationId];
				if (existing) {
					this.cacheApplication({...existing, client_secret: secret});
				}
			});
		}
		return secret;
	}

	async resetBotToken(applicationId: string): Promise<string | null> {
		const response = await http.post<{token?: string}>(Endpoints.OAUTH_APPLICATION_BOT_TOKEN_RESET(applicationId), {
			body: {},
		});
		const token = response.body.token ?? null;
		if (token) {
			runInAction(() => {
				const existing = this.applicationsById[applicationId];
				if (existing?.bot) {
					this.cacheApplication({...existing, bot: {...existing.bot, token}});
				}
			});
		}
		return token;
	}

	async deleteApplication(applicationId: string): Promise<void> {
		await http.delete(Endpoints.OAUTH_APPLICATION(applicationId), {body: {}});
		runInAction(() => {
			delete this.applicationsById[applicationId];
			this.applicationOrder = this.applicationOrder.filter((id) => id !== applicationId);
			delete this.analyticsByAppId[applicationId];
			delete this.verificationByAppId[applicationId];
			delete this.directoryByAppId[applicationId];
		});
	}

	async transferApplication(applicationId: string, teamId: string | null): Promise<DeveloperApplication | null> {
		const response = await http.patch<DeveloperApplicationInput>(Endpoints.OAUTH_APPLICATION_OWNER(applicationId), {
			body: {team_id: teamId},
		});
		let model: DeveloperApplication | null = null;
		runInAction(() => {
			model = this.cacheApplication(response.body);
		});
		return model;
	}

	async fetchTeams(): Promise<void> {
		try {
			const response = await http.get<Array<TeamResponse>>(Endpoints.OAUTH_TEAMS);
			runInAction(() => {
				const ids: Array<string> = [];
				for (const team of response.body) {
					this.cacheTeam(team);
					ids.push(team.id);
				}
				this.teamOrder = ids;
			});
		} catch (err) {
			logger.error('Failed to fetch teams', err);
		}
	}

	async fetchTeam(teamId: string): Promise<TeamResponse | null> {
		try {
			const response = await http.get<TeamResponse>(Endpoints.OAUTH_TEAM(teamId));
			let team: TeamResponse | null = null;
			runInAction(() => {
				team = this.cacheTeam(response.body);
			});
			return team;
		} catch (err) {
			logger.error('Failed to fetch team', err);
			return null;
		}
	}

	async createTeam(name: string): Promise<TeamResponse> {
		const response = await http.post<TeamResponse>(Endpoints.OAUTH_TEAMS, {body: {name}});
		let team: TeamResponse = response.body;
		runInAction(() => {
			team = this.cacheTeam(response.body);
		});
		return team;
	}

	async updateTeam(teamId: string, name: string): Promise<TeamResponse> {
		const response = await http.patch<TeamResponse>(Endpoints.OAUTH_TEAM(teamId), {body: {name}});
		let team: TeamResponse = response.body;
		runInAction(() => {
			team = this.cacheTeam(response.body);
		});
		return team;
	}

	async deleteTeam(teamId: string): Promise<void> {
		await http.delete(Endpoints.OAUTH_TEAM(teamId), {body: {}});
		runInAction(() => {
			delete this.teamsById[teamId];
			this.teamOrder = this.teamOrder.filter((id) => id !== teamId);
		});
		await this.fetchApplications();
	}

	async addTeamMember(teamId: string, userId: string, role: Exclude<TeamRole, 'owner'>): Promise<TeamResponse> {
		const response = await http.post<TeamResponse>(Endpoints.OAUTH_TEAM_MEMBERS(teamId), {
			body: {user_id: userId, role},
		});
		let team: TeamResponse = response.body;
		runInAction(() => {
			team = this.cacheTeam(response.body);
		});
		return team;
	}

	async updateTeamMemberRole(
		teamId: string,
		userId: string,
		role: Exclude<TeamRole, 'owner'>,
	): Promise<TeamResponse> {
		const response = await http.patch<TeamResponse>(Endpoints.OAUTH_TEAM_MEMBER(teamId, userId), {body: {role}});
		let team: TeamResponse = response.body;
		runInAction(() => {
			team = this.cacheTeam(response.body);
		});
		return team;
	}

	async removeTeamMember(teamId: string, userId: string): Promise<TeamResponse> {
		const response = await http.delete<TeamResponse>(Endpoints.OAUTH_TEAM_MEMBER(teamId, userId), {body: {}});
		let team: TeamResponse = response.body;
		runInAction(() => {
			team = this.cacheTeam(response.body);
		});
		return team;
	}

	async fetchAnalytics(applicationId: string): Promise<ApplicationAnalyticsResponse | null> {
		try {
			const response = await http.get<ApplicationAnalyticsResponse>(
				Endpoints.OAUTH_APPLICATION_ANALYTICS(applicationId),
			);
			runInAction(() => {
				this.analyticsByAppId[applicationId] = response.body;
			});
			return response.body;
		} catch (err) {
			logger.error('Failed to fetch analytics', err);
			return null;
		}
	}

	async fetchVerification(applicationId: string): Promise<ApplicationVerificationResponse | null> {
		try {
			const response = await http.get<ApplicationVerificationResponse>(
				Endpoints.OAUTH_APPLICATION_VERIFICATION(applicationId),
			);
			runInAction(() => {
				this.verificationByAppId[applicationId] = response.body;
			});
			return response.body;
		} catch (err) {
			logger.error('Failed to fetch verification', err);
			return null;
		}
	}

	async fetchDirectory(applicationId: string): Promise<DirectoryListingResponse | null> {
		try {
			const response = await http.get<DirectoryListingResponse>(
				Endpoints.OAUTH_APPLICATION_DIRECTORY(applicationId),
			);
			runInAction(() => {
				this.directoryByAppId[applicationId] = response.body;
			});
			return response.body;
		} catch (err) {
			logger.error('Failed to fetch directory listing', err);
			return null;
		}
	}

	async submitDirectory(applicationId: string): Promise<DirectoryListingResponse> {
		const response = await http.post<DirectoryListingResponse>(
			Endpoints.OAUTH_APPLICATION_DIRECTORY_SUBMIT(applicationId),
			{body: {}},
		);
		runInAction(() => {
			this.directoryByAppId[applicationId] = response.body;
		});
		return response.body;
	}

	async unlistDirectory(applicationId: string): Promise<DirectoryListingResponse> {
		const response = await http.post<DirectoryListingResponse>(
			Endpoints.OAUTH_APPLICATION_DIRECTORY_UNLIST(applicationId),
			{body: {}},
		);
		runInAction(() => {
			this.directoryByAppId[applicationId] = response.body;
		});
		return response.body;
	}

	async fetchPublicDirectory(): Promise<void> {
		try {
			const response = await http.get<Array<PublicDirectoryEntry>>(Endpoints.APPLICATIONS_DIRECTORY);
			runInAction(() => {
				this.publicDirectory = response.body;
			});
		} catch (err) {
			logger.error('Failed to fetch public directory', err);
		}
	}
}

const developerPortalState = new DeveloperPortalState();
ResettableStates.register(developerPortalState, () => developerPortalState.reset());
export default developerPortalState;
