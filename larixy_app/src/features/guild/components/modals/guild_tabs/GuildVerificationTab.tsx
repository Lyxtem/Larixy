// SPDX-License-Identifier: AGPL-3.0-or-later

import {showGenericErrorModal} from '@app/features/app/components/alerts/GenericErrorModalCommands';
import {useFormSubmit} from '@app/features/app/hooks/useFormSubmit';
import Authentication from '@app/features/auth/state/Authentication';
import * as GuildCommands from '@app/features/guild/commands/GuildCommands';
import styles from '@app/features/guild/components/modals/guild_tabs/GuildVerificationTab.module.css';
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
import {getFormattedDateTime, getFormattedShortDate} from '@app/features/user/utils/DateFormatting';
import {useRemoteFormReset} from '@app/lib/forms/RemoteFormReset';
import {
	VERIFICATION_ABOUT_MAX_LENGTH,
	VERIFICATION_ABOUT_MIN_LENGTH,
	VERIFICATION_AUDIENCE_MAX_LENGTH,
	VERIFICATION_AUDIENCE_MIN_LENGTH,
	VERIFICATION_ENTITY_NAME_MAX_LENGTH,
	VERIFICATION_MAX_SOCIAL_LINKS,
	VERIFICATION_MIN_SOCIAL_LINKS,
	VERIFICATION_WEBSITE_MAX_LENGTH,
	VerificationApplicationStatus,
	VerificationEntityTypes,
} from '@larixy/constants/src/VerificationConstants';
import type {PartnerSocialLinkSchema} from '@larixy/schema/src/domains/guild/GuildPartnerProgramSchemas';
import type {
	GuildVerificationApplicationResponse,
	GuildVerificationStatusResponse,
	VerificationApplicationRequest,
} from '@larixy/schema/src/domains/verification/VerificationSchemas';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {InfoIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {Controller, useForm} from 'react-hook-form';

const logger = new Logger('GuildVerificationTab');

const PENDING_DESCRIPTOR = msg({
	message: 'Pending',
	comment: 'Status badge for the verification application in the "Verified" tab in community settings.',
});
const APPROVED_DESCRIPTOR = msg({
	message: 'Approved',
	comment: 'Status badge for the verification application in the "Verified" tab in community settings.',
});
const REJECTED_DESCRIPTOR = msg({
	message: 'Rejected',
	comment: 'Status badge for the verification application in the "Verified" tab in community settings.',
});
const COULDNT_WITHDRAW_DESCRIPTOR = msg({
	message: "Couldn't withdraw application",
	comment: 'Error modal title shown when withdrawing a verification application fails.',
});
const COULDNT_APPLY_DESCRIPTOR = msg({
	message: "Couldn't send the application",
	comment: 'Error modal title shown when a verification application cannot be sent.',
});
const LINKS_REQUIRED_DESCRIPTOR = msg({
	message: 'Add at least one link',
	comment: 'Error modal title shown when a verification application is sent without any social link.',
});
const LINKS_REQUIRED_MESSAGE_DESCRIPTOR = msg({
	message: 'Verification needs at least one link where our team can check your public audience.',
	comment: 'Error modal message shown when a verification application is sent without any social link.',
});
const TYPE_CREATOR_DESCRIPTOR = msg({
	message: 'Creator',
	comment: 'Entity type option in the verification application form: an individual public creator.',
});
const TYPE_PROJECT_DESCRIPTOR = msg({
	message: 'Project',
	comment: 'Entity type option in the verification application form: a public project.',
});
const TYPE_ORGANIZATION_DESCRIPTOR = msg({
	message: 'Organization',
	comment: 'Entity type option in the verification application form: a company, team or organization.',
});
const TYPE_OTHER_DESCRIPTOR = msg({
	message: 'Other',
	comment: 'Entity type option in the verification application form: anything that does not fit the other types.',
});
const NAME_REQUIRED_DESCRIPTOR = msg({
	message: 'A public name is required.',
	comment: 'Inline validation error on the verification application form when the public name field is empty.',
});
const NAME_TOO_LONG_DESCRIPTOR = msg({
	message: 'Public name must be no more than {verificationEntityNameMaxLength} characters.',
	comment:
		'Inline validation error on the verification application form when the public name is too long. {verificationEntityNameMaxLength} is an integer.',
});
const ABOUT_REQUIRED_DESCRIPTOR = msg({
	message: 'Tell us who this is and why they are publicly relevant.',
	comment: 'Inline validation error on the verification application form when the about field is empty.',
});
const ABOUT_TOO_SHORT_DESCRIPTOR = msg({
	message: 'About must be at least {verificationAboutMinLength} characters.',
	comment:
		'Inline validation error on the verification application form when the about text is too short. {verificationAboutMinLength} is an integer.',
});
const ABOUT_TOO_LONG_DESCRIPTOR = msg({
	message: 'About must be no more than {verificationAboutMaxLength} characters.',
	comment:
		'Inline validation error on the verification application form when the about text is too long. {verificationAboutMaxLength} is an integer.',
});
const AUDIENCE_REQUIRED_DESCRIPTOR = msg({
	message: 'Tell us about the audience and where it can be checked.',
	comment: 'Inline validation error on the verification application form when the audience field is empty.',
});
const AUDIENCE_TOO_SHORT_DESCRIPTOR = msg({
	message: 'Audience must be at least {verificationAudienceMinLength} characters.',
	comment:
		'Inline validation error on the verification application form when the audience text is too short. {verificationAudienceMinLength} is an integer.',
});
const AUDIENCE_TOO_LONG_DESCRIPTOR = msg({
	message: 'Audience must be no more than {verificationAudienceMaxLength} characters.',
	comment:
		'Inline validation error on the verification application form when the audience text is too long. {verificationAudienceMaxLength} is an integer.',
});
const WEBSITE_TOO_LONG_DESCRIPTOR = msg({
	message: 'Website must be no more than {verificationWebsiteMaxLength} characters.',
	comment:
		'Inline validation error on the verification application form when the website is too long. {verificationWebsiteMaxLength} is an integer.',
});
const NAME_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'The name your audience knows',
	comment: 'Placeholder of the public name input in the verification application form.',
});
const ABOUT_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Who is behind this server, and why are they publicly relevant?',
	comment: 'Placeholder of the about textarea in the verification application form.',
});
const AUDIENCE_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'How large is the audience, and where can our team verify it?',
	comment: 'Placeholder of the audience textarea in the verification application form.',
});
const CONFIRM_DESCRIPTOR = msg({
	message: 'I am the server owner (or its official representative) and this information is accurate.',
	comment: 'Confirmation switch in the verification application form.',
});

interface FormInputs {
	entity_type: number;
	entity_name: string;
	about: string;
	audience: string;
	website: string;
	confirm_accuracy: boolean;
}

function getEmptyFormValues(): FormInputs {
	return {entity_type: 0, entity_name: '', about: '', audience: '', website: '', confirm_accuracy: false};
}

function getApplicationFormValues(application: GuildVerificationApplicationResponse): FormInputs {
	return {
		entity_type: application.entity_type,
		entity_name: application.entity_name,
		about: application.about,
		audience: application.audience,
		website: application.website ?? '',
		confirm_accuracy: false,
	};
}

function StatusBadge({status}: {status: string}) {
	const {i18n} = useLingui();
	const statusConfig: Record<string, {label: string; className: string}> = useMemo(
		() => ({
			[VerificationApplicationStatus.PENDING]: {label: i18n._(PENDING_DESCRIPTOR), className: styles.statusPending},
			[VerificationApplicationStatus.APPROVED]: {
				label: i18n._(APPROVED_DESCRIPTOR),
				className: styles.statusApproved,
			},
			[VerificationApplicationStatus.REJECTED]: {
				label: i18n._(REJECTED_DESCRIPTOR),
				className: styles.statusRejected,
			},
		}),
		[i18n.locale],
	);
	const config = statusConfig[status];
	if (!config) return null;
	return (
		<span
			className={clsx(styles.statusBadge, config.className)}
			data-flx="guild.guild-tabs.guild-verification-tab.status-badge"
		>
			{config.label}
		</span>
	);
}

const GuildVerificationTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	const {i18n} = useLingui();
	const [status, setStatus] = useState<GuildVerificationStatusResponse | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [isWithdrawing, setIsWithdrawing] = useState(false);
	const [socialLinks, setSocialLinks] = useState<Array<PartnerSocialLinkSchema>>([]);
	const isOwner = Guilds.getGuild(guildId)?.ownerId === Authentication.currentUserId;
	const typeOptions: ReadonlyArray<ComboboxOption<number>> = useMemo(
		() => [
			{value: VerificationEntityTypes.CREATOR, label: i18n._(TYPE_CREATOR_DESCRIPTOR)},
			{value: VerificationEntityTypes.PROJECT, label: i18n._(TYPE_PROJECT_DESCRIPTOR)},
			{value: VerificationEntityTypes.ORGANIZATION, label: i18n._(TYPE_ORGANIZATION_DESCRIPTOR)},
			{value: VerificationEntityTypes.OTHER, label: i18n._(TYPE_OTHER_DESCRIPTOR)},
		],
		[i18n.locale],
	);
	const fetchStatus = useCallback(async () => {
		try {
			setIsLoading(true);
			const data = await GuildCommands.getVerificationStatus(guildId);
			setStatus(data);
			setLoadFailed(false);
			if (data.application?.status === VerificationApplicationStatus.REJECTED) {
				setSocialLinks(data.application.social_links ?? []);
			}
		} catch (err) {
			logger.error('Failed to fetch verification status', err);
			setLoadFailed(true);
		} finally {
			setIsLoading(false);
		}
	}, [guildId]);
	useEffect(() => {
		void fetchStatus();
	}, [fetchStatus]);
	const application = status?.application ?? null;
	const verified = status?.verified ?? false;
	const isPending = application?.status === VerificationApplicationStatus.PENDING;
	const isRejected = application?.status === VerificationApplicationStatus.REJECTED;
	const canApply = status?.can_apply ?? false;
	const reapplyDate = status?.reapply_available_at ? new Date(status.reapply_available_at) : null;
	const remoteValues = useMemo<FormInputs>(
		() => (application && isRejected ? getApplicationFormValues(application) : getEmptyFormValues()),
		[application, isRejected],
	);
	const form = useForm<FormInputs>({defaultValues: getEmptyFormValues()});
	const {commitRemoteValues} = useRemoteFormReset<FormInputs>({
		form,
		identityKey: `${guildId}:${application?.status ?? 'none'}:${application?.applied_at ?? 'new'}`,
		remoteValues,
	});
	const onSubmit = useCallback(
		async (data: FormInputs) => {
			const validLinks = socialLinks.filter((link) => link.platform.trim() && link.url.trim());
			if (validLinks.length < VERIFICATION_MIN_SOCIAL_LINKS) {
				showGenericErrorModal({
					...{
						title: i18n._(LINKS_REQUIRED_DESCRIPTOR),
						message: i18n._(LINKS_REQUIRED_MESSAGE_DESCRIPTOR),
						dataFlx: 'guild.guild-tabs.guild-verification-tab.links-required-error-modal',
					},
					defer: true,
				});
				return;
			}
			const payload: VerificationApplicationRequest = {
				entity_type: data.entity_type,
				entity_name: data.entity_name.trim(),
				about: data.about,
				audience: data.audience,
				website: data.website.trim() ? data.website.trim() : null,
				social_links: validLinks.slice(0, VERIFICATION_MAX_SOCIAL_LINKS),
				confirm_accuracy: true,
			};
			try {
				const result = await GuildCommands.applyForVerification(guildId, payload);
				setStatus((prev) => (prev ? {...prev, application: result, can_apply: false} : prev));
				commitRemoteValues(getApplicationFormValues(result));
				ToastCommands.createToast({
					type: 'success',
					children: <Trans>Verification application sent</Trans>,
				});
			} catch (err) {
				logger.error('Failed to apply for verification', err);
				showGenericErrorModal({
					...{
						title: i18n._(COULDNT_APPLY_DESCRIPTOR),
						message: i18n._(TRY_AGAIN_IN_A_MOMENT_DESCRIPTOR),
						dataFlx: 'guild.guild-tabs.guild-verification-tab.apply-error-modal',
					},
					defer: true,
				});
			}
		},
		[guildId, socialLinks, commitRemoteValues, i18n],
	);
	const {handleSubmit, isSubmitting} = useFormSubmit({form, onSubmit, defaultErrorField: 'entity_name'});
	const handleWithdraw = useCallback(async () => {
		try {
			setIsWithdrawing(true);
			await GuildCommands.withdrawVerification(guildId);
			setSocialLinks([]);
			commitRemoteValues(getEmptyFormValues());
			ToastCommands.createToast({
				type: 'success',
				children: <Trans>Verification application withdrawn</Trans>,
			});
			await fetchStatus();
		} catch (err) {
			logger.error('Failed to withdraw verification application', err);
			showGenericErrorModal({
				...{
					title: i18n._(COULDNT_WITHDRAW_DESCRIPTOR),
					message: i18n._(TRY_AGAIN_IN_A_MOMENT_DESCRIPTOR),
					dataFlx: 'guild.guild-tabs.guild-verification-tab.withdraw-error-modal',
				},
				defer: true,
			});
		} finally {
			setIsWithdrawing(false);
		}
	}, [guildId, commitRemoteValues, fetchStatus, i18n]);
	if (isLoading) {
		return (
			<div className={styles.spinnerContainer} data-flx="guild.guild-tabs.guild-verification-tab.spinner-container">
				<Spinner data-flx="guild.guild-tabs.guild-verification-tab.spinner" />
			</div>
		);
	}
	if (loadFailed || !status) {
		return (
			<div className={styles.container} data-flx="guild.guild-tabs.guild-verification-tab.container">
				<div className={styles.header} data-flx="guild.guild-tabs.guild-verification-tab.header">
					<h2 className={styles.title} data-flx="guild.guild-tabs.guild-verification-tab.title">
						<Trans>Verified</Trans>
					</h2>
					<p className={styles.subtitle} data-flx="guild.guild-tabs.guild-verification-tab.load-failed">
						<Trans>Couldn't load verification right now. Try again in a moment.</Trans>
					</p>
				</div>
			</div>
		);
	}
	const entityTypeLabel =
		typeOptions.find((option) => option.value === application?.entity_type)?.label ??
		(application ? String(application.entity_type) : '');
	return (
		<div className={styles.container} data-flx="guild.guild-tabs.guild-verification-tab.container">
			<div className={styles.header} data-flx="guild.guild-tabs.guild-verification-tab.header">
				<h2 className={styles.title} data-flx="guild.guild-tabs.guild-verification-tab.title">
					<Trans>Verified</Trans>
				</h2>
				<p className={styles.subtitle} data-flx="guild.guild-tabs.guild-verification-tab.subtitle">
					<Trans>
						Verification is for people and projects with a public presence and a real audience outside Larixy. Our
						team reviews every application by hand. It can't be bought, and it isn't earned with server activity.
					</Trans>
				</p>
			</div>
			{verified && (
				<div className={styles.info} data-flx="guild.guild-tabs.guild-verification-tab.verified-info">
					<div className={styles.infoContent} data-flx="guild.guild-tabs.guild-verification-tab.verified-info-content">
						<div className={styles.infoIcon} data-flx="guild.guild-tabs.guild-verification-tab.verified-info-icon">
							<InfoIcon
								size={remFromPx(20)}
								weight="fill"
								data-flx="guild.guild-tabs.guild-verification-tab.verified-info-icon--2"
							/>
						</div>
						<p className={styles.infoText} data-flx="guild.guild-tabs.guild-verification-tab.verified-info-text">
							<Trans>This server is verified. The verified badge is active on this server.</Trans>
						</p>
					</div>
				</div>
			)}
			{application != null && (
				<div className={styles.statusCard} data-flx="guild.guild-tabs.guild-verification-tab.status-card">
					<div className={styles.statusRow} data-flx="guild.guild-tabs.guild-verification-tab.status-row">
						<span className={styles.statusLabel} data-flx="guild.guild-tabs.guild-verification-tab.status-label">
							<Trans>Status:</Trans>
						</span>
						<StatusBadge status={application.status} data-flx="guild.guild-tabs.guild-verification-tab.status-badge--2" />
					</div>
					{application.review_reason && (
						<p className={styles.reviewReason} data-flx="guild.guild-tabs.guild-verification-tab.review-reason">
							<Trans>Reason: {application.review_reason}</Trans>
						</p>
					)}
					{isRejected && reapplyDate && !canApply && (
						<p className={styles.reviewReason} data-flx="guild.guild-tabs.guild-verification-tab.reapply-date">
							<Trans>You can apply again from {getFormattedShortDate(reapplyDate)}.</Trans>
						</p>
					)}
					{isPending && (
						<div className={styles.summaryList} data-flx="guild.guild-tabs.guild-verification-tab.summary">
							<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.name">
								<span className={styles.summaryLabel}>
									<Trans>Public name</Trans>
								</span>
								<span className={styles.summaryValue}>{application.entity_name}</span>
							</div>
							<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.type">
								<span className={styles.summaryLabel}>
									<Trans>Type</Trans>
								</span>
								<span className={styles.summaryValue}>{entityTypeLabel}</span>
							</div>
							<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.about">
								<span className={styles.summaryLabel}>
									<Trans>About</Trans>
								</span>
								<span className={styles.summaryValue}>{application.about}</span>
							</div>
							<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.audience">
								<span className={styles.summaryLabel}>
									<Trans>Audience</Trans>
								</span>
								<span className={styles.summaryValue}>{application.audience}</span>
							</div>
							{application.website && (
								<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.website">
									<span className={styles.summaryLabel}>
										<Trans>Website</Trans>
									</span>
									<span className={styles.summaryValue}>{application.website}</span>
								</div>
							)}
							{application.social_links.length > 0 && (
								<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.links">
									<span className={styles.summaryLabel}>
										<Trans>Links</Trans>
									</span>
									<span className={styles.summaryValue}>
										{application.social_links.map((link) => `${link.platform}: ${link.url}`).join('\n')}
									</span>
								</div>
							)}
							<div className={styles.summaryRow} data-flx="guild.guild-tabs.guild-verification-tab.summary.applied">
								<span className={styles.summaryLabel}>
									<Trans>Applied</Trans>
								</span>
								<span className={styles.summaryValue}>{getFormattedDateTime(application.applied_at)}</span>
							</div>
						</div>
					)}
				</div>
			)}
			{isPending && (
				<div className={styles.info} data-flx="guild.guild-tabs.guild-verification-tab.pending-info">
					<div className={styles.infoContent} data-flx="guild.guild-tabs.guild-verification-tab.pending-info-content">
						<div className={styles.infoIcon} data-flx="guild.guild-tabs.guild-verification-tab.pending-info-icon">
							<InfoIcon
								size={remFromPx(20)}
								weight="fill"
								data-flx="guild.guild-tabs.guild-verification-tab.pending-info-icon--2"
							/>
						</div>
						<p className={styles.infoText} data-flx="guild.guild-tabs.guild-verification-tab.pending-info-text">
							<Trans>Your application is under review. Our team checks every application by hand — this can take a few days.</Trans>
						</p>
					</div>
				</div>
			)}
			{isPending && isOwner && (
				<div className={styles.actions} data-flx="guild.guild-tabs.guild-verification-tab.withdraw-actions">
					<Button
						type="button"
						variant="danger"
						onClick={handleWithdraw}
						submitting={isWithdrawing}
						data-flx="guild.guild-tabs.guild-verification-tab.button.withdraw"
					>
						<Trans>Withdraw application</Trans>
					</Button>
				</div>
			)}
			{!verified && canApply && !isOwner && (
				<div className={styles.info} data-flx="guild.guild-tabs.guild-verification-tab.owner-info">
					<div className={styles.infoContent} data-flx="guild.guild-tabs.guild-verification-tab.owner-info-content">
						<div className={styles.infoIcon} data-flx="guild.guild-tabs.guild-verification-tab.owner-info-icon">
							<InfoIcon
								size={remFromPx(20)}
								weight="fill"
								data-flx="guild.guild-tabs.guild-verification-tab.owner-info-icon--2"
							/>
						</div>
						<p className={styles.infoText} data-flx="guild.guild-tabs.guild-verification-tab.owner-info-text">
							<Trans>Only the server owner can apply for verification.</Trans>
						</p>
					</div>
				</div>
			)}
			{!verified && canApply && (
				<Form form={form} onSubmit={handleSubmit} data-flx="guild.guild-tabs.guild-verification-tab.form.submit">
					<div className={styles.formCard} data-flx="guild.guild-tabs.guild-verification-tab.form-card">
						<div data-flx="guild.guild-tabs.guild-verification-tab.div">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-verification-tab.field-label">
								<Trans>Public name</Trans>
							</div>
							<Controller
								name="entity_name"
								control={form.control}
								rules={{
									required: i18n._(NAME_REQUIRED_DESCRIPTOR),
									maxLength: {
										value: VERIFICATION_ENTITY_NAME_MAX_LENGTH,
										message: i18n._(NAME_TOO_LONG_DESCRIPTOR, {
											verificationEntityNameMaxLength: VERIFICATION_ENTITY_NAME_MAX_LENGTH,
										}),
									},
								}}
								render={({field, fieldState}) => (
									<Input
										name={field.name}
										value={field.value}
										onChange={field.onChange}
										onBlur={field.onBlur}
										ref={field.ref}
										error={fieldState.error?.message}
										label=""
										placeholder={i18n._(NAME_PLACEHOLDER_DESCRIPTOR)}
										maxLength={VERIFICATION_ENTITY_NAME_MAX_LENGTH}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-verification-tab.input.entity-name"
									/>
								)}
								data-flx="guild.guild-tabs.guild-verification-tab.controller"
							/>
						</div>
						<div data-flx="guild.guild-tabs.guild-verification-tab.div--2">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-verification-tab.field-label--2">
								<Trans>Type</Trans>
							</div>
							<Controller
								name="entity_type"
								control={form.control}
								render={({field}) => (
									<Combobox<number>
										value={field.value}
										onChange={field.onChange}
										options={typeOptions}
										isSearchable={false}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-verification-tab.select.entity-type"
									/>
								)}
								data-flx="guild.guild-tabs.guild-verification-tab.controller--2"
							/>
						</div>
						<div data-flx="guild.guild-tabs.guild-verification-tab.div--3">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-verification-tab.field-label--3">
								<Trans>About</Trans>
							</div>
							<Controller
								name="about"
								control={form.control}
								rules={{
									required: i18n._(ABOUT_REQUIRED_DESCRIPTOR),
									minLength: {
										value: VERIFICATION_ABOUT_MIN_LENGTH,
										message: i18n._(ABOUT_TOO_SHORT_DESCRIPTOR, {
											verificationAboutMinLength: VERIFICATION_ABOUT_MIN_LENGTH,
										}),
									},
									maxLength: {
										value: VERIFICATION_ABOUT_MAX_LENGTH,
										message: i18n._(ABOUT_TOO_LONG_DESCRIPTOR, {
											verificationAboutMaxLength: VERIFICATION_ABOUT_MAX_LENGTH,
										}),
									},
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
										maxLength={VERIFICATION_ABOUT_MAX_LENGTH}
										showCharacterCount
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-verification-tab.textarea.about"
									/>
								)}
								data-flx="guild.guild-tabs.guild-verification-tab.controller--3"
							/>
							<p className={styles.helpText} data-flx="guild.guild-tabs.guild-verification-tab.help-text">
								<Trans>Who is behind this server, and what makes them publicly relevant?</Trans>
							</p>
						</div>
						<div data-flx="guild.guild-tabs.guild-verification-tab.div--4">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-verification-tab.field-label--4">
								<Trans>Audience</Trans>
							</div>
							<Controller
								name="audience"
								control={form.control}
								rules={{
									required: i18n._(AUDIENCE_REQUIRED_DESCRIPTOR),
									minLength: {
										value: VERIFICATION_AUDIENCE_MIN_LENGTH,
										message: i18n._(AUDIENCE_TOO_SHORT_DESCRIPTOR, {
											verificationAudienceMinLength: VERIFICATION_AUDIENCE_MIN_LENGTH,
										}),
									},
									maxLength: {
										value: VERIFICATION_AUDIENCE_MAX_LENGTH,
										message: i18n._(AUDIENCE_TOO_LONG_DESCRIPTOR, {
											verificationAudienceMaxLength: VERIFICATION_AUDIENCE_MAX_LENGTH,
										}),
									},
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
										placeholder={i18n._(AUDIENCE_PLACEHOLDER_DESCRIPTOR)}
										minRows={3}
										maxRows={6}
										maxLength={VERIFICATION_AUDIENCE_MAX_LENGTH}
										showCharacterCount
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-verification-tab.textarea.audience"
									/>
								)}
								data-flx="guild.guild-tabs.guild-verification-tab.controller--4"
							/>
							<p className={styles.helpText} data-flx="guild.guild-tabs.guild-verification-tab.help-text--2">
								<Trans>Follower and subscriber counts, and where our team can confirm them.</Trans>
							</p>
						</div>
						<div data-flx="guild.guild-tabs.guild-verification-tab.div--5">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-verification-tab.field-label--5">
								<Trans>Website (optional)</Trans>
							</div>
							<Controller
								name="website"
								control={form.control}
								rules={{
									maxLength: {
										value: VERIFICATION_WEBSITE_MAX_LENGTH,
										message: i18n._(WEBSITE_TOO_LONG_DESCRIPTOR, {
											verificationWebsiteMaxLength: VERIFICATION_WEBSITE_MAX_LENGTH,
										}),
									},
								}}
								render={({field, fieldState}) => (
									<Input
										name={field.name}
										value={field.value}
										onChange={field.onChange}
										onBlur={field.onBlur}
										ref={field.ref}
										error={fieldState.error?.message}
										label=""
										placeholder="https://example.com"
										maxLength={VERIFICATION_WEBSITE_MAX_LENGTH}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-verification-tab.input.website"
									/>
								)}
								data-flx="guild.guild-tabs.guild-verification-tab.controller--5"
							/>
						</div>
						<div data-flx="guild.guild-tabs.guild-verification-tab.div--6">
							<div className={styles.fieldLabel} data-flx="guild.guild-tabs.guild-verification-tab.field-label--6">
								<Trans>Links</Trans>
							</div>
							<div className={styles.socialList} data-flx="guild.guild-tabs.guild-verification-tab.social-list">
								{socialLinks.map((link, index) => (
									<div
										key={index}
										className={styles.socialRow}
										data-flx="guild.guild-tabs.guild-verification-tab.social-row"
									>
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
											data-flx="guild.guild-tabs.guild-verification-tab.input.social-platform"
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
											data-flx="guild.guild-tabs.guild-verification-tab.input.social-url"
										/>
										<Button
											type="button"
											variant="secondary"
											small={true}
											onClick={() => setSocialLinks((prev) => prev.filter((_, i) => i !== index))}
											disabled={!isOwner}
											data-flx="guild.guild-tabs.guild-verification-tab.button.remove-link"
										>
											<Trans>Remove</Trans>
										</Button>
									</div>
								))}
								{socialLinks.length < VERIFICATION_MAX_SOCIAL_LINKS && (
									<Button
										type="button"
										variant="secondary"
										small={true}
										onClick={() => setSocialLinks((prev) => [...prev, {platform: '', url: ''}])}
										disabled={!isOwner}
										data-flx="guild.guild-tabs.guild-verification-tab.button.add-link"
									>
										<Trans>Add a link</Trans>
									</Button>
								)}
							</div>
							<p className={styles.helpText} data-flx="guild.guild-tabs.guild-verification-tab.help-text--3">
								<Trans>
									At least one link is required: the channel, profile or page where your audience can be checked.
								</Trans>
							</p>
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
									data-flx="guild.guild-tabs.guild-verification-tab.switch.confirm"
								/>
							)}
							data-flx="guild.guild-tabs.guild-verification-tab.controller--6"
						/>
						<div className={styles.actions} data-flx="guild.guild-tabs.guild-verification-tab.actions">
							<Button
								type="submit"
								submitting={isSubmitting}
								disabled={!isOwner || !form.watch('confirm_accuracy')}
								data-flx="guild.guild-tabs.guild-verification-tab.button.submit"
							>
								<Trans>Apply for verification</Trans>
							</Button>
						</div>
					</div>
				</Form>
			)}
		</div>
	);
});

export default GuildVerificationTab;
