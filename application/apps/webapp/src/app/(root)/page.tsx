import StorefrontPage from './storefront/page';

export const dynamic = 'force-dynamic';

export default function Home(props: Parameters<typeof StorefrontPage>[0]) {
  return <StorefrontPage {...props} />;
}
