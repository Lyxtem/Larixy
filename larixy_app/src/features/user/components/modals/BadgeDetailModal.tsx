// SPDX-License-Identifier: AGPL-3.0-or-later
// Two-pane badge detail layout adapted from the Micup fork's badge
// detail view (AGPL-3.0-or-later); art, copy and data are Larixy's.

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {handleExternalLinkAuxClick} from '@app/features/messaging/utils/ExternalLinkUtils';
import {openInAppOrExternalUrl} from '@app/features/messaging/utils/InAppLinkUtils';
import styles from '@app/features/user/components/modals/BadgeDetailModal.module.css';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {useState} from 'react';

const BADGES_DESCRIPTOR = msg({
	message: 'Badges',
	comment: 'Title of the window that shows the badges of a person, with the detail of the selected one.',
});

const LEARN_MORE_DESCRIPTOR = msg({
	message: 'Learn more',
	comment: 'Link under a badge detail that opens the page explaining that badge.',
});

export interface BadgeDetailItem {
	readonly key: string;
	readonly imageUrl: string | null;
	readonly caption: string | null;
	readonly title: string;
	readonly lines: ReadonlyArray<string>;
	readonly quote: string | null;
	readonly href: string | null;
}

function BadgeArt({
	item,
	className,
	captionClassName,
	'data-flx': dataFlx,
}: {
	item: BadgeDetailItem;
	className: string;
	captionClassName: string;
	'data-flx': string;
}) {
	if (item.imageUrl !== null) {
		return (
			<img
				src={item.imageUrl}
				alt=""
				loading="lazy"
				decoding="async"
				className={className}
				data-flx={`${dataFlx}.image`}
			/>
		);
	}
	return (
		<span className={captionClassName} aria-hidden="true" data-flx={`${dataFlx}.caption`}>
			{item.caption}
		</span>
	);
}

export const BadgeDetailModal = observer(function BadgeDetailModal({
	items,
	initialKey,
	'data-flx': dataFlx = 'user.badge-detail-modal',
}: {
	readonly items: ReadonlyArray<BadgeDetailItem>;
	readonly initialKey?: string;
	readonly 'data-flx'?: string;
}) {
	const {i18n} = useLingui();
	const [selectedKey, setSelectedKey] = useState(initialKey ?? items[0]?.key);
	const selected = items.find((item) => item.key === selectedKey) ?? items[0];
	if (!selected) return null;
	const href = selected.href;
	return (
		<Modal.Root size="medium" centered data-flx={`${dataFlx}.modal-root`}>
			<Modal.Header title={i18n._(BADGES_DESCRIPTOR)} data-flx={`${dataFlx}.modal-header`} />
			<Modal.Content data-flx={`${dataFlx}.modal-content`}>
				<div className={styles.layout} data-flx={`${dataFlx}.layout`}>
					<ul className={styles.list} data-flx={`${dataFlx}.list`}>
						{items.map((item) => (
							<li key={item.key} data-flx={`${dataFlx}.item`}>
								<button
									type="button"
									className={clsx(styles.row, item.key === selected.key && styles.rowSelected)}
									aria-pressed={item.key === selected.key}
									onClick={() => setSelectedKey(item.key)}
									data-flx={`${dataFlx}.select-button`}
								>
									<BadgeArt
										item={item}
										className={styles.image}
										captionClassName={styles.caption}
										data-flx={`${dataFlx}.row-art`}
									/>
									<span className={styles.rowTitle} data-flx={`${dataFlx}.row-title`}>
										{item.title}
									</span>
								</button>
							</li>
						))}
					</ul>
					<div className={styles.detail} data-flx={`${dataFlx}.detail`}>
						<BadgeArt
							item={selected}
							className={styles.detailImage}
							captionClassName={styles.detailCaption}
							data-flx={`${dataFlx}.detail-art`}
						/>
						<span className={styles.detailTitle} data-flx={`${dataFlx}.detail-title`}>
							{selected.title}
						</span>
						{selected.lines.map((line) => (
							<span key={line} className={styles.line} data-flx={`${dataFlx}.line`}>
								{line}
							</span>
						))}
						{selected.quote && (
							<span className={styles.quote} dir="auto" data-flx={`${dataFlx}.quote`}>
								{`"${selected.quote}"`}
							</span>
						)}
						{href && (
							<a
								href={href}
								target="_blank"
								rel="noopener noreferrer"
								className={styles.learnMore}
								onClick={(event) => {
									event.preventDefault();
									openInAppOrExternalUrl(href, {i18n});
								}}
								onAuxClick={(event) => handleExternalLinkAuxClick(event, href)}
								data-flx={`${dataFlx}.learn-more`}
							>
								{i18n._(LEARN_MORE_DESCRIPTOR)}
							</a>
						)}
					</div>
				</div>
			</Modal.Content>
		</Modal.Root>
	);
});
