import { redirect } from 'next/navigation';
import StorefrontPage from './storefront/page';

export const dynamic = 'force-dynamic';

export default function Home(props: Parameters<typeof StorefrontPage>[0]) {
  if (!process.env.STOREFRONT_MODEL_ID) redirect('/tasks');

  return <StorefrontPage {...props} />;
}
