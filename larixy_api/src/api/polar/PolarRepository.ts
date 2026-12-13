// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	PolarBoostSubscriptionRow,
	PolarSubscriptionRow,
	PolarWebhookEventRow,
} from '@app/api/database/types/PolarTypes';
import {
	PolarBoostSubscriptions,
	PolarBoostSubscriptionsByUser,
	PolarSubscriptions,
	PolarSubscriptionsByCustomer,
	PolarSubscriptionsBySubscription,
	PolarWebhookEvents,
} from '@app/api/Tables';

const FETCH_LINK_BY_USER_QUERY = PolarSubscriptions.selectCql({
	where: PolarSubscriptions.where.eq('user_id'),
	limit: 1,
});

const FETCH_LINK_USER_BY_CUSTOMER_QUERY = PolarSubscriptionsByCustomer.selectCql({
	columns: ['user_id'],
	where: PolarSubscriptionsByCustomer.where.eq('polar_customer_id'),
	limit: 1,
});

const FETCH_LINK_USER_BY_SUBSCRIPTION_QUERY = PolarSubscriptionsBySubscription.selectCql({
	columns: ['user_id'],
	where: PolarSubscriptionsBySubscription.where.eq('polar_subscription_id'),
	limit: 1,
});

const FETCH_BOOST_SUBSCRIPTION_QUERY = PolarBoostSubscriptions.selectCql({
	where: PolarBoostSubscriptions.where.eq('polar_subscription_id'),
	limit: 1,
});

const LIST_BOOST_SUBSCRIPTIONS_BY_USER_QUERY = PolarBoostSubscriptionsByUser.selectCql({
	where: PolarBoostSubscriptionsByUser.where.eq('user_id'),
});

const FETCH_EVENT_BY_ID_QUERY = PolarWebhookEvents.selectCql({
	columns: ['event_id'],
	where: PolarWebhookEvents.where.eq('event_id'),
	limit: 1,
});

export class PolarRepository {
	async findLinkByUser(userId: UserID): Promise<PolarSubscriptionRow | null> {
		return fetchOne<PolarSubscriptionRow>(FETCH_LINK_BY_USER_QUERY, {user_id: userId});
	}

	async findLinkByCustomerId(customerId: string): Promise<PolarSubscriptionRow | null> {
		const link = await fetchOne<{user_id: UserID}>(FETCH_LINK_USER_BY_CUSTOMER_QUERY, {
			polar_customer_id: customerId,
		});
		if (!link) {
			return null;
		}
		return this.findLinkByUser(link.user_id);
	}

	async findLinkBySubscriptionId(subscriptionId: string): Promise<PolarSubscriptionRow | null> {
		const link = await fetchOne<{user_id: UserID}>(FETCH_LINK_USER_BY_SUBSCRIPTION_QUERY, {
			polar_subscription_id: subscriptionId,
		});
		if (!link) {
			return null;
		}
		return this.findLinkByUser(link.user_id);
	}

	async upsertLink(
		userId: UserID,
		patch: Partial<Omit<PolarSubscriptionRow, 'user_id'>>,
	): Promise<PolarSubscriptionRow> {
		const current = await this.findLinkByUser(userId);
		const next: PolarSubscriptionRow = {
			user_id: userId,
			polar_customer_id: patch.polar_customer_id ?? current?.polar_customer_id ?? '',
			polar_subscription_id:
				patch.polar_subscription_id !== undefined
					? patch.polar_subscription_id
					: (current?.polar_subscription_id ?? null),
			status: patch.status !== undefined ? patch.status : (current?.status ?? null),
			cancel_at_period_end: patch.cancel_at_period_end ?? current?.cancel_at_period_end ?? false,
			current_period_end:
				patch.current_period_end !== undefined ? patch.current_period_end : (current?.current_period_end ?? null),
			updated_at: new Date(),
		};
		const batch = new BatchBuilder();
		batch.addPrepared(PolarSubscriptions.insert(next));
		if (next.polar_customer_id) {
			batch.addPrepared(
				PolarSubscriptionsByCustomer.upsertAll({
					polar_customer_id: next.polar_customer_id,
					user_id: userId,
					polar_subscription_id: next.polar_subscription_id,
				}),
			);
		}
		if (next.polar_subscription_id) {
			batch.addPrepared(
				PolarSubscriptionsBySubscription.upsertAll({
					polar_subscription_id: next.polar_subscription_id,
					user_id: userId,
					polar_customer_id: next.polar_customer_id,
				}),
			);
		}
		await batch.execute();
		return next;
	}

	async findBoostSubscription(polarSubscriptionId: string): Promise<PolarBoostSubscriptionRow | null> {
		return fetchOne<PolarBoostSubscriptionRow>(FETCH_BOOST_SUBSCRIPTION_QUERY, {
			polar_subscription_id: polarSubscriptionId,
		});
	}

	async listBoostSubscriptionsByUser(userId: UserID): Promise<Array<PolarBoostSubscriptionRow>> {
		return fetchMany<PolarBoostSubscriptionRow>(LIST_BOOST_SUBSCRIPTIONS_BY_USER_QUERY, {user_id: userId});
	}

	/**
	 * Writes one extra boost subscription and its by-user mirror. Boost
	 * subscriptions never touch the Premium link row: with several
	 * subscriptions per customer, upsertLink would overwrite the Premium
	 * subscription id with a boost one.
	 */
	async upsertBoostSubscription(row: PolarBoostSubscriptionRow): Promise<PolarBoostSubscriptionRow> {
		const next = {...row, updated_at: new Date()};
		const batch = new BatchBuilder();
		batch.addPrepared(PolarBoostSubscriptions.insert(next));
		batch.addPrepared(PolarBoostSubscriptionsByUser.insert(next));
		await batch.execute();
		return next;
	}

	async hasProcessedEvent(eventId: string): Promise<boolean> {
		const row = await fetchOne<Pick<PolarWebhookEventRow, 'event_id'>>(FETCH_EVENT_BY_ID_QUERY, {
			event_id: eventId,
		});
		return row !== null;
	}

	async recordProcessedEvent(eventId: string, eventType: string): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(PolarWebhookEvents.insert({event_id: eventId, event_type: eventType, received_at: new Date()}));
		await batch.execute();
	}
}
