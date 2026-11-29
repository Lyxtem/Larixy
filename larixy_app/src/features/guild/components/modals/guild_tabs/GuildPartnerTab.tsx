// SPDX-License-Identifier: AGPL-3.0-or-later

import {showGenericErrorModal} from '@app/features/app/components/alerts/GenericErrorModalCommands';
import {useFormSubmit} from '@app/features/app/hooks/useFormSubmit';
import Authentication from '@app/features/auth/state/Authentication';
import * as GuildCommands from '@app/features/guild/commands/GuildCommands';
import styles from '@app/features/guild/components/modals/guild_tabs/GuildPartnerTab.module.css';
import Guilds from '@app/features/guild/state/Guilds';
import {TRY_AGAIN_IN_A_MOMENT_DESCRIPTOR} from '@app/features/i18n/utils/CommonMessageDescriptors';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Form} from '@app/features/ui/components/form/Form';
import {Combobox, type ComboboxOption} from '@app/features/ui/components/form/FormCombobox';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {useRemoteFormReset} from '@app/lib/forms/RemoteFormReset';
import {
	PARTNER_ABOUT_MAX_LENGTH,
	PARTNER_ABOUT_MIN_LENGTH,
	PARTNER_MAX_SOCIAL_LINKS,
	PARTNER_WEBSITE_MAX_LENGTH,
	PARTNER_WHY_MAX_LENGTH,
	PARTNER_WHY_MIN_LENGTH,
	PartnerApplicationStatus,
	PartnerChecklistKeys,
	PartnerChecklistStatus,
} from '@larixy/constants/src/PartnerProgramConstants';
import type {
	PartnerProgramApplicationRequest,
	PartnerProgramApplicationResponse,
	PartnerProgramOverviewResponse,
	PartnerSocialLinkSchema,
} from '@larixy/schema/src/domains/guild/GuildPartnerProgramSchemas';
import type {MessageDescriptor} from '@lingui/core';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {CheckCircleIcon, InfoIcon, QuestionIcon, XCircleIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {Controller, useForm} from 'react-hook-form';

const logger = new Logger('GuildPartnerTab');

const PENDING_DESCRIPTOR = msg({
	message: 'Pending',
	comment: 'Status badge for the Partner program application in the "Partner" tab in community settings.',
});
const APPROVED_DESCRIPTOR = msg({
	message: 'Approved',
	comment: 'Status badge for the Partner program application in the "Partner" tab in community settings.',
});
const REJECTED_DESCRIPTOR = msg({
	message: 'Rejected',
	comment: 'Status badge for the Partner program application in the "Partner" tab in community settings.',
});
const COULDNT_WITHDRAW_DESCRIPTOR = msg({
	message: "Couldn't withdraw application",
	comment: 'Error modal title shown when withdrawing a Partner program application fails.',
});
const COULDNT_APPLY_DESCRIPTOR = msg({
	message: "Couldn't send the application",
	comment: 'Error modal title shown when a Partner program application cannot be sent.',
});
const TYPE_CREATOR_DESCRIPTOR = msg({
	message: 'Content creator',
	comment: 'Community type option in the Partner program application form.',
});
const TYPE_GAMING_DESCRIPTOR = msg({
	message: 'Gaming community',
	comment: 'Community type option in the Partner program application form.',
});
const TYPE_OPEN_SOURCE_DESCRIPTOR = msg({
	message: 'Open source project',
	comment: 'Community type option in the Partner program application form.',
});
const TYPE_GAME_STUDIO_DESCRIPTOR = msg({
	message: 'Game studio',
	comment: 'Community type option in the Partner program application form.',
});
const TYPE_THEMED_DESCRIPTOR = msg({
	message: 'Themed community',
	comment: 'Community type option in the Partner program application form.',
});
const TYPE_OTHER_DESCRIPTOR = msg({
	message: 'Other',
	comment: 'Community type option in the Partner program application form.',
});
const CHECK_MEMBERS_DESCRIPTOR = msg({
	message: 'At least {required} members',
	comment: 'Partner checklist item: minimum member count. {required} is an integer.',
});
const CHECK_AGE_DESCRIPTOR = msg({
	message: 'Server is at least {required} days old',
	comment: 'Partner checklist item: minimum server age in days. {required} is an integer.',
});
const CHECK_ACTIVITY_DESCRIPTOR = msg({
	message: 'New members joined in at least {required} of the last 4 weeks',
	comment: 'Partner checklist item: regular growth activity. {required} is an integer.',
});
const CHECK_RETENTION_DESCRIPTOR = msg({
	message: 'Week 1 retention of at least {required}%',
	comment: 'Partner checklist item: minimum share of new members still active after their first week. {required} is an integer.',
});
const CHECK_RULES_DESCRIPTOR = msg({
	message: 'A rules channel is set up',
	comment: 'Partner checklist item: the server has a rules channel.',
});
const CHECK_2FA_DESCRIPTOR = msg({
	message: 'Two-factor authentication is required for moderators',
	comment: 'Partner checklist item: the moderation 2FA requirement is turned on.',
});
const CHECK_OWNER_DESCRIPTOR = msg({
	message: 'The owner account is in good standing, with a verified email',
	comment: 'Partner checklist item: owner account standing.',
});
const NOT_ENOUGH_DATA_DESCRIPTOR = msg({
	message: 'Not enough data yet',
	comment: 'Partner checklist note shown when a metric cannot be measured yet, for example retention with very few new members.',
});
const ABOUT_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'What is your community about, and who is it for?',
	comment: 'Placeholder of the about textarea in the Partner application form.',
});
const WHY_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Tell us what Partner would change for your community.',
	comment: 'Placeholder of the why-partner textarea in the Partner application form.',
});
const CONFIRM_DESCRIPTOR = msg({
	message: 'I am the server owner (or its official representative) and this information is accurate.',
	comment: 'Confirmation switch in the Partner application form.',
});

interface FormInputs {
	community_type: number;
	about: string;
	website: string;
	why_partner: string;
	confirm_accuracy: boolean;
}

function getEmptyFormValues(): FormInputs {
	return {community_type: 0, about: '', website: '', why_partner: '', confirm_accuracy: false};
}

function getApplicationFormValues(application: PartnerProgramApplicationResponse): FormInputs {
	return {
		community_type: application.community_type,
		about: application.about,
		website: application.website ?? '',
		why_partner: application.why_partner,
		confirm_accuracy: false,
	};
}

function StatusBadge({status}: {status: string}) {
	const {i18n} = useLingui();
	const statusConfig: Record<string, {label: string; className: string}> = useMemo(
		() => ({
			[PartnerApplicationStatus.PENDING]: {label: i18n._(PENDING_DESCRIPTOR), className: styles.statusPending},
			[PartnerApplicationStatus.APPROVED]: {label: i18n._(APPROVED_DESCRIPTOR), className: styles.statusApproved},
			[PartnerApplicationStatus.REJECTED]: {label: i18n._(REJECTED_DESCRIPTOR), className: styles.statusRejected},
		}),
		[i18n.locale],
	);
	const config = statusConfig[status];
	if (!config) return null;
	return (
		<span className={clsx(styles.statusBadge, config.className)} data-flx="guild.guild-tabs.guild-partner-tab.status-badge">
			{config.label}
		</span>
	);
}

const GuildPartnerTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	const {i18n} = useLingui();
	const [overview, setOverview] = useState<PartnerProgramOverviewResponse | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [isWithdrawing, setIsWithdrawing] = useState(false);
	const [socialLinks, setSocialLinks] = useState<Array<PartnerSocialLinkSchema>>([]);
	const isOwner = Guilds.getGuild(guildId)?.ownerId === Authentication.currentUserId;
	const typeOptions: ReadonlyArray<ComboboxOption<number>> = useMemo(
		() => [
			{value: 0, label: i18n._(TYPE_CREATOR_DESCRIPTOR)},
			{value: 1, label: i18n._(TYPE_GAMING_DESCRIPTOR)},
			{value: 2, label: i18n._(TYPE_OPEN_SOURCE_DESCRIPTOR)},
			{value: 3, label: i18n._(TYPE_GAME_STUDIO_DESCRIPTOR)},
			{value: 4, label: i18n._(TYPE_THEMED_DESCRIPTOR)},
			{value: 5, label: i18n._(TYPE_OTHER_DESCRIPTOR)},
		],
		[i18n.locale],
	);
	const fetchOverview = useCallback(async () => {
		try {
			setIsLoading(true);
			const data = await GuildCommands.getPartnerProgramOverview(guildId);
			setOverview(data);
			setLoadFailed(false);
			if (data.application) {
				setSocialLinks(data.application.social_links ?? []);
			}
		} catch (err) {
			logger.error('Failed to fetch partner program overview', err);
			setLoadFailed(true);
		} finally {
			setIsLoading(false);
		}
	}, [guildId]);
	useEffect(() => {
		void fetchOverview();
	}, [fetchOverview]);
	const application = overview?.application ?? null;
	const eligible = overview?.eligible ?? false;
	const hasActiveApplication =
		application != null &&
		(application.status === PartnerApplicationStatus.PENDING || application.status === PartnerApplicationStatus.APPROVED);
	const canApply = !hasActiveApplication;
	const remoteValues = useMemo<FormInputs>(
		() =>
			application && application.status === PartnerApplicationStatus.REJECTED
				? getApplicationFormValues(application)
				: getEmptyFormValues(),
		[application],
	);
	const form = useForm<FormInputs>({defaultValues: getEmptyFormValues()});
	const {commitRemoteValues} = useRemoteFormReset<FormInputs>({
		form,
		identityKey: `${guildId}:${application?.status ?? 'none'}:${application?.applied_at ?? 'new'}`,
		remoteValues,
	});
	const onSubmit = useCallback(
		async (data: FormInputs) => {
			const payload: PartnerProgramApplicationRequest = {
				community_type: data.community_type,
				about: data.about,
				website: data.website.trim() ? data.website.trim() : null,
				social_links: socialLinks.filter((link) => link.platform.trim() && link.url.trim()),
				why_partner: data.why_partner,
				confirm_accuracy: true,
			};
			try {
				const result = await GuildCommands.applyForPartnerProgram(guildId, payload);
				setOverview((prev) => (prev ? {...prev, application: result} : prev));
				commitRemoteValues(getApplicationFormValues(result));
				ToastCommands.createToast({
					type: 'success',
					children: <Trans>Partner application sent</Trans>,
				});
			} catch (err) {
				logger.error('Failed to apply for partner program', err);
				showGenericErrorModal({
					...{
						title: i18n._(COULDNT_APPLY_DESCRIPTOR),
						message: i18n._(TRY_AGAIN_IN_A_MOMENT_DESCRIPTOR),
						dataFlx: 'guild.guild-tabs.guild-partner-tab.apply-error-modal',
					},
					defer: true,
				});
			}
		},
		[guildId, socialLinks, commitRemoteValues, i18n],
	);
	const {handleSubmit, isSubmitting} = useFormSubmit({form, onSubmit, defaultErrorField: 'about'});
	const handleWithdraw = useCallback(async () => {
		try {
			setIsWithdrawing(true);
			await GuildCommands.withdrawPartnerProgram(guildId);
			setOverview((prev) => (prev ? {...prev, application: null} : prev));
			setSocialLinks([]);
			commitRemoteValues(getEmptyFormValues());
			ToastCommands.createToast({
				type: 'success',
				children: <Trans>Partner application withdrawn</Trans>,
			});
		} catch (err) {
			logger.error('Failed to withdraw partner program application', err);
			showGenericErrorModal({
				...{
					title: i18n._(COULDNT_WITHDRAW_DESCRIPTOR),
					message: i18n._(TRY_AGAIN_IN_A_MOMENT_DESCRIPTOR),
					dataFlx: 'guild.guild-tabs.guild-partner-tab.withdraw-error-modal',
				},
				defer: true,
			});
		} finally {
			setIsWithdrawing(false);
		}
	}, [guildId, commitRemoteValues, i18n]);
	// Until the message catalogs are extracted, an untranslated message falls
	// back to its raw source string with the {required} placeholder still in
	// it, so substitute it manually in that case. Once a compiled catalog
	// entry exists, i18n._ already interpolates and the replace is a no-op.
	const withRequired = (descriptor: MessageDescriptor, required: number): string =>
		i18n._(descriptor, {required}).replace('{required}', String(required));
	const checklistLabels: Record<string, string> = useMemo(
		() => ({
			[PartnerChecklistKeys.MEMBERS]: withRequired(
				CHECK_MEMBERS_DESCRIPTOR,
				overview?.requirements.min_member_count ?? 0,
			),
			[PartnerChecklistKeys.SERVER_AGE]: withRequired(
				CHECK_AGE_DESCRIPTOR,
				(overview?.requirements.min_age_weeks ?? 0) * 7,
			),
			[PartnerChecklistKeys.REGULAR_ACTIVITY]: withRequired(CHECK_ACTIVITY_DESCRIPTOR, 3),
			[PartnerChecklistKeys.RETENTION]: withRequired(
				CHECK_RETENTION_DESCRIPTOR,
				overview?.requirements.min_retention_percent ?? 0,
			),
			[PartnerChecklistKeys.RULES_CHANNEL]: i18n._(CHECK_RULES_DESCRIPTOR),
			[PartnerChecklistKeys.MODERATION_2FA]: i18n._(CHECK_2FA_DESCRIPTOR),
			[PartnerChecklistKeys.OWNER_STANDING]: i18n._(CHECK_OWNER_DESCRIPTOR),
		}),
		[i18n.locale, overview?.requirements],
	);
	if (isLoading) {
		return (
			<div className={styles.spinnerContainer} data-flx="guild.guild-tabs.guild-partner-tab.spinner-container">
				<Spinner data-flx="guild.guild-tabs.guild-partner-tab.spinner" />
			</div>
		);
	}
	if (loadFailed || !overview) {
		return (
			<div className={styles.container} data-flx="guild.guild-tabs.guild-partner-tab.container">
				<div className={styles.header} data-flx="guild.guild-tabs.guild-partner-tab.header">
					<h2 className={styles.title} data-flx="guild.guild-tabs.guild-partner-tab.title">
						<Trans>Partner</Trans>
					</h2>
					<p className={styles.subtitle} data-flx="guild.guild-tabs.guild-partner-tab.load-failed">
						<Trans>Couldn't load the Partner program right now. Try again in a moment.</Trans>
					</p>
				</div>
			</div>
		);
	}
	const metrics = overview.metrics;
	return (
		<div className={styles.container} data-flx="guild.guild-tabs.guild-partner-tab.container">
			<div className={styles.header} data-flx="guild.guild-tabs.guild-partner-tab.header">
				<h2 className={styles.title} data-flx="guild.guild-tabs.guild-partner-tab.title">
					<Trans>Partner</Trans>
				</h2>
				<p className={styles.subtitle} data-flx="guild.guild-tabs.guild-partner-tab.subtitle">
					<Trans>
						Partner servers get the Partner badge, a vanity URL and a place in Explore. Keep your community active,
						meet every requirement below, and apply right here.
					</Trans>
				</p>
			</div>
			<div className={styles.statsGrid} data-flx="guild.guild-tabs.guild-partner-tab.stats">
				<div className={styles.statCard} data-flx="guild.guild-tabs.guild-partner-tab.stat.members">
					<span className={styles.statValue}>{metrics.member_count}</span>
					<span className={styles.statLabel}>
						<Trans>Members</Trans>
					</span>
				</div>
				<div className={styles.statCard} data-flx="guild.guild-tabs.guild-partner-tab.stat.joins">
					<span className={styles.statValue}>{metrics.weekly_joins[0] ?? 0}</span>
					<span className={styles.statLabel}>
						<Trans>Joined this week</Trans>
					</span>
				</div>
				<div className={styles.statCard} data-flx="guild.guild-tabs.guild-partner-tab.stat.retention">
					<span className={styles.statValue}>
						{metrics.retention_percent === null ? '—' : `${metrics.retention_percent}%`}
					</span>
					<span className={styles.statLabel}>
						<Trans>Week 1 retention</Trans>
					</span>
				</div>
				<div className={styles.statCard} data-flx="guild.guild-tabs.guild-partner-tab.stat.age">
					<span className={styles.statValue}>{metrics.guild_age_days}</span>
					<span className={styles.statLabel}>
						<Trans>Server age (days)</Trans>
					</span>
				</div>
			</div>
			<div className={styles.formCard} data-flx="guild.guild-tabs.guild-partner-tab.checklist-card">
				<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-partner-tab.checklist-title">
					<Trans>Requirements</Trans>
				</div>
				<div className={styles.checklist} data-flx="guild.guild-tabs.guild-partner-tab.checklist">
					{overview.checklist.map((item) => (
						<div key={item.key} className={styles.checkRow} data-flx={`guild.guild-tabs.guild-partner-tab.check.${item.key}`}>
							{item.status === PartnerChecklistStatus.MET ? (
								<CheckCircleIcon
									size={remFromPx(20)}
									weight="fill"
									className={styles.checkMet}
									data-flx="guild.guild-tabs.guild-partner-tab.check-icon.met"
								/>
							) : item.status === PartnerChecklistStatus.UNMET ? (
								<XCircleIcon
									size={remFromPx(20)}
									weight="fill"
									className={styles.checkUnmet}
									data-flx="guild.guild-tabs.guild-partner-tab.check-icon.unmet"
								/>
							) : (
								<QuestionIcon
									size={remFromPx(20)}
									weight="fill"
									className={styles.checkUnknown}
									data-flx="guild.guild-tabs.guild-partner-tab.check-icon.unknown"
								/>
							)}
							<span className={styles.checkLabel}>{checklistLabels[item.key] ?? item.key}</span>
							{item.status === PartnerChecklistStatus.INSUFFICIENT_DATA ? (
								<span className={styles.checkValue}>{i18n._(NOT_ENOUGH_DATA_DESCRIPTOR)}</span>
							) : (
								typeof item.current === 'number' &&
								typeof item.required === 'number' && (
									<span className={styles.checkValue}>
										{item.current} / {item.required}
										{item.key === PartnerChecklistKeys.RETENTION ? '%' : ''}
									</span>
								)
							)}
						</div>
					))}
				</div>
			</div>
			{application != null && (
				<div className={styles.statusCard} data-flx="guild.guild-tabs.guild-partner-tab.status-card">
					<div className={styles.statusRow} data-flx="guild.guild-tabs.guild-partner-tab.status-row">
						<span className={styles.statusLabel} data-flx="guild.guild-tabs.guild-partner-tab.status-label">
							<Trans>Status:</Trans>
						</span>
						<StatusBadge status={application.status} data-flx="guild.guild-tabs.guild-partner-tab.status-badge--2" />
					</div>
					{application.review_reason && (
						<p className={styles.reviewReason} data-flx="guild.guild-tabs.guild-partner-tab.review-reason">
							<Trans>Reason: {application.review_reason}</Trans>
						</p>
					)}
				</div>
			)}
			{application?.status === PartnerApplicationStatus.PENDING && (
				<div className={styles.info} data-flx="guild.guild-tabs.guild-partner-tab.info">
					<div className={styles.infoContent} data-flx="guild.guild-tabs.guild-partner-tab.info-content">
						<div className={styles.infoIcon} data-flx="guild.guild-tabs.guild-partner-tab.info-icon">
							<InfoIcon size={remFromPx(20)} weight="fill" data-flx="guild.guild-tabs.guild-partner-tab.info-icon--2" />
						</div>
						<p className={styles.infoText} data-flx="guild.guild-tabs.guild-partner-tab.info-text">
							<Trans>Your application is with our team. We'll review it by hand — this can take a few days.</Trans>
						</p>
					</div>
				</div>
			)}
			{application?.status === PartnerApplicationStatus.APPROVED && (
				<div className={styles.info} data-flx="guild.guild-tabs.guild-partner-tab.info--2">
					<div className={styles.infoContent} data-flx="guild.guild-tabs.guild-partner-tab.info-content--2">
						<div className={styles.infoIcon} data-flx="guild.guild-tabs.guild-partner-tab.info-icon--3">
							<InfoIcon size={remFromPx(20)} weight="fill" data-flx="guild.guild-tabs.guild-partner-tab.info-icon--4" />
						</div>
						<p className={styles.infoText} data-flx="guild.guild-tabs.guild-partner-tab.info-text--2">
							<Trans>This server is a Partner. The badge is on the server and on its owner's profile.</Trans>
						</p>
					</div>
				</div>
			)}
			{!isOwner && canApply && (
				<div className={styles.info} data-flx="guild.guild-tabs.guild-partner-tab.info--3">
					<div className={styles.infoContent} data-flx="guild.guild-tabs.guild-partner-tab.info-content--3">
						<div className={styles.infoIcon} data-flx="guild.guild-tabs.guild-partner-tab.info-icon--5">
							<InfoIcon size={remFromPx(20)} weight="fill" data-flx="guild.guild-tabs.guild-partner-tab.info-icon--6" />
						</div>
						<p className={styles.infoText} data-flx="guild.guild-tabs.guild-partner-tab.info-text--3">
							<Trans>Only the server owner can apply for the Partner program.</Trans>
						</p>
					</div>
				</div>
			)}
			{canApply && (
				<Form form={form} onSubmit={handleSubmit} data-flx="guild.guild-tabs.guild-partner-tab.form.submit">
					<div className={styles.formCard} data-flx="guild.guild-tabs.guild-partner-tab.form-card">
						<div data-flx="guild.guild-tabs.guild-partner-tab.div">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-partner-tab.field-label">
								<Trans>Community type</Trans>
							</div>
							<Controller
								name="community_type"
								control={form.control}
								render={({field}) => (
									<Combobox<number>
										value={field.value}
										onChange={field.onChange}
										options={typeOptions}
										isSearchable={false}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-partner-tab.select.community-type"
									/>
								)}
								data-flx="guild.guild-tabs.guild-partner-tab.controller"
							/>
						</div>
						<div data-flx="guild.guild-tabs.guild-partner-tab.div--2">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-partner-tab.field-label--2">
								<Trans>About your community</Trans>
							</div>
							<Controller
								name="about"
								control={form.control}
								rules={{
									required: true,
									minLength: PARTNER_ABOUT_MIN_LENGTH,
									maxLength: PARTNER_ABOUT_MAX_LENGTH,
								}}
								render={({field, fieldState}) => (
									<Textarea
										name={field.name}
										value={field.value}
										onChange={field.onChange}
										onBlur={field.onBlur}
										ref={field.ref}
										error={fieldState.error?.message}
										label=""
										placeholder={i18n._(ABOUT_PLACEHOLDER_DESCRIPTOR)}
										minRows={3}
										maxRows={6}
										maxLength={PARTNER_ABOUT_MAX_LENGTH}
										showCharacterCount
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-partner-tab.textarea.about"
									/>
								)}
								data-flx="guild.guild-tabs.guild-partner-tab.controller--2"
							/>
						</div>
						<div data-flx="guild.guild-tabs.guild-partner-tab.div--3">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-partner-tab.field-label--3">
								<Trans>Website (optional)</Trans>
							</div>
							<Controller
								name="website"
								control={form.control}
								rules={{maxLength: PARTNER_WEBSITE_MAX_LENGTH}}
								render={({field, fieldState}) => (
									<Input
										name={field.name}
										value={field.value}
										onChange={field.onChange}
										onBlur={field.onBlur}
										ref={field.ref}
										error={fieldState.error?.message}
										label=""
										placeholder="https://yourcommunity.example"
										maxLength={PARTNER_WEBSITE_MAX_LENGTH}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-partner-tab.input.website"
									/>
								)}
								data-flx="guild.guild-tabs.guild-partner-tab.controller--3"
							/>
						</div>
						<div data-flx="guild.guild-tabs.guild-partner-tab.div--4">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-partner-tab.field-label--4">
								<Trans>Links (optional)</Trans>
							</div>
							<div className={styles.socialList} data-flx="guild.guild-tabs.guild-partner-tab.social-list">
								{socialLinks.map((link, index) => (
									<div key={index} className={styles.socialRow} data-flx="guild.guild-tabs.guild-partner-tab.social-row">
										<Input
											value={link.platform}
											onChange={(e) =>
												setSocialLinks((prev) =>
													prev.map((entry, i) => (i === index ? {...entry, platform: e.target.value} : entry)),
												)
											}
											placeholder="YouTube"
											label=""
											disabled={!isOwner}
											data-flx="guild.guild-tabs.guild-partner-tab.input.social-platform"
										/>
										<Input
											value={link.url}
											onChange={(e) =>
												setSocialLinks((prev) =>
													prev.map((entry, i) => (i === index ? {...entry, url: e.target.value} : entry)),
												)
											}
											placeholder="https://youtube.com/@yourchannel"
											label=""
											disabled={!isOwner}
											data-flx="guild.guild-tabs.guild-partner-tab.input.social-url"
										/>
										<Button
											type="button"
											variant="secondary"
											small={true}
											onClick={() => setSocialLinks((prev) => prev.filter((_, i) => i !== index))}
											disabled={!isOwner}
											data-flx="guild.guild-tabs.guild-partner-tab.button.remove-link"
										>
											<Trans>Remove</Trans>
										</Button>
									</div>
								))}
								{socialLinks.length < PARTNER_MAX_SOCIAL_LINKS && (
									<Button
										type="button"
										variant="secondary"
										small={true}
										onClick={() => setSocialLinks((prev) => [...prev, {platform: '', url: ''}])}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-partner-tab.button.add-link"
									>
										<Trans>Add a link</Trans>
									</Button>
								)}
							</div>
							<p className={styles.helpText} data-flx="guild.guild-tabs.guild-partner-tab.help-text">
								<Trans>Where your community already lives: YouTube, Twitch, Kick, X, GitHub…</Trans>
							</p>
						</div>
						<div data-flx="guild.guild-tabs.guild-partner-tab.div--5">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-partner-tab.field-label--5">
								<Trans>Why do you want to be a Partner?</Trans>
							</div>
							<Controller
								name="why_partner"
								control={form.control}
								rules={{
									required: true,
									minLength: PARTNER_WHY_MIN_LENGTH,
									maxLength: PARTNER_WHY_MAX_LENGTH,
								}}
								render={({field, fieldState}) => (
									<Textarea
										name={field.name}
										value={field.value}
										onChange={field.onChange}
										onBlur={field.onBlur}
										ref={field.ref}
										error={fieldState.error?.message}
										label=""
										placeholder={i18n._(WHY_PLACEHOLDER_DESCRIPTOR)}
										minRows={3}
										maxRows={6}
										maxLength={PARTNER_WHY_MAX_LENGTH}
										showCharacterCount
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-partner-tab.textarea.why"
									/>
								)}
								data-flx="guild.guild-tabs.guild-partner-tab.controller--4"
							/>
						</div>
						<Controller
							name="confirm_accuracy"
							control={form.control}
							render={({field}) => (
								<Switch
									label={i18n._(CONFIRM_DESCRIPTOR)}
									value={field.value}
									onChange={field.onChange}
									disabled={!isOwner}
									data-flx="guild.guild-tabs.guild-partner-tab.switch.confirm"
								/>
							)}
							data-flx="guild.guild-tabs.guild-partner-tab.controller--5"
						/>
						<div className={styles.actions} data-flx="guild.guild-tabs.guild-partner-tab.actions">
							<Button
								type="submit"
								submitting={isSubmitting}
								disabled={!eligible || !isOwner || !form.watch('confirm_accuracy')}
								data-flx="guild.guild-tabs.guild-partner-tab.button.submit"
							>
								<Trans>Apply for Partner</Trans>
							</Button>
						</div>
					</div>
				</Form>
			)}
			{hasActiveApplication && (
				<div className={styles.actions} data-flx="guild.guild-tabs.guild-partner-tab.actions--2">
					<Button
						type="button"
						variant="danger"
						onClick={handleWithdraw}
						submitting={isWithdrawing}
						disabled={!isOwner && application?.status === PartnerApplicationStatus.APPROVED}
						data-flx="guild.guild-tabs.guild-partner-tab.button.withdraw"
					>
						{application?.status === PartnerApplicationStatus.APPROVED ? (
							<Trans>Leave the Partner program</Trans>
						) : (
							<Trans>Withdraw application</Trans>
						)}
					</Button>
				</div>
			)}
		</div>
	);
});

export default GuildPartnerTab;
