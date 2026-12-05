import { deleteOrderSchema, StorefrontError } from '@/lib/storefront/contracts';
import { deleteStorefrontOrder } from '@/lib/storefront/orders';
import { storefrontRequest } from '@/lib/storefront/request';

export const POST = (request: Request) =>
  storefrontRequest(request, 'delete_order', async (body, userId) => {
    const parsed = deleteOrderSchema.safeParse(body);
    if (!parsed.success) throw new StorefrontError(400, 'invalid_order', 'Select a valid saved order.');
    return deleteStorefrontOrder(userId, parsed.data.orderId);
  });
