'use client';

import { ArrowUp, Check, MessageCircle } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import type {
  CartAction,
  ChatMessage,
  DraftPreview,
  StorefrontOrder,
  StorefrontOrderDeletion,
  StorefrontOrderSummary,
} from '@/lib/storefront/contracts';
import StorefrontCart from './StorefrontCart';
import styles from './storefront.module.css';

type ChatResponse = { answer: string; steps: string[]; draft?: DraftPreview };
type Turn = { id: string; message: string; response?: ChatResponse; error?: string };
type CartOperation =
  | Exclude<CartAction, { action: 'add' }>
  | { action: 'confirm'; draftId: string }
  | { action: 'delete-order'; orderId: string };
type Pending = { action: 'chat'; turnId: string } | { action: CartOperation['action'] };

const example = 'Order two orange bike lights';
const maxMessageLength = 1000;
const stages = ['Ask in chat', 'Review cart', 'Confirm order', 'Checkout draft'];

async function postStorefront<T>(action: 'chat' | 'cart' | 'confirm' | 'orders/delete', input: object): Promise<T> {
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

function saveLocation(draftId: string | null, orderId: string | null, checkoutOpen = false) {
  const url = new URL(window.location.href);
  if (draftId) url.searchParams.set('draft', draftId);
  else url.searchParams.delete('draft');
  if (orderId) url.searchParams.set('order', orderId);
  else url.searchParams.delete('order');
  if (orderId && checkoutOpen) url.searchParams.set('checkout', '1');
  else url.searchParams.delete('checkout');
  window.history.replaceState(null, '', url);
}

function OrderProgress({ current }: { current: number }) {
  return (
    <ol className={styles.orderProgress} aria-label="Order progress">
      {stages.map((label, index) => (
        <li key={label} aria-current={index === current ? 'step' : undefined}>
          <span className={styles.stepMarker} data-completed={index < current} aria-hidden="true">
            {index < current ? <Check size={15} strokeWidth={2.5} /> : index + 1}
          </span>
          <span>
            {label}
            {index < current && <span className="sr-only"> completed</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function StorefrontChat({
  initialDraft,
  initialOrder,
  initialCheckout = false,
  recentOrders,
  unavailableOrder,
}: {
  initialDraft: DraftPreview | null;
  initialOrder: StorefrontOrder | null;
  initialCheckout?: boolean;
  recentOrders: StorefrontOrderSummary[];
  unavailableOrder: boolean;
}) {
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [draft, setDraft] = useState(initialDraft);
  const [receipt, setReceipt] = useState(initialOrder);
  const [checkoutOpen, setCheckoutOpen] = useState(initialCheckout);
  const [orderUnavailable, setOrderUnavailable] = useState(unavailableOrder);
  const [savedOrders, setSavedOrders] = useState(recentOrders);
  const [cartError, setCartError] = useState('');
  const [cartNotice, setCartNotice] = useState('');
  const [cartOpen, setCartOpen] = useState(Boolean(initialDraft || initialOrder || unavailableOrder));
  const busy = useRef(false);
  const confirming = pending?.action === 'confirm';
  let currentStage = 0;
  if (confirming) currentStage = 2;
  else if (checkoutOpen || (!draft && receipt)) currentStage = 3;
  else if (draft) currentStage = 1;

  function updateTurn(id: string, changes: Partial<Turn>) {
    setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, ...changes } : turn)));
  }

  async function send(message: string) {
    const content = message.trim();
    if (!content || busy.current) return;
    busy.current = true;
    const id = crypto.randomUUID();
    setPending({ action: 'chat', turnId: id });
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
      if (response.draft) {
        setDraft(response.draft);
        setCartOpen(true);
        setCheckoutOpen(false);
        setOrderUnavailable(false);
        setCartError('');
        setCartNotice('');
        saveLocation(response.draft.id, receipt?.id ?? null);
      }
      updateTurn(id, { response });
    } catch (error) {
      updateTurn(id, { error: error instanceof Error ? error.message : 'The store could not respond.' });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  async function changeCart(action: CartOperation) {
    if (busy.current) return false;
    busy.current = true;
    setPending({ action: action.action });
    setCartError('');
    setCartNotice('');
    try {
      if (action.action === 'confirm') {
        const { order } = await postStorefront<{ order: StorefrontOrder }>('confirm', { draftId: action.draftId });
        setDraft(null);
        setReceipt(order);
        setCheckoutOpen(false);
        setOrderUnavailable(false);
        setSavedOrders((current) => [order, ...current.filter(({ id }) => id !== order.id)]);
        saveLocation(null, order.id);
      } else if (action.action === 'delete-order') {
        const { orderId, stockAvailable } = await postStorefront<StorefrontOrderDeletion>('orders/delete', {
          orderId: action.orderId,
        });
        setSavedOrders((current) => current.filter(({ id }) => id !== orderId));
        setReceipt(null);
        setCheckoutOpen(false);
        setOrderUnavailable(false);
        setCartNotice(`Order deleted. ${stockAvailable} in stock.`);
        saveLocation(draft?.id ?? null, null);
      } else {
        const { draft: nextDraft } = await postStorefront<{ draft: DraftPreview | null }>('cart', action);
        setDraft(nextDraft);
        saveLocation(nextDraft?.id ?? null, receipt?.id ?? null, checkoutOpen);
      }
      return true;
    } catch (error) {
      setCartError(error instanceof Error ? error.message : 'The cart could not be updated. Please try again.');
      return false;
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  function showCheckout(open: boolean) {
    if (!receipt || busy.current) return;
    setCheckoutOpen(open);
    setCartError('');
    saveLocation(draft?.id ?? null, receipt.id, open);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(input);
  }

  return (
    <>
      <OrderProgress current={currentStage} />
      <div className={styles.workspace}>
        <section className={styles.chat} aria-labelledby="storefront-chat-title">
          <div className={styles.panelHeading}>
            <MessageCircle size={20} aria-hidden="true" />
            <h2 id="storefront-chat-title">Storefront chat</h2>
          </div>
          <div className={styles.conversation} role="log" aria-label="Store conversation">
            {turns.length === 0 && (
              <div className={styles.welcome}>
                <p>Ask about stock, price, shipping, or returns.</p>
                <button
                  type="button"
                  className={styles.example}
                  onClick={() => void send(example)}
                  disabled={pending !== null}
                >
                  {example}
                </button>
              </div>
            )}
            {turns.map((turn) => (
              <article key={turn.id} className={styles.turn}>
                <p className={styles.message}>{turn.message}</p>
                {pending?.action === 'chat' && pending.turnId === turn.id && (
                  <output className={styles.pending}>Working on your request…</output>
                )}
                {turn.response && (
                  <div className={styles.reply}>
                    <p className={styles.answer}>{turn.response.answer}</p>
                    {turn.response.steps.length > 0 && (
                      <ol className={styles.progress} aria-label="Actions completed">
                        {turn.response.steps.map((label) => (
                          <li key={label}>
                            <span aria-hidden="true">✓</span> {label}
                          </li>
                        ))}
                      </ol>
                    )}
                    {draft && turn.response.draft?.id === draft.id && (
                      <a className={styles.cartJump} href="#storefront-cart" onClick={() => setCartOpen(true)}>
                        Review cart
                      </a>
                    )}
                  </div>
                )}
                {turn.error && (
                  <p className={styles.error} role="alert">
                    {turn.error}
                  </p>
                )}
              </article>
            ))}
          </div>
          <form className={styles.composer} onSubmit={submit}>
            <label htmlFor="storefront-message" className="sr-only">
              Message the storefront
            </label>
            <div className={styles.inputRow}>
              <textarea
                id="storefront-message"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask a question or request an order"
                maxLength={maxMessageLength}
                rows={2}
              />
              <button type="submit" className={styles.primary} disabled={pending !== null || !input.trim()}>
                Send <ArrowUp size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </section>
        <StorefrontCart
          draft={draft}
          receipt={receipt}
          savedOrders={savedOrders}
          unavailableOrder={orderUnavailable}
          isOpen={cartOpen}
          onToggle={() => setCartOpen((open) => !open)}
          busy={pending !== null}
          confirming={confirming}
          deleting={pending?.action === 'delete-order'}
          checkoutOpen={checkoutOpen}
          error={cartError}
          notice={cartNotice}
          onEdit={(draftId, quantity) => changeCart({ action: 'edit', draftId, quantity })}
          onRemove={(draftId) => void changeCart({ action: 'remove', draftId })}
          onConfirm={(draftId) => void changeCart({ action: 'confirm', draftId })}
          onCheckout={showCheckout}
          onDelete={(orderId) => void changeCart({ action: 'delete-order', orderId })}
        />
      </div>
    </>
  );
}
