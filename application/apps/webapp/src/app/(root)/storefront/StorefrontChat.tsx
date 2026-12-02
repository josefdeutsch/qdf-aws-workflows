'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { ChatMessage, DraftPreview, StorefrontOrder } from '@/lib/storefront/contracts';
import styles from './storefront.module.css';

type ChatResponse = { answer: string; steps: string[]; draft?: DraftPreview };
type ConfirmResponse = { order: StorefrontOrder };
type Turn = {
  id: string;
  message: string;
  response?: ChatResponse;
  order?: StorefrontOrder;
  error?: string;
};

const example = 'Order two orange bike lights';
const maxMessageLength = 1000;

async function postStorefront<T>(action: 'chat' | 'confirm', input: object): Promise<T> {
  const response = await fetch(`/api/storefront/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json().catch(() => null);
  if (response.status === 401) throw new Error('Your session expired. Sign in again to continue.');
  if (body === null || typeof body !== 'object') throw new Error('The store could not respond. Please try again.');
  if (!response.ok) {
    const message = 'error' in body && typeof body.error === 'string' ? body.error : 'The store could not respond.';
    const reference = 'requestId' in body && typeof body.requestId === 'string' ? ` Request ${body.requestId}.` : '';
    throw new Error(message + reference);
  }
  return body as T;
}

function price(cents: number, currency: string) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

function Receipt({ order }: { order: StorefrontOrder }) {
  return (
    <section className={styles.receipt} aria-label="Order receipt">
      <h2>Order saved</h2>
      <p>
        {order.quantity} × {order.product} · {price(order.totalCents, order.currency)}
      </p>
      <dl>
        <dt>Order ID</dt>
        <dd className={styles.orderId}>{order.id}</dd>
        <dt>Stock remaining</dt>
        <dd>{order.stockRemaining}</dd>
      </dl>
    </section>
  );
}

function Progress({ turn, confirming }: { turn: Turn; confirming: boolean }) {
  if (!turn.response) return null;

  const steps: { label: string; state: 'done' | 'current' | 'pending' }[] = [
    { label: 'Request read', state: 'done' },
    ...turn.response.steps.map((label) => ({ label, state: 'done' as const })),
  ];
  if (turn.response?.draft) {
    steps.push({ label: 'Your confirmation', state: confirming || turn.order ? 'done' : 'current' });
    steps.push({
      label: turn.order ? 'Order saved' : 'Save order',
      state: turn.order ? 'done' : confirming ? 'current' : 'pending',
    });
  }
  return (
    <ol className={styles.progress} aria-label="Request progress">
      {steps.map(({ label, state }) => (
        <li key={label} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
          <span className={styles.marker} aria-hidden="true">
            {state === 'done' ? '✓' : ''}
          </span>
          {label}
          <span className="sr-only">, {state === 'done' ? 'complete' : state}</span>
        </li>
      ))}
    </ol>
  );
}

export default function StorefrontChat({
  initialOrder,
  unavailableOrder,
}: {
  initialOrder: StorefrontOrder | null;
  unavailableOrder: boolean;
}) {
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<{ turnId: string; action: 'chat' | 'confirm' } | null>(null);
  const [restoredOrder, setRestoredOrder] = useState(initialOrder);
  const busy = useRef(false);

  function updateTurn(id: string, changes: Partial<Turn>) {
    setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, ...changes } : turn)));
  }

  async function send(message: string) {
    const content = message.trim();
    if (!content || busy.current) return;
    busy.current = true;
    const id = crypto.randomUUID();
    setPending({ turnId: id, action: 'chat' });
    setInput('');
    setTurns((current) => [...current, { id, message: content }]);

    const history = turns
      .flatMap((turn): ChatMessage[] =>
        turn.response
          ? [
              { role: 'user', content: turn.message },
              { role: 'assistant', content: turn.response.answer.slice(0, maxMessageLength) },
            ]
          : [],
      )
      .slice(-8);
    try {
      const response = await postStorefront<ChatResponse>('chat', {
        messages: [...history, { role: 'user', content }],
      });
      updateTurn(id, { response });
    } catch (error) {
      updateTurn(id, { error: error instanceof Error ? error.message : 'The store could not respond.' });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  async function confirm(turn: Turn) {
    if (busy.current || !turn.response?.draft || turn.order) return;
    busy.current = true;
    setPending({ turnId: turn.id, action: 'confirm' });
    updateTurn(turn.id, { error: undefined });
    try {
      const { order } = await postStorefront<ConfirmResponse>('confirm', { draftId: turn.response.draft.id });
      updateTurn(turn.id, { order });
      setRestoredOrder(null);
      const url = new URL(window.location.href);
      url.searchParams.set('order', order.id);
      window.history.replaceState(null, '', url);
    } catch (error) {
      updateTurn(turn.id, {
        error: error instanceof Error ? error.message : 'The order status is unknown. Please retry confirmation.',
      });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(input);
  }

  return (
    <div className={styles.chat}>
      {unavailableOrder && !turns.some((turn) => turn.order) && (
        <p className={styles.error}>Order could not be found.</p>
      )}
      {restoredOrder && <Receipt order={restoredOrder} />}
      <div role="log" aria-label="Store conversation">
        {turns.map((turn) => {
          const draft = turn.response?.draft;
          const confirming = pending?.turnId === turn.id && pending.action === 'confirm';
          return (
            <article key={turn.id} className={styles.turn}>
              <p className={styles.message}>{turn.message}</p>
              <Progress turn={turn} confirming={confirming} />
              {pending?.turnId === turn.id && pending.action === 'chat' && (
                <p className={styles.pending} role="status">
                  Working on your request…
                </p>
              )}
              {turn.response && <p className={styles.answer}>{turn.response.answer}</p>}
              {draft && !turn.order && (
                <section className={styles.draft} aria-label="Order draft">
                  <div>
                    <h2>{confirming ? 'Saving your order…' : 'Review your order'}</h2>
                    <p>
                      {draft.quantity} × {draft.product} · {price(draft.totalCents, draft.currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={styles.primary}
                    onClick={() => void confirm(turn)}
                    disabled={pending !== null}
                  >
                    Confirm Order
                  </button>
                </section>
              )}
              {turn.order && <Receipt order={turn.order} />}
              {turn.error && (
                <p className={styles.error} role="alert">
                  {turn.error}
                </p>
              )}
            </article>
          );
        })}
      </div>
      <form className={styles.composer} onSubmit={submit}>
        {!turns.length && (
          <button
            type="button"
            className={styles.example}
            onClick={() => void send(example)}
            disabled={pending !== null}
          >
            {example}
          </button>
        )}
        <label htmlFor="storefront-message" className="sr-only">
          Message the storefront
        </label>
        <div className={styles.inputRow}>
          <textarea
            id="storefront-message"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Ask about stock, store policy, or an order"
            maxLength={maxMessageLength}
            rows={2}
          />
          <button type="submit" className={styles.primary} disabled={pending !== null || !input.trim()}>
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
