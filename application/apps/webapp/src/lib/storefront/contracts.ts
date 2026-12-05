import { z } from 'zod';

export const orderIdSchema = z.uuid();
export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,48}$/);
export const quantitySchema = z.number().int().min(1).max(99);
export const storefrontCatalogSku = 'ORANGE-BIKE-LIGHT';

export const chatSchema = z
  .strictObject({
    messages: z
      .array(
        z.strictObject({
          role: z.enum(['user', 'assistant']),
          content: z.string().trim().min(1).max(1200),
        }),
      )
      .min(1)
      .max(10),
  })
  .refine(
    ({ messages }) =>
      messages.length % 2 === 1 &&
      messages.every(({ role }, index) => role === (index % 2 === 0 ? 'user' : 'assistant')),
    'Messages must alternate and end with a user message.',
  );

export const confirmSchema = z.strictObject({ draftId: orderIdSchema });
export const deleteOrderSchema = z.strictObject({ orderId: orderIdSchema });
export const cartSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), quantity: quantitySchema }),
  z.strictObject({ action: z.literal('edit'), draftId: orderIdSchema, quantity: quantitySchema }),
  z.strictObject({ action: z.literal('remove'), draftId: orderIdSchema }),
]);

export type ChatMessage = z.infer<typeof chatSchema>['messages'][number];
export type CartAction = z.infer<typeof cartSchema>;

export type StorefrontOrderSummary = {
  id: string;
  product: string;
  quantity: number;
  totalCents: number;
  currency: string;
};

export type DraftPreview = StorefrontOrderSummary & { sku?: string };
export type StorefrontOrder = StorefrontOrderSummary & { stockRemaining: number };
export type StorefrontOrderDeletion = { orderId: string; stockAvailable: number };

export class StorefrontError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
