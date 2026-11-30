// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {AppAvatar, Chip, ModuleHeader} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {getApplicationIconUrl} from '@app/features/developers/utils/DeveloperPortalUtils';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {ArrowRightIcon, GaugeIcon, LightningIcon, PlusIcon, ShieldCheckIcon, UsersIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'My applications',
	comment: 'Title of the developer portal home.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Build bots and integrations for Larixy communities. Pick an application to manage it, or create a new one.',
	comment: 'Subtitle of the developer portal home.',
});
const NEW_APPLICATION_DESCRIPTOR = msg({
	message: 'New application',
	comment: 'Button label in the developer portal.',
});
const OUR_PROMISE_DESCRIPTOR = msg({
	message: 'Our promise to developers',
	comment: 'Heading of the promise card in the developer portal.',
});
const PROMISE_NO_REVIEW_TITLE_DESCRIPTOR = msg({
	message: 'No intent review, no verification cap',
	comment: 'Promise item title in the developer portal.',
});
const PROMISE_NO_REVIEW_BODY_DESCRIPTOR = msg({
	message:
		'Your bot works in every server from day one. Verification comes from real activity: 100 servers, no documents.',
	comment: 'Promise item body in the developer portal.',
});
const PROMISE_LIMITS_TITLE_DESCRIPTOR = msg({
	message: 'Published, generous API limits',
	comment: 'Promise item title in the developer portal.',
});
const PROMISE_LIMITS_BODY_DESCRIPTOR = msg({
	message: 'Rate limits are public and observable in every response header, so you can plan around them.',
	comment: 'Promise item body in the developer portal.',
});
const PROMISE_TEAMS_TITLE_DESCRIPTOR = msg({
	message: 'Teams included',
	comment: 'Promise item title in the developer portal.',
});
const PROMISE_TEAMS_BODY_DESCRIPTOR = msg({
	message: 'Share applications with your team and hand ownership over without sharing a password.',
	comment: 'Promise item body in the developer portal.',
});
const TEAM_APPLICATION_DESCRIPTOR = msg({
	message: 'Team application',
	comment: 'Label shown on application cards owned by a team.',
});
const PERSONAL_APPLICATION_DESCRIPTOR = msg({
	message: 'Personal application',
	comment: 'Label shown on application cards owned by the user.',
});
const PUBLIC_BOT_DESCRIPTOR = msg({
	message: 'Public bot',
	comment: 'Chip shown on application cards with a public bot.',
});
const PRIVATE_BOT_DESCRIPTOR = msg({
	message: 'Private bot',
	comment: 'Chip shown on application cards with a private bot.',
});
const NO_APPLICATIONS_DESCRIPTOR = msg({
	message: 'No applications yet. Create your first one to get a bot token and start building.',
	comment: 'Empty state in the developer portal.',
});
const TEAMS_TITLE_DESCRIPTOR = msg({
	message: 'My teams',
	comment: 'Section title in the developer portal home.',
});
const NEW_TEAM_DESCRIPTOR = msg({
	message: 'New team',
	comment: 'Button label in the developer portal.',
});
const NO_TEAMS_DESCRIPTOR = msg({
	message: 'No teams yet. A team lets you share applications with other people and split roles.',
	comment: 'Empty state for the teams section in the developer portal.',
});
const MEMBERS_DESCRIPTOR = msg({
	message: 'members',
	comment: 'Suffix for a team member count in the developer portal. The count is shown before this word.',
});
const APPLICATIONS_SUFFIX_DESCRIPTOR = msg({
	message: 'applications',
	comment: 'Suffix for a team application count in the developer portal. The count is shown before this word.',
});
const GETTING_STARTED_DESCRIPTOR = msg({
	message: 'Getting started',
	comment: 'Section title in the developer portal home.',
});
const STEP_ONE_DESCRIPTOR = msg({
	message: '1. Create an application and copy its bot token from the Bot module.',
	comment: 'Getting started step in the developer portal.',
});
const STEP_TWO_DESCRIPTOR = msg({
	message: '2. Install the SDK: the official TypeScript SDK covers REST and the gateway with typed events.',
	comment: 'Getting started step in the developer portal.',
});
const STEP_THREE_DESCRIPTOR = msg({
	message: '3. Use the Installation module to generate an invite link and add the bot to a server.',
	comment: 'Getting started step in the developer portal.',
});
const STEP_FOUR_DESCRIPTOR = msg({
	message: '4. Reach 100 servers to become verified, then submit the application to the public Directory.',
	comment: 'Getting started step in the developer portal.',
});
const DIRECTORY_TITLE_DESCRIPTOR = msg({
	message: 'Public directory',
	comment: 'Section title in the developer portal home.',
});
const DIRECTORY_SUBTITLE_DESCRIPTOR = msg({
	message: 'Approved applications anyone can discover and install.',
	comment: 'Section subtitle in the developer portal home.',
});
const SERVERS_SUFFIX_DESCRIPTOR = msg({
	message: 'servers',
	comment: 'Suffix for a server count in the developer portal. The count is shown before this word.',
});
const VERIFIED_DESCRIPTOR = msg({
	message: 'Verified',
	comment: 'Badge label in the developer portal.',
});

interface DeveloperListScreenProps {
	onSelectApplication: (applicationId: string) => void;
	onNewApplication: () => void;
	onSelectTeam: (teamId: string) => void;
	onNewTeam: () => void;
}

export const DeveloperListScreen: React.FC<DeveloperListScreenProps> = observer(
	({onSelectApplication, onNewApplication, onSelectTeam, onNewTeam}) => {
		const {i18n} = useLingui();
		const store = DeveloperPortalState;
		const applications: Array<DeveloperApplication> = store.applications;
		const teams = store.teams;
		const publicDirectory = store.publicDirectory;

		useEffect(() => {
			void store.fetchPublicDirectory();
		}, [store]);

		return (
			<>
				<div className={styles.pageHead}>
					<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
					<div className={styles.btnRow}>
						<Button variant="secondary" onClick={onNewTeam} leftIcon={<PlusIcon size={16} />}>
							{i18n._(NEW_TEAM_DESCRIPTOR)}
						</Button>
						<Button variant="primary" onClick={onNewApplication} leftIcon={<PlusIcon size={16} />}>
							{i18n._(NEW_APPLICATION_DESCRIPTOR)}
						</Button>
					</div>
				</div>

				<div className={styles.sectionTitle}>
					{i18n._(TITLE_DESCRIPTOR)} ({applications.length})
				</div>
				{store.isLoadingList && applications.length === 0 ? (
					<div className={styles.emptyState}>…</div>
				) : applications.length === 0 ? (
					<div className={styles.emptyState}>{i18n._(NO_APPLICATIONS_DESCRIPTOR)}</div>
				) : (
					<div className={styles.appList}>
						{applications.map((application) => {
							const ownerTeam = application.team_id
								? (teams.find((team) => team.id === application.team_id) ?? null)
								: null;
							return (
								<button
									key={application.id}
									type="button"
									className={styles.appCard}
									onClick={() => onSelectApplication(application.id)}
								>
									<AppAvatar application={application} large />
									<span className={styles.appCardMain}>
										<span className={styles.appCardName}>
											{application.name}
											{application.bot ? (
												<Chip tone={application.bot_public ? 'green' : 'gray'}>
													{application.bot_public
														? i18n._(PUBLIC_BOT_DESCRIPTOR)
														: i18n._(PRIVATE_BOT_DESCRIPTOR)}
												</Chip>
											) : null}
											{ownerTeam ? (
												<Chip>
													<UsersIcon size={11} />
													{ownerTeam.name}
												</Chip>
											) : null}
										</span>
										<span className={styles.appCardId}>
											ID: {application.id}
											{application.bot
												? ` · @${application.bot.username}#${application.bot.discriminator}`
												: ''}
										</span>
										<span className={styles.appCardMeta}>
											{application.description ??
												(application.team_id
													? i18n._(TEAM_APPLICATION_DESCRIPTOR)
													: i18n._(PERSONAL_APPLICATION_DESCRIPTOR))}
										</span>
									</span>
									<span className={styles.appCardArrow}>
										<ArrowRightIcon size={18} />
									</span>
								</button>
							);
						})}
					</div>
				)}

				<div className={styles.promiseCard}>
					<div className={styles.cardTitle}>
						<LightningIcon size={17} />
						{i18n._(OUR_PROMISE_DESCRIPTOR)}
					</div>
					<div className={styles.promiseGrid}>
						<div className={styles.promiseItem}>
							<ShieldCheckIcon size={20} style={{flexShrink: 0, marginTop: 2}} />
							<span>
								<strong>{i18n._(PROMISE_NO_REVIEW_TITLE_DESCRIPTOR)}</strong>
								{i18n._(PROMISE_NO_REVIEW_BODY_DESCRIPTOR)}
							</span>
						</div>
						<div className={styles.promiseItem}>
							<GaugeIcon size={20} style={{flexShrink: 0, marginTop: 2}} />
							<span>
								<strong>{i18n._(PROMISE_LIMITS_TITLE_DESCRIPTOR)}</strong>
								{i18n._(PROMISE_LIMITS_BODY_DESCRIPTOR)}
							</span>
						</div>
						<div className={styles.promiseItem}>
							<UsersIcon size={20} style={{flexShrink: 0, marginTop: 2}} />
							<span>
								<strong>{i18n._(PROMISE_TEAMS_TITLE_DESCRIPTOR)}</strong>
								{i18n._(PROMISE_TEAMS_BODY_DESCRIPTOR)}
							</span>
						</div>
					</div>
				</div>

				<div className={styles.sectionTitle}>
					{i18n._(TEAMS_TITLE_DESCRIPTOR)} ({teams.length})
				</div>
				{teams.length === 0 ? (
					<div className={styles.emptyState}>
						<p>{i18n._(NO_TEAMS_DESCRIPTOR)}</p>
						<div className={styles.btnRow} style={{justifyContent: 'center', marginTop: 12}}>
							<Button variant="secondary" compact onClick={onNewTeam} leftIcon={<PlusIcon size={15} />}>
								{i18n._(NEW_TEAM_DESCRIPTOR)}
							</Button>
						</div>
					</div>
				) : (
					<div className={styles.appList}>
						{teams.map((team) => (
							<button
								key={team.id}
								type="button"
								className={styles.appCard}
								onClick={() => onSelectTeam(team.id)}
							>
								<span className={styles.appCardIcon}>
									<UsersIcon size={26} />
								</span>
								<span className={styles.appCardMain}>
									<span className={styles.appCardName}>{team.name}</span>
									<span className={styles.appCardMeta}>
										{team.member_count} {i18n._(MEMBERS_DESCRIPTOR)} ·{' '}
										{applications.filter((application) => application.team_id === team.id).length}{' '}
										{i18n._(APPLICATIONS_SUFFIX_DESCRIPTOR)}
									</span>
								</span>
								<span className={styles.appCardArrow}>
									<ArrowRightIcon size={18} />
								</span>
							</button>
						))}
					</div>
				)}

				<div className={styles.card}>
					<div className={styles.cardTitle}>{i18n._(GETTING_STARTED_DESCRIPTOR)}</div>
					<div className={styles.fieldStack}>
						<p className={styles.fieldHint}>{i18n._(STEP_ONE_DESCRIPTOR)}</p>
						<p className={styles.fieldHint}>{i18n._(STEP_TWO_DESCRIPTOR)}</p>
						<p className={styles.fieldHint}>{i18n._(STEP_THREE_DESCRIPTOR)}</p>
						<p className={styles.fieldHint}>{i18n._(STEP_FOUR_DESCRIPTOR)}</p>
					</div>
				</div>

				{publicDirectory && publicDirectory.length > 0 ? (
					<>
						<div>
							<div className={styles.sectionTitle}>{i18n._(DIRECTORY_TITLE_DESCRIPTOR)}</div>
							<p className={styles.moduleSub}>{i18n._(DIRECTORY_SUBTITLE_DESCRIPTOR)}</p>
						</div>
						<div className={styles.appList}>
							{publicDirectory.map((entry) => (
								<div key={entry.id} className={styles.appCard} style={{cursor: 'default'}}>
									<span className={styles.appCardIcon}>
										{getApplicationIconUrl(entry) ? (
											<img src={getApplicationIconUrl(entry)} alt="" />
										) : (
											entry.name.charAt(0).toUpperCase()
										)}
									</span>
									<span className={styles.appCardMain}>
										<span className={styles.appCardName}>
											{entry.name}{' '}
											{entry.verified ? <Chip tone="green">{i18n._(VERIFIED_DESCRIPTOR)}</Chip> : null}
										</span>
										<span className={styles.appCardMeta}>
											{entry.guild_count} {i18n._(SERVERS_SUFFIX_DESCRIPTOR)}
										</span>
									</span>
								</div>
							))}
						</div>
					</>
				) : null}
			</>
		);
	},
);
