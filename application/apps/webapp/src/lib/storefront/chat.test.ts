import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runStorefrontChat } from './chat';

const mocks = vi.hoisted(() => ({ send: vi.fn(), loadProduct: vi.fn(), createDraft: vi.fn(), loadOrder: vi.fn() }));
vi.mock('@aws-sdk/client-bedrock-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@aws-sdk/client-bedrock-runtime')>()),
  BedrockRuntimeClient: class {
    send = mocks.send;
  },
}));
vi.mock('./orders', () => ({
  createStorefrontDraft: mocks.createDraft,
  loadStorefrontOrder: mocks.loadOrder,
  loadStorefrontProduct: mocks.loadProduct,
}));

const userId = 'owner';
const transcript = [{ role: 'user', content: 'Draft one orange bike light.' }] as const;
const draft = { id: 'c53cb64f-3b38-465e-9217-e9f70d591fed', product: 'Orange bike light', quantity: 1, totalCents: 2400, currency: 'USD' };
const textReply = (text: string) => ({
  stopReason: 'end_turn',
  output: { message: { role: 'assistant', content: [{ reasoningContent: { reasoningText: { text: 'Private reasoning' } } }, { text }] } },
});
const toolReply = (name: string, input: unknown, id = 'tool-1') => ({
  stopReason: 'tool_use',
  output: { message: { role: 'assistant', content: [{ toolUse: { toolUseId: id, name, input } }] } },
});

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.unstubAllEnvs());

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
    answer: 'Your draft is ready to review. Select Confirm Order to place the demo order.',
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

it('rejects unexpected arguments and excludes confirmation from the model tool list', async () => {
  mocks.send.mockResolvedValueOnce(toolReply('draft_order', { sku: 'ORANGE-BIKE-LIGHT', quantity: 1, userId: 'foreign' }));
  mocks.send.mockResolvedValueOnce(toolReply('confirm_order', { draftId: draft.id }, 'tool-2'));
  mocks.send.mockResolvedValueOnce(textReply('Select a draft in the application.'));
  const result = await runStorefrontChat(userId, [...transcript], 'request');
  expect(result.steps).toEqual([]);
  expect(mocks.createDraft).not.toHaveBeenCalled();
  const tools = mocks.send.mock.calls[0][0].input.toolConfig.tools;
  expect(tools.map((tool: { toolSpec: { name: string } }) => tool.toolSpec.name)).not.toContain('confirm_order');
});

it('bounds repeated model tool calls', async () => {
  mocks.send.mockResolvedValue(toolReply('get_store_policy', { topic: 'shipping' }));
  await expect(runStorefrontChat(userId, [...transcript], 'request')).rejects.toMatchObject({ code: 'incomplete_answer' });
  expect(mocks.send).toHaveBeenCalledTimes(4);
});
