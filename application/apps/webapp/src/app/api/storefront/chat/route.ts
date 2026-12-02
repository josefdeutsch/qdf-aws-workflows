import { runStorefrontChat } from '@/lib/storefront/chat';
import { chatSchema, StorefrontError } from '@/lib/storefront/contracts';
import { storefrontRequest } from '@/lib/storefront/request';

export const POST = (request: Request) =>
  storefrontRequest(request, 'chat', async (body, userId, requestId) => {
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) throw new StorefrontError(400, 'invalid_chat', 'Send a valid conversation with your latest message.');
    return runStorefrontChat(userId, parsed.data.messages, requestId);
  });
