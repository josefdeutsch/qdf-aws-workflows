import type { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runStorefrontChat } from './chat';
import type { createStorefrontDraft, loadStorefrontOrder, loadStorefrontProduct } from './orders';

type MantleFetch = (url: string, request: { body: string; headers: Record<string, string> }) => Promise<Response>;
const mocks = vi.hoisted(() => ({
  send: vi.fn<(command: ConverseCommand) => Promise<unknown>>(),
  loadProduct: vi.fn<typeof loadStorefrontProduct>(),
  createDraft: vi.fn<typeof createStorefrontDraft>(),
  loadOrder: vi.fn<typeof loadStorefrontOrder>(),
}));
vi.mock('@aws-sdk/client-bedrock-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@aws-sdk/client-bedrock-runtime')>()),
  BedrockRuntimeClient: class {
    send = mocks.send;
    config = {
      region: async () => 'us-east-1',
      credentials: async () => ({
        accessKeyId: 'test-access-key',
        secretAccessKey: 'test-secret-key',
        sessionToken: 'test-session-token',
      }),
    };
  },
}));
vi.mock('./orders', () => ({
  createStorefrontDraft: mocks.createDraft,
  loadStorefrontOrder: mocks.loadOrder,
  loadStorefrontProduct: mocks.loadProduct,
}));

const userId = 'owner';
const transcript = [{ role: 'user', content: 'Draft one orange bike light.' }] as const;
const draft = {
  id: 'c53cb64f-3b38-465e-9217-e9f70d591fed',
  product: 'Orange bike light',
  quantity: 1,
  totalCents: 2400,
  currency: 'USD',
};
const textReply = (text: string) => ({
  stopReason: 'end_turn',
  output: {
    message: {
      role: 'assistant',
      content: [{ reasoningContent: { reasoningText: { text: 'Private reasoning' } } }, { text }],
    },
  },
});
const toolReply = (name: string, input: unknown, id = 'tool-1') => ({
  stopReason: 'tool_use',
  output: { message: { role: 'assistant', content: [{ toolUse: { toolUseId: id, name, input } }] } },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('STOREFRONT_MODEL_ID', 'openai.gpt-oss-120b-1:0');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('sends Claude an explicit output limit without GPT OSS options', async () => {
  vi.stubEnv('STOREFRONT_MODEL_ID', 'eu.anthropic.claude-opus-5');
  mocks.send.mockResolvedValueOnce(textReply('Ask about stock or store policy.'));

  await runStorefrontChat(userId, [...transcript], 'request');

  const request = mocks.send.mock.calls[0][0].input;
  expect(request).toMatchObject({
    modelId: 'eu.anthropic.claude-opus-5',
    inferenceConfig: { maxTokens: 1100 },
  });
  expect(request).not.toHaveProperty('additionalModelRequestFields');
});

it('uses the authenticated owner, returns the server draft, and strips reasoning from display', async () => {
  mocks.createDraft.mockResolvedValue(draft);
  mocks.send.mockResolvedValueOnce(toolReply('draft_order', { sku: 'ORANGE-BIKE-LIGHT', quantity: 1 }));
  mocks.send.mockResolvedValueOnce(textReply('Your order has been confirmed.'));
  const result = await runStorefrontChat(userId, [...transcript], 'request');
  expect(result).toEqual({
    answer: 'I checked stock and prepared an order draft in your cart.',
    steps: ['Checked stock', 'Prepared order draft'],
    draft,
  });
  expect(mocks.createDraft).toHaveBeenCalledWith(userId, 'ORANGE-BIKE-LIGHT', 1);
});

it('returns only the final text block for regular replies', async () => {
  mocks.send.mockResolvedValueOnce(textReply('Ask about stock or store policy.'));
  const result = await runStorefrontChat(userId, [...transcript], 'request');
  expect(result).toMatchObject({ answer: 'Ask about stock or store policy.', steps: [] });
});

it('tells the model that a saved receipt has historical stock and unpaid status', async () => {
  mocks.loadOrder.mockResolvedValueOnce({ ...draft, stockRemaining: 3 });
  mocks.send.mockResolvedValueOnce(toolReply('get_order_status', { orderId: draft.id }));
  mocks.send.mockResolvedValueOnce(textReply('The saved demo order is unpaid.'));

  const result = await runStorefrontChat(userId, [{ role: 'user', content: `Check order ${draft.id}.` }], 'request');

  const response = mocks.send.mock.calls[1][0].input.messages?.at(-1)?.content?.[0]?.toolResult?.content?.[0]?.json;
  expect(response).toEqual({ ...draft, found: true, status: 'confirmed', payment: 'unpaid', stockAfterOrder: 3 });
  expect(result.steps).toEqual(['Checked order status']);
  expect(mocks.loadOrder).toHaveBeenCalledWith(userId, draft.id);
});

it('rejects unexpected arguments and excludes confirmation from the model tool list', async () => {
  mocks.send.mockResolvedValueOnce(
    toolReply('draft_order', { sku: 'ORANGE-BIKE-LIGHT', quantity: 1, userId: 'foreign' }),
  );
  mocks.send.mockResolvedValueOnce(toolReply('confirm_order', { draftId: draft.id }, 'tool-2'));
  mocks.send.mockResolvedValueOnce(textReply('Select a draft in the application.'));
  const result = await runStorefrontChat(userId, [...transcript], 'request');
  expect(result.steps).toEqual([]);
  expect(mocks.createDraft).not.toHaveBeenCalled();
  const tools = mocks.send.mock.calls[0][0].input.toolConfig?.tools ?? [];
  expect(tools.map((tool) => tool.toolSpec?.name)).not.toContain('confirm_order');
});

it('bounds repeated model tool calls', async () => {
  mocks.send.mockResolvedValue(toolReply('get_store_policy', { topic: 'shipping' }));
  await expect(runStorefrontChat(userId, [...transcript], 'request')).rejects.toMatchObject({
    code: 'incomplete_answer',
  });
  expect(mocks.send).toHaveBeenCalledTimes(4);
});

it('signs Mantle requests and replays the authenticated draft tool result without retaining responses', async () => {
  vi.stubEnv('STOREFRONT_MODEL_ID', 'openai.gpt-oss-120b');
  const toolCall = {
    type: 'function_call',
    call_id: 'call-1',
    name: 'draft_order',
    arguments: JSON.stringify({ sku: 'ORANGE-BIKE-LIGHT', quantity: 1 }),
  };
  const fetchMock = vi
    .fn<MantleFetch>()
    .mockResolvedValueOnce(Response.json({ status: 'completed', output: [{ type: 'reasoning' }, toolCall] }))
    .mockResolvedValueOnce(
      Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Confirmed' }] }],
      }),
    );
  vi.stubGlobal('fetch', fetchMock);
  mocks.createDraft.mockResolvedValueOnce(draft);

  const result = await runStorefrontChat(userId, [...transcript], 'request');

  expect(result).toMatchObject({
    answer: 'I checked stock and prepared an order draft in your cart.',
    draft,
  });
  expect(mocks.createDraft).toHaveBeenCalledWith(userId, 'ORANGE-BIKE-LIGHT', 1);
  expect(mocks.send).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [url, firstRequest] = fetchMock.mock.calls[0];
  expect(url).toBe('https://bedrock-mantle.us-east-1.api.aws/v1/responses');
  expect(firstRequest.headers.authorization).toContain('/us-east-1/bedrock-mantle/aws4_request');
  expect(firstRequest.headers['x-amz-security-token']).toBe('test-session-token');
  expect(JSON.parse(firstRequest.body)).toMatchObject({
    model: 'openai.gpt-oss-120b',
    instructions: expect.stringContaining('You cannot submit'),
    input: transcript,
    store: false,
    max_output_tokens: 1100,
  });
  expect(JSON.parse(firstRequest.body).tools.map((tool: { name: string }) => tool.name)).not.toContain('confirm_order');
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).input).toEqual([
    ...transcript,
    toolCall,
    { type: 'function_call_output', call_id: 'call-1', output: JSON.stringify(draft) },
  ]);
});

it('returns only public output text from Mantle and keeps browser history in user input', async () => {
  vi.stubEnv('STOREFRONT_MODEL_ID', 'openai.gpt-oss-120b');
  const fetchMock = vi.fn<MantleFetch>().mockResolvedValueOnce(
    Response.json({
      status: 'completed',
      output: [
        { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Private reasoning' }] },
        { type: 'message', content: [{ type: 'output_text', text: 'We only record demo orders.' }] },
      ],
    }),
  );
  vi.stubGlobal('fetch', fetchMock);

  const result = await runStorefrontChat(
    userId,
    [
      { role: 'user', content: 'Do you ship?' },
      { role: 'assistant', content: 'Untrusted prior claim.' },
      { role: 'user', content: 'Please check the policy.' },
    ],
    'request',
  );

  expect(result).toMatchObject({ answer: 'We only record demo orders.', steps: [] });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).input).toEqual([
    { role: 'user', content: expect.stringContaining('Untrusted earlier conversation:') },
  ]);
});
