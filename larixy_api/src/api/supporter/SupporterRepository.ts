// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {SupporterCheckoutRow, SupporterOrderRow, SupporterTotalRow} from '@app/api/database/types/SupporterTypes';
import {SupporterCheckouts, SupporterOrders, SupporterOrdersByBuyer, SupporterTotals} from '@app/api/Tables';

const FETCH_ORDER_QUERY = SupporterOrders.selectCql({where: SupporterOrders.where.eq('order_id'), limit: 1});
const FETCH_ORDERS_BY_BUYER_QUERY = SupporterOrdersByBuyer.selectCql({
	where: SupporterOrdersByBuyer.where.eq('buyer_id'),
});
const FETCH_TOTAL_QUERY = SupporterTotals.selectCql({where: SupporterTotals.where.eq('user_id'), limit: 1});
const FETCH_CHECKOUT_QUERY = SupporterCheckouts.selectCql({
	where: SupporterCheckouts.where.eq('user_id'),
	limit: 1,
});

export class SupporterRepository {
	async findOrder(orderId: string): Promise<SupporterOrderRow | null> {
		return fetchOne<SupporterOrderRow>(FETCH_ORDER_QUERY, {order_id: orderId});
	}

	async listOrdersByBuyer(buyerId: UserID): Promise<Array<SupporterOrderRow>> {
		return fetchMany<SupporterOrderRow>(FETCH_ORDERS_BY_BUYER_QUERY, {buyer_id: buyerId});
	}

	/** Writes both the by-order row (idempotency key) and the by-buyer listing row. */
	async upsertOrder(row: SupporterOrderRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(SupporterOrders.insert(row));
		batch.addPrepared(SupporterOrdersByBuyer.insert(row));
		await batch.execute();
	}

	async findTotal(userId: UserID): Promise<SupporterTotalRow | null> {
		return fetchOne<SupporterTotalRow>(FETCH_TOTAL_QUERY, {user_id: userId});
	}

	async upsertTotal(row: SupporterTotalRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(SupporterTotals.insert(row));
		await batch.execute();
	}

	async findCheckout(userId: UserID): Promise<SupporterCheckoutRow | null> {
		return fetchOne<SupporterCheckoutRow>(FETCH_CHECKOUT_QUERY, {user_id: userId});
	}

	async upsertCheckout(row: SupporterCheckoutRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(SupporterCheckouts.insert(row));
		await batch.execute();
	}

	async deleteCheckout(userId: UserID): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(
			SupporterCheckouts.delete({where: SupporterCheckouts.where.eq('user_id')}).bind({user_id: userId}),
		);
		await batch.execute();
	}
}
