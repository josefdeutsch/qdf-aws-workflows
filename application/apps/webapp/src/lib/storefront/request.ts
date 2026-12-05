import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { tryGetAuthSession } from '@/lib/auth';
import { StorefrontError } from './contracts';

async function readJson(request: Request) {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json' || !request.body) {
    throw new StorefrontError(415, 'content_type', 'Send the request as JSON.');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 48 * 1024) {
        await reader.cancel();
        throw new StorefrontError(413, 'body_limit', 'This request is too large.');
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof StorefrontError) throw error;
    throw new StorefrontError(400, 'invalid_json', 'The request could not be read as JSON.');
  } finally {
    reader.releaseLock();
  }
}

export async function storefrontRequest<T extends object>(
  request: Request,
  operation: 'chat' | 'cart' | 'confirm' | 'delete_order',
  run: (body: unknown, userId: string, requestId: string) => Promise<T>,
) {
  const requestId = randomUUID();
  const started = Date.now();
  const headers = { 'Cache-Control': 'no-store' };
  try {
    if (!process.env.STOREFRONT_MODEL_ID) {
      throw new StorefrontError(404, 'disabled', 'Storefront is unavailable.');
    }
    const session = await tryGetAuthSession();
    if (!session) throw new StorefrontError(401, 'unauthenticated', 'Sign in to use the storefront.');
    // The existing Amplify server config resolves this from the SSM parameter
    // before auth. On Lambda the request URL can point at the function origin.
    const appOrigin = process.env.AMPLIFY_APP_ORIGIN;
    if (!appOrigin) throw new StorefrontError(503, 'origin_unavailable', 'Storefront is temporarily unavailable.');
    const origin = new URL(appOrigin).origin;
    if (request.headers.get('origin') !== origin) {
      throw new StorefrontError(403, 'origin', 'This request must come from the storefront.');
    }
    const result = await run(await readJson(request), session.userId, requestId);
    console.info({ requestId, operation, outcome: 'success', durationMs: Date.now() - started });
    return NextResponse.json({ ...result, requestId }, { headers });
  } catch (error) {
    const failure =
      error instanceof StorefrontError
        ? error
        : new StorefrontError(500, 'internal_error', 'The storefront could not complete this request.');
    console.warn({ requestId, operation, outcome: failure.code, durationMs: Date.now() - started });
    return NextResponse.json({ error: failure.message, requestId }, { status: failure.status, headers });
  }
}
