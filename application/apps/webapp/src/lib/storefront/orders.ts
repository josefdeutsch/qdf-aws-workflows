import { db } from '@repo/db/client';
import { storefrontDrafts, storefrontOrders, storefrontProducts } from '@repo/db/schema';
import { and, desc, eq, gte, notExists, sql } from 'drizzle-orm';
import {
  orderIdSchema,
  StorefrontError,
  type CartAction,
  type DraftPreview,
  type StorefrontOrder,
  type StorefrontOrderDeletion,
  type StorefrontOrderSummary,
} from './contracts';

const draftFields = {
  id: storefrontDrafts.id,
  sku: storefrontDrafts.sku,
  product: storefrontDrafts.product,
  quantity: storefrontDrafts.quantity,
  totalCents: storefrontDrafts.totalCents,
  currency: storefrontDrafts.currency,
};

const orderSummaryFields = {
  id: storefrontOrders.id,
  product: storefrontOrders.product,
  quantity: storefrontOrders.quantity,
  totalCents: storefrontOrders.totalCents,
  currency: storefrontOrders.currency,
};

const orderFields = {
  ...orderSummaryFields,
  stockRemaining: storefrontOrders.stockRemaining,
};

type StorefrontTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function ownedDraft(userId: string, draftId: string) {
  return and(eq(storefrontDrafts.id, draftId), eq(storefrontDrafts.userId, userId));
}

function ownedOrder(userId: string, orderId: string) {
  return and(eq(storefrontOrders.id, orderId), eq(storefrontOrders.userId, userId));
}

export async function loadStorefrontProduct(sku: string, database: Pick<typeof db, 'select'> = db) {
  const [product] = await database.select().from(storefrontProducts).where(eq(storefrontProducts.sku, sku)).limit(1);
  return product ?? null;
}

async function findStorefrontOrder(database: Pick<typeof db, 'select'>, userId: string, orderId: string) {
  const [order] = await database.select(orderFields).from(storefrontOrders).where(ownedOrder(userId, orderId)).limit(1);
  return order ?? null;
}

export async function loadStorefrontOrder(userId: string, orderId: string): Promise<StorefrontOrder | null> {
  if (!orderIdSchema.safeParse(orderId).success) return null;
  return findStorefrontOrder(db, userId, orderId);
}

export async function listStorefrontOrders(userId: string): Promise<StorefrontOrderSummary[]> {
  return db
    .select(orderSummaryFields)
    .from(storefrontOrders)
    .where(eq(storefrontOrders.userId, userId))
    .orderBy(desc(storefrontOrders.confirmedAt), desc(storefrontOrders.id));
}

export async function loadStorefrontDraft(userId: string, draftId: string): Promise<DraftPreview | null> {
  if (!orderIdSchema.safeParse(draftId).success) return null;
  const receipt = db.select({ id: storefrontOrders.id }).from(storefrontOrders).where(ownedOrder(userId, draftId));
  const [draft] = await db
    .select(draftFields)
    .from(storefrontDrafts)
    .where(and(ownedDraft(userId, draftId), notExists(receipt)))
    .limit(1);
  return draft ?? null;
}

async function insertStorefrontDraft(
  database: Pick<typeof db, 'select' | 'insert'>,
  userId: string,
  sku: string,
  quantity: number,
): Promise<DraftPreview> {
  const product = await loadStorefrontProduct(sku, database);
  if (!product) throw new StorefrontError(404, 'product_not_found', 'That demo product was not found.');
  if (product.stock < quantity) {
    throw new StorefrontError(409, 'stock_unavailable', 'There is not enough stock to draft that quantity.');
  }
  const [draft] = await database
    .insert(storefrontDrafts)
    .values({
      userId,
      sku,
      product: product.name,
      quantity,
      totalCents: product.unitPriceCents * quantity,
      currency: product.currency,
    })
    .returning(draftFields);
  return draft;
}

export function createStorefrontDraft(userId: string, sku: string, quantity: number): Promise<DraftPreview> {
  return insertStorefrontDraft(db, userId, sku, quantity);
}

const retryableSqlStates = new Set(['40001', '23505']);

function isRetryableOrderConflict(error: unknown) {
  // Drizzle can wrap the PostgreSQL error in a query error. Inspect only the code.
  for (let depth = 0; depth < 4 && typeof error === 'object' && error !== null; depth++) {
    if ('code' in error && typeof error.code === 'string' && retryableSqlStates.has(error.code)) return true;
    error = 'cause' in error ? error.cause : undefined;
  }
  return false;
}

async function retryStorefrontConflict<T>(operation: () => Promise<T>, conflictMessage: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableOrderConflict(error)) throw error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw new StorefrontError(409, 'transaction_conflict', conflictMessage);
}

async function consumeStorefrontDraft(tx: StorefrontTransaction, userId: string, draftId: string) {
  const filter = ownedDraft(userId, draftId);
  const [draft] = await tx.select().from(storefrontDrafts).where(filter).limit(1);
  if (!draft) throw new StorefrontError(404, 'draft_not_found', 'This order draft was not found.');

  // Confirm, edit, and remove all write this row, so competing DSQL transactions retry.
  const { rowCount } = await tx.delete(storefrontDrafts).where(filter);
  if (rowCount !== 1) throw new StorefrontError(404, 'draft_not_found', 'This order draft was not found.');
  return draft;
}

export function mutateStorefrontDraft(userId: string, action: Exclude<CartAction, { action: 'add' }>) {
  return retryStorefrontConflict(
    () =>
      db.transaction(async (tx) => {
        if (await findStorefrontOrder(tx, userId, action.draftId)) {
          throw new StorefrontError(409, 'already_confirmed', 'This order was already confirmed.');
        }
        const draft = await consumeStorefrontDraft(tx, userId, action.draftId);
        // A replacement gets a new ID so confirming a stale preview cannot approve an edit.
        if (action.action === 'edit') return insertStorefrontDraft(tx, userId, draft.sku, action.quantity);
        return null;
      }),
    'The cart changed while you were editing it. Try again.',
  );
}

export function confirmStorefrontOrder(
  userId: string,
  draftId: string,
): Promise<{ order: StorefrontOrder; created: boolean }> {
  return retryStorefrontConflict(
    () =>
      db.transaction(async (tx) => {
        const existing = await findStorefrontOrder(tx, userId, draftId);
        if (existing) return { order: existing, created: false };
        const draft = await consumeStorefrontDraft(tx, userId, draftId);

        const [remaining] = await tx
          .update(storefrontProducts)
          .set({ stock: sql`${storefrontProducts.stock} - ${draft.quantity}` })
          .where(and(eq(storefrontProducts.sku, draft.sku), gte(storefrontProducts.stock, draft.quantity)))
          .returning({ stock: storefrontProducts.stock });
        if (!remaining) {
          throw new StorefrontError(409, 'stock_unavailable', 'Stock changed. This order could not be confirmed.');
        }

        const [order] = await tx
          .insert(storefrontOrders)
          .values({
            id: draft.id,
            userId,
            sku: draft.sku,
            product: draft.product,
            quantity: draft.quantity,
            totalCents: draft.totalCents,
            currency: draft.currency,
            stockRemaining: remaining.stock,
          })
          .returning(orderFields);
        return { order, created: true };
      }),
    'The order could not be confirmed yet. Try again.',
  );
}

export function deleteStorefrontOrder(userId: string, orderId: string): Promise<StorefrontOrderDeletion> {
  return retryStorefrontConflict(
    () =>
      db.transaction(async (tx) => {
        const filter = ownedOrder(userId, orderId);
        const [order] = await tx
          .select({ sku: storefrontOrders.sku, quantity: storefrontOrders.quantity })
          .from(storefrontOrders)
          .where(filter)
          .limit(1);
        if (!order) throw new StorefrontError(404, 'order_not_found', 'This saved order was not found.');

        const { rowCount } = await tx.delete(storefrontOrders).where(filter);
        if (rowCount !== 1) throw new StorefrontError(404, 'order_not_found', 'This saved order was not found.');

        // Older confirmations kept their draft. Removing it prevents replay from recreating the order.
        await tx.delete(storefrontDrafts).where(ownedDraft(userId, orderId));

        const [restocked] = await tx
          .update(storefrontProducts)
          .set({ stock: sql`${storefrontProducts.stock} + ${order.quantity}` })
          .where(eq(storefrontProducts.sku, order.sku))
          .returning({ stock: storefrontProducts.stock });
        if (!restocked)
          throw new StorefrontError(
            409,
            'product_not_found',
            'This order could not be deleted because its product was not found.',
          );

        return { orderId, stockAvailable: restocked.stock };
      }),
    'The order could not be deleted yet. Try again.',
  );
}
