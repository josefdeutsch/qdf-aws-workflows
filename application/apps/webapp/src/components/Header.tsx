import Link from 'next/link';

export default function Header({ currentPage }: { currentPage: 'storefront' | 'tasks' }) {
  return (
    <header className="border-b border-[#ff5c00]/40 bg-[#111111] text-white shadow-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between min-h-16 items-center gap-2">
          <div className="min-w-0">
            <Link href="/" className="text-sm font-bold text-[#ff5c00] sm:text-xl">
              Quick &amp; Dirty Fix
            </Link>
          </div>
          <nav aria-label="Main navigation" className="flex shrink-0 items-center gap-2 sm:gap-4">
            {process.env.STOREFRONT_MODEL_ID && (
              <Link
                href="/"
                aria-current={currentPage === 'storefront' ? 'page' : undefined}
                className="text-sm font-medium underline-offset-4 hover:text-[#ff782e] hover:underline aria-[current=page]:underline"
              >
                Storefront
              </Link>
            )}
            <Link
              href="/tasks"
              aria-current={currentPage === 'tasks' ? 'page' : undefined}
              className="text-sm font-medium underline-offset-4 hover:text-[#ff782e] hover:underline aria-[current=page]:underline"
            >
              Tasks
            </Link>
            {/* Use <a> instead of <Link> to trigger a full-page navigation.
                The sign-out route returns a 302 redirect to Cognito, which
                would cause a CORS error if fetched via client-side navigation. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/api/auth/sign-out"
              className="inline-flex items-center whitespace-nowrap rounded-md border border-transparent bg-[#ff5c00] px-2.5 py-2 text-sm font-medium text-[#111111] hover:bg-[#ff782e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-4"
            >
              Sign Out
            </a>
          </nav>
        </div>
      </div>
    </header>
  );
}
