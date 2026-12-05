import Image from 'next/image';
import { notFound, redirect } from 'next/navigation';
import Header from '@/components/Header';
import { tryGetAuthSession } from '@/lib/auth';
import { listStorefrontOrders, loadStorefrontDraft, loadStorefrontOrder } from '@/lib/storefront/orders';
import mark from '../../sign-in/brand/qdf-mark.png';
import StorefrontChat from './StorefrontChat';
import styles from './storefront.module.css';

export const dynamic = 'force-dynamic';

export default async function StorefrontPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string | string[]; draft?: string | string[]; order?: string | string[] }>;
}) {
  if (!process.env.STOREFRONT_MODEL_ID) notFound();

  const session = await tryGetAuthSession();
  if (!session) redirect('/sign-in');

  const { checkout, draft, order } = await searchParams;
  const [cartDraft, receipt, recentOrders] = await Promise.all([
    typeof draft === 'string' ? loadStorefrontDraft(session.userId, draft) : null,
    typeof order === 'string' ? loadStorefrontOrder(session.userId, order) : null,
    listStorefrontOrders(session.userId),
  ]);
  const initialCheckout = receipt !== null && checkout === '1';

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.shell}>
        <header className={styles.heading}>
          <Image src={mark} alt="" width={42} height={42} unoptimized />
          <h1>Storefront</h1>
        </header>
        <StorefrontChat
          key={`${cartDraft?.id ?? ''}:${receipt?.id ?? ''}:${order !== undefined}:${initialCheckout}`}
          initialDraft={cartDraft}
          initialOrder={receipt}
          initialCheckout={initialCheckout}
          recentOrders={recentOrders}
          unavailableOrder={order !== undefined && receipt === null}
        />
      </main>
    </div>
  );
}
