import Image from 'next/image';
import { notFound, redirect } from 'next/navigation';
import Header from '@/components/Header';
import { tryGetAuthSession } from '@/lib/auth';
import { loadStorefrontOrder } from '@/lib/storefront/orders';
import mark from '../../sign-in/brand/qdf-mark.png';
import StorefrontChat from './StorefrontChat';
import styles from './storefront.module.css';

export const dynamic = 'force-dynamic';

export default async function StorefrontPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  if (!process.env.STOREFRONT_MODEL_ID) notFound();

  const session = await tryGetAuthSession();
  if (!session) redirect('/sign-in');

  const { order } = await searchParams;
  const receipt = typeof order === 'string' ? await loadStorefrontOrder(session.userId, order) : null;

  return (
    <div className={styles.page}>
      <Header currentPage="storefront" />
      <main className={styles.shell}>
        <header className={styles.heading}>
          <Image src={mark} alt="" width={42} height={42} unoptimized />
          <h1>Storefront chat</h1>
        </header>
        <StorefrontChat initialOrder={receipt} unavailableOrder={order !== undefined && receipt === null} />
      </main>
    </div>
  );
}
