import { expect, newIsolatedContext, test } from '../fixtures';

test('E02: unauthenticated root request redirects to sign-in', async ({ browser }) => {
  const context = await newIsolatedContext(browser);
  const page = await context.newPage();

  try {
    await page.goto('/');
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole('heading', { name: 'Shop in natural language', exact: true })).toBeVisible();
    await expect(
      page.getByText(
        'Ask about stock and prepare a demo order in the QDF storefront, built with AWS serverless architecture.',
        {
          exact: true,
        },
      ),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
