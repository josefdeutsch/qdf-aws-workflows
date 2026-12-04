import { getTableName, sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  confirmStorefrontOrder,
  listStorefrontOrders,
  loadStorefrontDraft,
  loadStorefrontOrder,
  mutateStorefrontDraft,
} from './orders';

const database = vi.hoisted(() => ({
  transaction: vi.fn<(run: (tx: unknown) => unknown) => Promise<unknown>>(),
  select: vi.fn<(fields?: Record<string, unknown>) => unknown>(),
}));
vi.mock('@repo/db/client', () => ({ db: database }));

type Draft = {
  id: string;
  userId: string;
  sku: string;
  product: string;
  quantity: number;
  totalCents: number;
  currency: string;
};
type Order = Draft & { stockRemaining: number };

const firstId = 'c53cb64f-3b38-465e-9217-e9f70d591fed';
const secondId = '55da9bdb-c50d-4c44-9575-33c8ebf9773f';
const replacementId = '6dcfa674-68a5-4300-9950-a3e0813c9607';
const product = {
  sku: 'ORANGE-BIKE-LIGHT',
  product: 'Orange bike light',
  quantity: 1,
  totalCents: 2400,
  currency: 'USD',
};
const initialDrafts = new Map([
  [firstId, { id: firstId, userId: 'owner', ...product }],
  [secondId, { id: secondId, userId: 'other-owner', ...product }],
]);
const dialect = new PgDialect();
let committed: { stock: number; orders: Map<string, Order>; drafts: Map<string, Draft>; version: number };
let conflictsRemaining: number;
let failInsert: boolean;

function project(row: object, fields: Record<string, unknown> | undefined) {
  return fields ? Object.fromEntries(Object.entries(row).filter(([field]) => field in fields)) : row;
}

function select(
  orders: Map<string, Order>,
  drafts: Map<string, Draft>,
  stock: number,
  fields?: Record<string, unknown>,
) {
  return {
    from: (table: Parameters<typeof getTableName>[0]) => ({
      where: (where: SQL) => ({
        getSQL: () => sql`select id from ${table} where ${where}`,
        limit: async () => {
          const query = dialect.sqlToQuery(where);
          const [id, userId] = query.params;
          const tableName = getTableName(table);
          if (tableName === 'StorefrontProduct') {
            return id === product.sku ? [{ name: product.product, unitPriceCents: 3200, currency: 'USD', stock }] : [];
          }
          if (
            tableName === 'StorefrontDraft' &&
            query.sql.includes('not exists') &&
            orders.get(String(id))?.userId === userId
          )
            return [];
          const source = tableName === 'StorefrontDraft' ? drafts : orders;
          const row = source.get(String(id));
          return row && row.userId === userId ? [project(row, fields)] : [];
        },
        orderBy: (timestamp: SQL, tiebreaker: SQL) => {
          expect(getTableName(table)).toBe('StorefrontOrder');
          expect(dialect.sqlToQuery(timestamp).sql).toContain('"confirmedAt" desc');
          expect(dialect.sqlToQuery(tiebreaker).sql).toContain('"id" desc');
          return {
            limit: async (count: number) => {
              expect(count).toBe(6);
              const [userId] = dialect.sqlToQuery(where).params;
              return [...orders.values()]
                .filter((row) => row.userId === userId)
                .slice(0, count)
                .map((row) => project(row, fields));
            },
          };
        },
      }),
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  committed = { stock: 1, orders: new Map(), drafts: new Map(initialDrafts), version: 0 };
  conflictsRemaining = 0;
  failInsert = false;
  database.select.mockImplementation((fields) => select(committed.orders, committed.drafts, committed.stock, fields));
  database.transaction.mockImplementation(async (run) => {
    const orders = new Map(committed.orders);
    const drafts = new Map(committed.drafts);
    const version = committed.version;
    let stock = committed.stock;
    let changed = false;
    const result = await run({
      select: (fields?: Record<string, unknown>) => select(orders, drafts, stock, fields),
      delete: (table: Parameters<typeof getTableName>[0]) => ({
        where: async (where: SQL) => {
          if (getTableName(table) !== 'StorefrontDraft') throw new Error('Only a draft should be deleted.');
          const [id, userId] = dialect.sqlToQuery(where).params;
          const existing = drafts.get(String(id));
          if (existing && existing.userId === userId) {
            drafts.delete(String(id));
            changed = true;
            return { rowCount: 1 };
          }
          return { rowCount: 0 };
        },
      }),
      update: () => ({
        set: ({ stock: change }: { stock: SQL }) => ({
          where: (where: SQL) => ({
            returning: async () => {
              const filter = dialect.sqlToQuery(where);
              const [quantity] = dialect.sqlToQuery(change).params;
              if (
                filter.params.length !== 2 ||
                filter.params[0] !== product.sku ||
                filter.params[1] !== quantity ||
                !filter.sql.includes('"stock" >= $2')
              ) {
                throw new Error('The stock update must guard the same quantity and SKU.');
              }
              if (stock < Number(quantity)) return [];
              stock -= Number(quantity);
              changed = true;
              return [{ stock }];
            },
          }),
        }),
      }),
      insert: (table: Parameters<typeof getTableName>[0]) => ({
        values: (data: Order | Omit<Draft, 'id'>) => ({
          returning: async (fields: Record<string, unknown>) => {
            if (failInsert) throw new Error('forced insert failure');
            if (getTableName(table) === 'StorefrontDraft') {
              const draft = { ...data, id: replacementId };
              drafts.set(draft.id, draft);
              return [project(draft, fields)];
            }
            if ('stockRemaining' in data) orders.set(data.id, data);
            return [project(data, fields)];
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
      committed = { stock, orders, drafts, version: version + 1 };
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
  expect(committed.drafts.has(firstId)).toBe(true);
});

it('recalculates an edit against the current catalog and blocks stale confirmation', async () => {
  committed.stock = 3;
  const edited = await mutateStorefrontDraft('owner', { action: 'edit', draftId: firstId, quantity: 2 });
  expect(edited).toEqual({
    id: replacementId,
    sku: product.sku,
    product: product.product,
    quantity: 2,
    totalCents: 6400,
    currency: 'USD',
  });
  expect(await loadStorefrontDraft('owner', replacementId)).toEqual(edited);
  expect(await loadStorefrontDraft('other-owner', replacementId)).toBeNull();
  expect(committed.stock).toBe(3);
  await expect(confirmStorefrontOrder('owner', firstId)).rejects.toMatchObject({ code: 'draft_not_found' });
  expect((await confirmStorefrontOrder('owner', replacementId)).order).toMatchObject({
    quantity: 2,
    totalCents: 6400,
    stockRemaining: 1,
  });
});

it('retains the active draft when the requested replacement is out of stock', async () => {
  await expect(mutateStorefrontDraft('owner', { action: 'edit', draftId: firstId, quantity: 2 })).rejects.toMatchObject(
    { code: 'stock_unavailable' },
  );
  expect(await loadStorefrontDraft('owner', firstId)).toMatchObject({ id: firstId, quantity: 1 });
  expect(committed.stock).toBe(1);
});

it('serializes draft removal and confirmation while enforcing draft ownership', async () => {
  await expect(mutateStorefrontDraft('other-owner', { action: 'remove', draftId: firstId })).rejects.toMatchObject({
    code: 'draft_not_found',
  });
  const [removed, confirmed] = await Promise.allSettled([
    mutateStorefrontDraft('owner', { action: 'remove', draftId: firstId }),
    confirmStorefrontOrder('owner', firstId),
  ]);
  expect(removed).toEqual({ status: 'fulfilled', value: null });
  expect(confirmed).toMatchObject({ status: 'rejected', reason: { code: 'draft_not_found' } });
  expect(await loadStorefrontDraft('owner', firstId)).toBeNull();
  expect(committed.stock).toBe(1);
  expect(committed.orders.size).toBe(0);
});

it('excludes legacy confirmed drafts while preserving replay and saved-order ownership', async () => {
  const legacyOrder = { ...initialDrafts.get(firstId)!, stockRemaining: 0 };
  committed.orders.set(firstId, legacyOrder);
  expect(await loadStorefrontDraft('owner', firstId)).toBeNull();
  await expect(mutateStorefrontDraft('owner', { action: 'remove', draftId: firstId })).rejects.toMatchObject({
    code: 'already_confirmed',
  });
  expect(await confirmStorefrontOrder('owner', firstId)).toMatchObject({ created: false, order: { id: firstId } });
  expect(await listStorefrontOrders('owner')).toEqual([
    {
      id: firstId,
      product: legacyOrder.product,
      quantity: legacyOrder.quantity,
      totalCents: legacyOrder.totalCents,
      currency: legacyOrder.currency,
    },
  ]);
  expect(await listStorefrontOrders('other-owner')).toEqual([]);
});

it('uses owner-scoped queries for drafts and saved receipts', async () => {
  await expect(confirmStorefrontOrder('other-owner', firstId)).rejects.toMatchObject({ code: 'draft_not_found' });
  await confirmStorefrontOrder('owner', firstId);
  expect(await loadStorefrontOrder('other-owner', firstId)).toBeNull();
  expect(await loadStorefrontOrder('owner', secondId)).toBeNull();
  expect(await loadStorefrontOrder('owner', 'invalid')).toBeNull();
  expect(await loadStorefrontOrder('owner', firstId)).toMatchObject({ id: firstId, stockRemaining: 0 });
});
