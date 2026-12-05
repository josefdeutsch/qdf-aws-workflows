'use client';

import {
  ArrowRight,
  ChevronDown,
  CreditCard,
  Languages,
  PackageCheck,
  Pencil,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DraftPreview, StorefrontOrder, StorefrontOrderSummary } from '@/lib/storefront/contracts';
import styles from './storefront.module.css';

const catalogSku = 'ORANGE-BIKE-LIGHT';
const catalogName = 'Orange bike light';
const japaneseName = 'オレンジ色の自転車用ライト';

function price(cents: number, currency: string) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

function CheckoutDraft({ order, onBack }: { order: StorefrontOrder; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), []);

  return (
    <section className={styles.checkoutDraft} aria-label="Checkout draft">
      <div className={styles.receiptHeading}>
        <h3 ref={heading} tabIndex={-1}>
          <CreditCard size={18} aria-hidden="true" /> Checkout draft
        </h3>
        <span className={styles.draftBadge}>Unpaid</span>
      </div>
      <p>
        {order.quantity} × {order.product}
      </p>
      <dl>
        <dt>Order ID</dt>
        <dd className={styles.orderId}>{order.id}</dd>
        <dt>Payment</dt>
        <dd>Demo only</dd>
        <dt>Total</dt>
        <dd>
          <strong>{price(order.totalCents, order.currency)}</strong>
        </dd>
      </dl>
      <p className={styles.cartHint}>
        This draft is for review. The demo does not collect payment or schedule delivery.
      </p>
      <button type="button" className={styles.secondary} onClick={onBack}>
        Back to order
      </button>
    </section>
  );
}

function SavedOrder({
  order,
  checkoutOpen,
  onCheckout,
  busy,
  deleting,
  onDelete,
}: {
  order: StorefrontOrder;
  checkoutOpen: boolean;
  onCheckout: (open: boolean) => void;
  busy: boolean;
  deleting: boolean;
  onDelete: (orderId: string) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const keepOrder = useRef<HTMLButtonElement>(null);
  const deleteOrder = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirmDelete) keepOrder.current?.focus();
  }, [confirmDelete]);

  if (checkoutOpen) return <CheckoutDraft order={order} onBack={() => onCheckout(false)} />;

  return (
    <section className={styles.receipt} aria-label="Order receipt">
      <div className={styles.receiptHeading}>
        <h3>
          <PackageCheck size={18} aria-hidden="true" /> Order saved
        </h3>
        <span className={styles.draftBadge}>Unpaid</span>
      </div>
      <p>
        {order.quantity} × {order.product} · {price(order.totalCents, order.currency)}
      </p>
      <dl>
        <dt>Order ID</dt>
        <dd className={styles.orderId}>{order.id}</dd>
        <dt>Stock after order</dt>
        <dd>{order.stockRemaining}</dd>
      </dl>
      {confirmDelete ? (
        <div className={styles.deletePrompt}>
          <h4>Delete this saved order?</h4>
          <p>Deleting returns its items to stock and removes the receipt.</p>
          <div className={styles.itemActions}>
            <button
              ref={keepOrder}
              type="button"
              className={styles.secondary}
              disabled={deleting}
              onClick={() => {
                setConfirmDelete(false);
                requestAnimationFrame(() => deleteOrder.current?.focus());
              }}
            >
              Keep order
            </button>
            <button type="button" className={styles.danger} disabled={busy} onClick={() => onDelete(order.id)}>
              {deleting ? 'Deleting…' : 'Delete order'}
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.itemActions}>
          <button type="button" className={styles.primary} onClick={() => onCheckout(true)} disabled={busy}>
            Checkout <ArrowRight size={16} aria-hidden="true" />
          </button>
          <button
            ref={deleteOrder}
            type="button"
            className={styles.removeOrder}
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={15} aria-hidden="true" /> Delete order
          </button>
        </div>
      )}
    </section>
  );
}

function CartItem({
  draft,
  busy,
  editing,
  setEditing,
  onEdit,
  onRemove,
}: {
  draft: DraftPreview;
  busy: boolean;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  onEdit: (draftId: string, quantity: number) => Promise<boolean>;
  onRemove: (draftId: string) => void;
}) {
  const [translated, setTranslated] = useState(false);
  const quantityField = useRef<HTMLInputElement>(null);
  const canTranslate = draft.sku ? draft.sku === catalogSku : draft.product === catalogName;

  useEffect(() => {
    if (editing) quantityField.current?.focus();
  }, [editing]);

  async function saveQuantity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = quantityField.current?.valueAsNumber;
    if (quantity === undefined || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return;
    if (quantity === draft.quantity || (await onEdit(draft.id, quantity))) setEditing(false);
  }

  return (
    <div className={styles.cartItem}>
      <div className={styles.itemHeading}>
        <h3>
          {draft.quantity} × {draft.product}
        </h3>
        <span>{price(draft.totalCents, draft.currency)}</span>
      </div>
      {canTranslate && translated && (
        <p className={styles.translation} lang="ja">
          {japaneseName}
        </p>
      )}
      <div className={styles.itemActions}>
        <button type="button" className={styles.secondary} disabled={busy || editing} onClick={() => setEditing(true)}>
          <Pencil size={14} aria-hidden="true" /> Edit
        </button>
        {canTranslate && (
          <button
            type="button"
            className={styles.secondary}
            aria-pressed={translated}
            onClick={() => setTranslated(!translated)}
          >
            <Languages size={16} aria-hidden="true" /> Translate
          </button>
        )}
        <button type="button" className={styles.secondary} disabled={busy} onClick={() => onRemove(draft.id)}>
          <Trash2 size={15} aria-hidden="true" /> Remove
        </button>
      </div>
      {editing && (
        <form className={styles.quantityForm} onSubmit={(event) => void saveQuantity(event)}>
          <label htmlFor="cart-quantity">Quantity</label>
          <div className={styles.quantityControls}>
            <input
              id="cart-quantity"
              ref={quantityField}
              type="number"
              min={1}
              max={99}
              step={1}
              required
              defaultValue={draft.quantity}
              disabled={busy}
            />
            <button type="submit" className={styles.primary} disabled={busy}>
              Save quantity
            </button>
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function StorefrontCart({
  draft,
  receipt,
  savedOrders,
  unavailableOrder,
  isOpen,
  onToggle,
  busy,
  confirming,
  deleting,
  checkoutOpen,
  error,
  notice,
  onEdit,
  onRemove,
  onConfirm,
  onCheckout,
  onDelete,
}: {
  draft: DraftPreview | null;
  receipt: StorefrontOrder | null;
  savedOrders: StorefrontOrderSummary[];
  unavailableOrder: boolean;
  isOpen: boolean;
  onToggle: () => void;
  busy: boolean;
  confirming: boolean;
  deleting: boolean;
  checkoutOpen: boolean;
  error: string;
  notice: string;
  onEdit: (draftId: string, quantity: number) => Promise<boolean>;
  onRemove: (draftId: string) => void;
  onConfirm: (draftId: string) => void;
  onCheckout: (open: boolean) => void;
  onDelete: (orderId: string) => void;
}) {
  const [editingDraft, setEditingDraft] = useState<string | null>(null);
  const otherOrders = savedOrders.filter(({ id }) => id !== receipt?.id);

  return (
    <aside id="storefront-cart" className={styles.cart} aria-labelledby="storefront-cart-title" tabIndex={-1}>
      <div className={styles.cartHeading}>
        <div className={styles.panelHeading}>
          <ShoppingCart size={20} aria-hidden="true" />
          <h2 id="storefront-cart-title">Cart</h2>
          <span className={styles.count} aria-label={`${draft?.quantity ?? 0} items`}>
            {draft?.quantity ?? 0}
          </span>
        </div>
        <button
          type="button"
          className={styles.cartToggle}
          aria-expanded={isOpen}
          aria-controls="storefront-cart-body"
          onClick={onToggle}
        >
          {isOpen ? 'Hide cart' : 'Show cart'} <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      <div id="storefront-cart-body" className={styles.cartBody} data-open={isOpen}>
        {draft ? (
          <div className={styles.cartContents}>
            <CartItem
              key={draft.id}
              draft={draft}
              busy={busy}
              editing={editingDraft === draft.id}
              setEditing={(editing) => setEditingDraft(editing ? draft.id : null)}
              onEdit={onEdit}
              onRemove={onRemove}
            />
            <dl className={styles.total}>
              <dt>Total</dt>
              <dd>{price(draft.totalCents, draft.currency)}</dd>
            </dl>
            <button
              type="button"
              className={styles.checkout}
              onClick={() => onConfirm(draft.id)}
              disabled={busy || editingDraft === draft.id}
            >
              {confirming ? 'Saving order…' : 'Confirm Order'}
            </button>
            <p className={styles.cartHint}>Confirm to save your order before checkout.</p>
          </div>
        ) : (
          <p className={styles.cartHint}>Your cart is empty.</p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <section className={styles.savedOrders} aria-labelledby="storefront-saved-orders-title">
          <h3 id="storefront-saved-orders-title">Saved orders</h3>
          {notice && <output className={styles.notice}>{notice}</output>}
          {unavailableOrder && <p className={styles.error}>Order could not be found.</p>}
          {receipt && (
            <SavedOrder
              key={receipt.id}
              order={receipt}
              checkoutOpen={checkoutOpen}
              onCheckout={onCheckout}
              busy={busy}
              deleting={deleting}
              onDelete={onDelete}
            />
          )}
          {savedOrders.length === 0 && !receipt && !unavailableOrder && (
            <p className={styles.cartHint}>Confirmed orders will appear here.</p>
          )}
          {otherOrders.length > 0 && (
            <ul className={styles.orderList}>
              {otherOrders.map((order) => (
                <li key={order.id}>
                  <Link
                    href={{
                      pathname: '/',
                      query: { order: order.id, ...(draft ? { draft: draft.id } : {}) },
                      hash: 'storefront-cart',
                    }}
                    aria-disabled={busy || undefined}
                    onClick={(event) => {
                      if (busy) event.preventDefault();
                    }}
                  >
                    <span>
                      {order.quantity} × {order.product}
                      <small className={styles.orderReference}>Order {order.id.slice(0, 8)}</small>
                    </span>
                    <span>{price(order.totalCents, order.currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
