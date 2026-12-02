import { sendEvent } from '@repo/event-utils/send-event';
import { confirmSchema, StorefrontError } from '@/lib/storefront/contracts';
import { confirmStorefrontOrder } from '@/lib/storefront/orders';
import { storefrontRequest } from '@/lib/storefront/request';

export const POST = (request: Request) =>
  storefrontRequest(request, 'confirm', async (body, userId, requestId) => {
    const parsed = confirmSchema.safeParse(body);
    if (!parsed.success) throw new StorefrontError(400, 'invalid_draft', 'Select a valid order draft.');
    const { order, created } = await confirmStorefrontOrder(userId, parsed.data.draftId);
    if (created) {
      try {
        await sendEvent(
          `user/${userId}/storefront`,
          { type: 'order.confirmed', orderId: order.id },
          { signal: AbortSignal.timeout(2500), logResponse: false },
        );
      } catch {
        console.warn({ requestId, operation: 'confirm', outcome: 'notification_failed' });
      }
    }
    return { order };
  });
