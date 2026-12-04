import { cartSchema, storefrontCatalogSku, StorefrontError } from '@/lib/storefront/contracts';
import { createStorefrontDraft, mutateStorefrontDraft } from '@/lib/storefront/orders';
import { storefrontRequest } from '@/lib/storefront/request';

export const POST = (request: Request) =>
  storefrontRequest(request, 'cart', async (body, userId) => {
    const parsed = cartSchema.safeParse(body);
    if (!parsed.success) throw new StorefrontError(400, 'invalid_cart', 'Select a valid cart action and quantity.');
    const action = parsed.data;
    const draft =
      action.action === 'add'
        ? await createStorefrontDraft(userId, storefrontCatalogSku, action.quantity)
        : await mutateStorefrontDraft(userId, action);
    return { draft };
  });
