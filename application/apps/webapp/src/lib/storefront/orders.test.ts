import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, expect, it, vi } from 'vitest';
import { confirmStorefrontOrder, loadStorefrontOrder } from './orders';

const database = vi.hoisted(() => ({ transaction: vi.fn(), select: vi.fn() }));
vi.mock('@repo/db/client', () => ({ db: database }));

type Order = {
  id: string;
  userId: string;
  product: string;
  quantity: number;
  totalCents: number;
  currency: string;
  stockRemaining: number;
};

const firstId = 'c53cb64f-3b38-465e-9217-e9f70d591fed';
const secondId = '55da9bdb-c50d-4c44-9575-33c8ebf9773f';
const product = { sku: 'ORANGE-BIKE-LIGHT', product: 'Orange bike light', quantity: 1, totalCents: 2400, currency: 'USD' };
const drafts = new Map([
  [firstId, { id: firstId, userId: 'owner', ...product }],
  [secondId, { id: secondId, userId: 'other-owner', ...product }],
]);
const dialect = new PgDialect();
let committed: { stock: number; orders: Map<string, Order>; version: number };
let conflictsRemaining: number;
let failInsert: boolean;

function select(orders: Map<string, Order>) {
  return {
    from: (table: Parameters<typeof getTableName>[0]) => ({
      where: (where: SQL) => ({
        limit: async () => {
          const [id, userId] = dialect.sqlToQuery(where).params;
          const source = getTableName(table) === 'StorefrontDraft' ? drafts : orders;
          const row = source.get(String(id));
          return row && row.userId === userId ? [row] : [];
        },
      }),
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  committed = { stock: 1, orders: new Map(), version: 0 };
  conflictsRemaining = 0;
  failInsert = false;
  database.select.mockImplementation(() => select(committed.orders));
  database.transaction.mockImplementation(async (run) => {
    const orders = new Map(committed.orders);
    const version = committed.version;
    let stock = committed.stock;
    let changed = false;
    const result = await run({
      select: () => select(orders),
      update: () => ({
        set: ({ stock: change }: { stock: SQL }) => ({
          where: (where: SQL) => ({
            returning: async () => {
              const filter = dialect.sqlToQuery(where);
              const [quantity] = dialect.sqlToQuery(change).params;
              expect(filter.params).toEqual(['ORANGE-BIKE-LIGHT', quantity]);
              expect(filter.sql).toMatch(/"stock" >= \$2/);
              if (stock < Number(quantity)) return [];
              stock -= Number(quantity);
              changed = true;
              return [{ stock }];
            },
          }),
        }),
      }),
      insert: () => ({
        values: (order: Order) => ({
          returning: async () => {
            if (failInsert) throw new Error('forced insert failure');
            orders.set(order.id, order);
            return [order];
          },
        }),
      }),
    });
    if (changed) {
      if (conflictsRemaining > 0) {
        conflictsRemaining--;
        throw { cause: { code: '40001' } };
      }
      if (version !== committed.version) throw { code: '40001' };
      committed = { stock, orders, version: version + 1 };
    }
    return result;
  });
});

it('commits once for concurrent confirmation of the same draft', async () => {
  const [first, second] = await Promise.all([
    confirmStorefrontOrder('owner', firstId),
    confirmStorefrontOrder('owner', firstId),
  ]);
  expect([first.created, second.created].sort()).toEqual([false, true]);
  expect(first.order).toEqual(second.order);
  expect(committed.stock).toBe(0);
  expect(committed.orders.size).toBe(1);
});

it('retries an OCC conflict and does not oversell when two drafts compete for the last unit', async () => {
  conflictsRemaining = 1;
  const outcomes = await Promise.allSettled([
    confirmStorefrontOrder('owner', firstId),
    confirmStorefrontOrder('other-owner', secondId),
  ]);
  expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({ reason: { code: 'stock_unavailable' } });
  expect(committed.stock).toBe(0);
  expect(committed.orders.size).toBe(1);
});

it('rolls stock back if the order insert fails', async () => {
  failInsert = true;
  await expect(confirmStorefrontOrder('owner', firstId)).rejects.toThrow('forced insert failure');
  expect(committed.stock).toBe(1);
  expect(committed.orders.size).toBe(0);
});

it('uses owner-scoped queries for drafts and saved receipts', async () => {
  await expect(confirmStorefrontOrder('other-owner', firstId)).rejects.toMatchObject({ code: 'draft_not_found' });
  await confirmStorefrontOrder('owner', firstId);
  expect(await loadStorefrontOrder('other-owner', firstId)).toBeNull();
  expect(await loadStorefrontOrder('owner', secondId)).toBeNull();
  expect(await loadStorefrontOrder('owner', 'invalid')).toBeNull();
  expect(await loadStorefrontOrder('owner', firstId)).toMatchObject({ id: firstId, stockRemaining: 0 });
});
