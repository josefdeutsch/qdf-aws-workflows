import { db } from '@repo/db/client';
import { storefrontDrafts, storefrontOrders, storefrontProducts } from '@repo/db/schema';
import { and, eq, gte, sql } from 'drizzle-orm';
import { orderIdSchema, StorefrontError, type DraftPreview, type StorefrontOrder } from './contracts';

const draftFields = {
  id: storefrontDrafts.id,
  product: storefrontDrafts.product,
  quantity: storefrontDrafts.quantity,
  totalCents: storefrontDrafts.totalCents,
  currency: storefrontDrafts.currency,
};

const orderFields = {
  id: storefrontOrders.id,
  product: storefrontOrders.product,
  quantity: storefrontOrders.quantity,
  totalCents: storefrontOrders.totalCents,
  currency: storefrontOrders.currency,
  stockRemaining: storefrontOrders.stockRemaining,
};

export async function loadStorefrontProduct(sku: string) {
  const [product] = await db.select().from(storefrontProducts).where(eq(storefrontProducts.sku, sku)).limit(1);
  return product ?? null;
}

export async function loadStorefrontOrder(userId: string, orderId: string): Promise<StorefrontOrder | null> {
  if (!orderIdSchema.safeParse(orderId).success) return null;
  const [order] = await db
    .select(orderFields)
    .from(storefrontOrders)
    .where(and(eq(storefrontOrders.id, orderId), eq(storefrontOrders.userId, userId)))
    .limit(1);
  return order ?? null;
}

export async function createStorefrontDraft(userId: string, sku: string, quantity: number): Promise<DraftPreview> {
  const product = await loadStorefrontProduct(sku);
  if (!product) throw new StorefrontError(404, 'product_not_found', 'That demo product was not found.');
  if (product.stock < quantity) {
    throw new StorefrontError(409, 'stock_unavailable', 'There is not enough stock to draft that quantity.');
  }
  const [draft] = await db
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

const retryableSqlStates = new Set(['40001', '23505']);

function isRetryableOrderConflict(error: unknown) {
  // Drizzle can wrap the PostgreSQL error in a query error. Inspect only the code.
  for (let depth = 0; depth < 4 && typeof error === 'object' && error !== null; depth++) {
    if ('code' in error && typeof error.code === 'string' && retryableSqlStates.has(error.code)) return true;
    error = 'cause' in error ? error.cause : undefined;
  }
  return false;
}

export async function confirmStorefrontOrder(
  userId: string,
  draftId: string,
): Promise<{ order: StorefrontOrder; created: boolean }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const [draft] = await tx
          .select()
          .from(storefrontDrafts)
          .where(and(eq(storefrontDrafts.id, draftId), eq(storefrontDrafts.userId, userId)))
          .limit(1);
        if (!draft) throw new StorefrontError(404, 'draft_not_found', 'This order draft was not found.');

        const [existing] = await tx
          .select(orderFields)
          .from(storefrontOrders)
          .where(and(eq(storefrontOrders.id, draft.id), eq(storefrontOrders.userId, userId)))
          .limit(1);
        if (existing) return { order: existing, created: false };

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
      });
    } catch (error) {
      if (!isRetryableOrderConflict(error)) throw error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw new StorefrontError(409, 'transaction_conflict', 'The order could not be confirmed yet. Try again.');
}
