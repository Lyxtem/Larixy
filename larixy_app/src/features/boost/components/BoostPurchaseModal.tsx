// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import * as BoostCommands from '@app/features/boost/commands/BoostCommands';
import {BoostIcon} from '@app/features/boost/components/BoostIcon';
import styles from '@app/features/boost/components/BoostPurchaseModal.module.css';
import BoostState from '@app/features/boost/state/BoostState';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import {BOOST_MAX_PURCHASE_QUANTITY} from '@larixy/constants/src/BoostConstants';
import {formatMinorUnitPrice} from '@larixy/number_utils/src/PriceFormatting';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {MinusIcon, PlusIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import {useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Buy server boosts',
	comment: 'Title of the boost purchase modal with the quantity selector.',
});
const FOR_GUILD_DESCRIPTOR = msg({
	message: 'For {guildName}. They apply as soon as the payment goes through.',
	comment: 'Boost purchase modal line naming the target server.',
});
const GENERIC_DESCRIPTOR = msg({
	message: 'Apply them to the servers you want to support.',
	comment: 'Boost purchase modal line when no target server was chosen.',
});
const QUANTITY_DESCRIPTOR = msg({
	message: 'How many boosts?',
	comment: 'Label of the quantity selector in the boost purchase modal.',
});
const EACH_DESCRIPTOR = msg({
	message: '{price} per boost, every month',
	comment: 'Price per boost in the purchase modal; price is formatted currency.',
});
const SUBTOTAL_DESCRIPTOR = msg({
	message: 'Monthly subtotal',
	comment: 'Label of the monthly total in the boost purchase modal.',
});
const PER_MONTH_DESCRIPTOR = msg({
	message: '{price}/month',
	comment: 'Monthly total in the boost purchase modal; price is formatted currency.',
});
const NOTE_DESCRIPTOR = msg({
	message:
		'Boosts are a recurring monthly subscription. You can cancel anytime from Settings, Subscriptions, and they keep counting until the end of the paid period.',
	comment: 'Recurring subscription note in the boost purchase modal.',
});
const FAILED_DESCRIPTOR = msg({
	message: 'Something went wrong. Try again in a moment.',
	comment: 'Toast when starting boost checkout fails.',
});

/**
 * Pre-checkout purchase screen: quantity -/+, price per boost,
 * monthly subtotal and the recurring-subscription note, before Polar.
 */
export const BoostPurchaseModal = observer(function BoostPurchaseModal(props: {
	guildId?: string | null;
	guildName?: string | null;
	'data-flx'?: string;
}) {
	const {i18n} = useLingui();
	const [quantity, setQuantity] = useState(1);
	const [busy, setBusy] = useState(false);
	const price = BoostState.userBoosts?.boost_price ?? {amount_minor: 299, currency: 'usd'};
	const locale = LocaleUtils.getCurrentLocale();
	const unitLabel = formatMinorUnitPrice(price.amount_minor, price.currency, locale) ?? 'US$2.99';
	const totalLabel = formatMinorUnitPrice(price.amount_minor * quantity, price.currency, locale) ?? unitLabel;
	return (
		<Modal.Root size="medium" data-flx={props['data-flx'] ?? 'boost.boost-purchase-modal.modal-root'}>
			<Modal.Header title={i18n._(TITLE_DESCRIPTOR)} data-flx="boost.boost-purchase-modal.header" />
			<Modal.Content data-flx="boost.boost-purchase-modal.content">
				<div className={styles.container} data-flx="boost.boost-purchase-modal.container">
					<div className={styles.hero}>
						<BoostIcon className={styles.rocket} data-flx="boost.boost-purchase-modal.rocket" />
						<div>
							<p className={styles.heroTitle}>
								<Trans>Boosts that lift a server</Trans>
							</p>
							<p className={styles.heroNote}>
								{props.guildName
									? i18n._(FOR_GUILD_DESCRIPTOR, {guildName: props.guildName})
									: i18n._(GENERIC_DESCRIPTOR)}
							</p>
						</div>
					</div>
					<div className={styles.row}>
						<div>
							<div className={styles.label}>{i18n._(QUANTITY_DESCRIPTOR)}</div>
							<div className={styles.sublabel}>{i18n._(EACH_DESCRIPTOR, {price: unitLabel})}</div>
						</div>
						<div className={styles.stepper}>
							<button
								type="button"
								className={styles.stepButton}
								disabled={quantity <= 1}
								aria-label="-"
								onClick={() => setQuantity((q) => Math.max(1, q - 1))}
								data-flx="boost.boost-purchase-modal.minus"
							>
								<MinusIcon weight="bold" data-flx="boost.boost-purchase-modal.minus-icon" />
							</button>
							<span className={styles.quantity}>{quantity}</span>
							<button
								type="button"
								className={styles.stepButton}
								disabled={quantity >= BOOST_MAX_PURCHASE_QUANTITY}
								aria-label="+"
								onClick={() => setQuantity((q) => Math.min(BOOST_MAX_PURCHASE_QUANTITY, q + 1))}
								data-flx="boost.boost-purchase-modal.plus"
							>
								<PlusIcon weight="bold" data-flx="boost.boost-purchase-modal.plus-icon" />
							</button>
						</div>
					</div>
					<div className={styles.row}>
						<span className={styles.label}>{i18n._(SUBTOTAL_DESCRIPTOR)}</span>
						<span className={styles.total}>{i18n._(PER_MONTH_DESCRIPTOR, {price: totalLabel})}</span>
					</div>
					<p className={styles.note}>{i18n._(NOTE_DESCRIPTOR)}</p>
				</div>
			</Modal.Content>
			<Modal.Footer data-flx="boost.boost-purchase-modal.footer">
				<div className={styles.footer}>
					<Button
						variant="secondary"
						fitContent
						onClick={() => ModalCommands.pop()}
						data-flx="boost.boost-purchase-modal.cancel"
					>
						<Trans>Cancel</Trans>
					</Button>
					<Button
						variant="primary"
						fitContent
						disabled={busy}
						onClick={() => {
							setBusy(true);
							// Synchronous call: reserves the checkout tab inside the click.
							void BoostCommands.startBoostCheckout(props.guildId ?? null, quantity)
								.then(() => ModalCommands.pop())
								.catch(() => ToastCommands.error(i18n._(FAILED_DESCRIPTOR)))
								.finally(() => setBusy(false));
						}}
						data-flx="boost.boost-purchase-modal.continue"
					>
						<BoostIcon size={20} data-flx="boost.boost-purchase-modal.continue-rocket" />
						<Trans>Continue to payment</Trans>
					</Button>
				</div>
			</Modal.Footer>
		</Modal.Root>
	);
});
