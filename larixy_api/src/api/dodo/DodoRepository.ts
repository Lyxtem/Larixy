// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {DodoSubscriptionRow, DodoWebhookEventRow} from '@app/api/database/types/DodoTypes';
import {
	DodoSubscriptions,
	DodoSubscriptionsByCustomer,
	DodoSubscriptionsBySubscription,
	DodoWebhookEvents,
} from '@app/api/Tables';

const FETCH_LINK_BY_USER_QUERY = DodoSubscriptions.selectCql({
	where: DodoSubscriptions.where.eq('user_id'),
	limit: 1,
});

const FETCH_LINK_USER_BY_CUSTOMER_QUERY = DodoSubscriptionsByCustomer.selectCql({
	columns: ['user_id'],
	where: DodoSubscriptionsByCustomer.where.eq('dodo_customer_id'),
	limit: 1,
});

const FETCH_LINK_USER_BY_SUBSCRIPTION_QUERY = DodoSubscriptionsBySubscription.selectCql({
	columns: ['user_id'],
	where: DodoSubscriptionsBySubscription.where.eq('dodo_subscription_id'),
	limit: 1,
});

const FETCH_EVENT_BY_ID_QUERY = DodoWebhookEvents.selectCql({
	columns: ['event_id'],
	where: DodoWebhookEvents.where.eq('event_id'),
	limit: 1,
});

export class DodoRepository {
	async findLinkByUser(userId: UserID): Promise<DodoSubscriptionRow | null> {
		return fetchOne<DodoSubscriptionRow>(FETCH_LINK_BY_USER_QUERY, {user_id: userId});
	}

	async findLinkByCustomerId(customerId: string): Promise<DodoSubscriptionRow | null> {
		const link = await fetchOne<{user_id: UserID}>(FETCH_LINK_USER_BY_CUSTOMER_QUERY, {
			dodo_customer_id: customerId,
		});
		if (!link) {
			return null;
		}
		return this.findLinkByUser(link.user_id);
	}

	async findLinkBySubscriptionId(subscriptionId: string): Promise<DodoSubscriptionRow | null> {
		const link = await fetchOne<{user_id: UserID}>(FETCH_LINK_USER_BY_SUBSCRIPTION_QUERY, {
			dodo_subscription_id: subscriptionId,
		});
		if (!link) {
			return null;
		}
		return this.findLinkByUser(link.user_id);
	}

	async upsertLink(userId: UserID, patch: Partial<Omit<DodoSubscriptionRow, 'user_id'>>): Promise<DodoSubscriptionRow> {
		const current = await this.findLinkByUser(userId);
		const next: DodoSubscriptionRow = {
			user_id: userId,
			dodo_customer_id: patch.dodo_customer_id ?? current?.dodo_customer_id ?? '',
			dodo_subscription_id:
				patch.dodo_subscription_id !== undefined
					? patch.dodo_subscription_id
					: (current?.dodo_subscription_id ?? null),
			status: patch.status !== undefined ? patch.status : (current?.status ?? null),
			cancel_at_next_billing_date:
				patch.cancel_at_next_billing_date ?? current?.cancel_at_next_billing_date ?? false,
			next_billing_date:
				patch.next_billing_date !== undefined ? patch.next_billing_date : (current?.next_billing_date ?? null),
			updated_at: new Date(),
		};
		const batch = new BatchBuilder();
		batch.addPrepared(DodoSubscriptions.insert(next));
		if (next.dodo_customer_id) {
			batch.addPrepared(
				DodoSubscriptionsByCustomer.upsertAll({
					dodo_customer_id: next.dodo_customer_id,
					user_id: userId,
					dodo_subscription_id: next.dodo_subscription_id,
				}),
			);
		}
		if (next.dodo_subscription_id) {
			batch.addPrepared(
				DodoSubscriptionsBySubscription.upsertAll({
					dodo_subscription_id: next.dodo_subscription_id,
					user_id: userId,
					dodo_customer_id: next.dodo_customer_id,
				}),
			);
		}
		await batch.execute();
		return next;
	}

	async hasProcessedEvent(eventId: string): Promise<boolean> {
		const row = await fetchOne<Pick<DodoWebhookEventRow, 'event_id'>>(FETCH_EVENT_BY_ID_QUERY, {
			event_id: eventId,
		});
		return row !== null;
	}

	async recordProcessedEvent(eventId: string, eventType: string): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(
			DodoWebhookEvents.insert({event_id: eventId, event_type: eventType, received_at: new Date()}),
		);
		await batch.execute();
	}
}
