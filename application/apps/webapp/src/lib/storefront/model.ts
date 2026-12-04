import { Sha256 } from '@aws-crypto/sha256-js';
import {
  BedrockRuntimeClient,
  ConverseCommand,
  type Message,
  type ToolResultContentBlock,
  type ToolSpecification,
} from '@aws-sdk/client-bedrock-runtime';
import { HttpRequest } from '@smithy/protocol-http';
import { SignatureV4 } from '@smithy/signature-v4';
import { z } from 'zod';

const client = new BedrockRuntimeClient({
  region: process.env.STOREFRONT_BEDROCK_REGION,
  maxAttempts: 2,
});
const mantleSigner = new SignatureV4({
  credentials: client.config.credentials,
  region: client.config.region,
  service: 'bedrock-mantle',
  sha256: Sha256,
});

const maxOutputTokens = 1100;
const mantleModelId = 'openai.gpt-oss-120b';

export type ToolOutput = NonNullable<ToolResultContentBlock['json']>;
type ToolResult = { callId: string; output: ToolOutput };
type ModelCall = { callId?: string; name?: string; input: unknown };
type ModelTurn =
  | { answer: string }
  | { calls: ModelCall[]; appendResults: (results: ToolResult[]) => void }
  | undefined;

export class MantleInvocationError extends Error {
  constructor(
    readonly status: number,
    readonly serviceRequestId: string | null,
  ) {
    super('Bedrock Mantle invocation failed.');
  }
}

function converse(modelId: string | undefined, userContent: string, instructions: string, tools: ToolSpecification[]) {
  const messages: Message[] = [{ role: 'user', content: [{ text: userContent }] }];
  const toolConfig = { tools: tools.map((toolSpec) => ({ toolSpec })) };

  return async (abortSignal: AbortSignal): Promise<ModelTurn> => {
    const response = await client.send(
      new ConverseCommand({
        modelId,
        messages,
        system: [{ text: instructions }],
        toolConfig,
        inferenceConfig: { maxTokens: maxOutputTokens },
        ...(modelId?.startsWith('openai.gpt-oss-') && {
          additionalModelRequestFields: { reasoning_effort: 'low' },
        }),
      }),
      { abortSignal },
    );

    const reply = response.output?.message;
    if (!reply?.content) return;
    if (response.stopReason === 'end_turn') {
      return {
        answer: reply.content
          .map((block) => ('text' in block ? block.text : ''))
          .join('')
          .trim(),
      };
    }
    if (response.stopReason !== 'tool_use') return;

    return {
      calls: reply.content.flatMap((block) => {
        const tool = block.toolUse;
        return tool ? [{ callId: tool.toolUseId, name: tool.name, input: tool.input }] : [];
      }),
      appendResults: (results) => {
        messages.push(reply, {
          role: 'user',
          content: results.map(({ callId, output }) => ({
            toolResult: { toolUseId: callId, content: [{ json: output }] },
          })),
        });
      },
    };
  };
}

const mantleResponse = z.object({ status: z.string(), output: z.array(z.looseObject({ type: z.string() })) });
const mantleCall = z.object({
  type: z.literal('function_call'),
  call_id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.string(),
});
const mantleMessage = z.object({
  type: z.literal('message'),
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
});

function parseArguments(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function mantle(userContent: string, instructions: string, tools: ToolSpecification[]) {
  const input: (
    | { role: 'user'; content: string }
    | z.infer<typeof mantleCall>
    | {
        type: 'function_call_output';
        call_id: string;
        output: string;
      }
  )[] = [{ role: 'user', content: userContent }];
  const functionTools = tools.map(({ name, description, inputSchema }) => ({
    type: 'function',
    name,
    description,
    parameters: inputSchema?.json,
    strict: true,
  }));

  return async (abortSignal: AbortSignal): Promise<ModelTurn> => {
    const region = await client.config.region();
    const hostname = `bedrock-mantle.${region}.api.aws`;
    const path = '/v1/responses';
    const body = JSON.stringify({
      model: mantleModelId,
      instructions,
      input,
      tools: functionTools,
      max_output_tokens: maxOutputTokens,
      reasoning: { effort: 'low' },
      store: false,
    });
    const signed = await mantleSigner.sign(
      new HttpRequest({
        protocol: 'https:',
        hostname,
        path,
        method: 'POST',
        headers: { host: hostname, 'content-type': 'application/json' },
        body,
      }),
    );
    const response = await fetch(`https://${hostname}${path}`, {
      method: 'POST',
      headers: signed.headers,
      body,
      signal: abortSignal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new MantleInvocationError(
        response.status,
        response.headers.get('x-request-id') ?? response.headers.get('x-amzn-requestid'),
      );
    }

    const reply = mantleResponse.parse(await response.json());
    if (reply.status !== 'completed') return;

    const calls = reply.output.filter((item) => item.type === 'function_call').map((item) => mantleCall.parse(item));
    if (calls.length) {
      return {
        calls: calls.map((call) => ({ callId: call.call_id, name: call.name, input: parseArguments(call.arguments) })),
        appendResults: (results) => {
          // With store:false, replay the model calls and local results in the next request.
          input.push(
            ...calls,
            ...results.map(({ callId, output }) => ({
              type: 'function_call_output' as const,
              call_id: callId,
              output: JSON.stringify(output),
            })),
          );
        },
      };
    }

    const answer = reply.output
      .flatMap((item) => {
        const message = mantleMessage.safeParse(item);
        return message.success
          ? message.data.content.filter((part) => part.type === 'output_text').map((part) => part.text ?? '')
          : [];
      })
      .join('')
      .trim();
    return { answer };
  };
}

export function createModelConversation(userContent: string, instructions: string, tools: ToolSpecification[]) {
  const modelId = process.env.STOREFRONT_MODEL_ID;
  return modelId === mantleModelId
    ? mantle(userContent, instructions, tools)
    : converse(modelId, userContent, instructions, tools);
}
