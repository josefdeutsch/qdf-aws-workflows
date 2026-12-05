# Playwright E2E tests

This suite checks health, sign-in, and sign-out on the deployed storefront through CloudFront and Cognito Managed Login. It runs against the deployed URL.

## Prerequisites

```sh
pnpm install
pnpm exec playwright install --with-deps chromium # run once
```

Test runs and cleanup require every variable below except `E2E_USER_POOL_CLIENT_ID`. `E2E_BASE_URL` must not have a trailing slash.

| Variable                  | Description                                                           |
| ------------------------- | --------------------------------------------------------------------- |
| `E2E_BASE_URL`            | CloudFront frontend URL, e.g. `https://web.example.com`               |
| `E2E_USER_POOL_ID`        | Cognito user pool ID                                                  |
| `E2E_USER_POOL_CLIENT_ID` | Reserved for future use; not consumed by the current suite            |
| `E2E_AWS_REGION`          | Region containing the Cognito user pool                               |
| `E2E_USER_A_EMAIL`        | E2E User A email (also used as Cognito username on email-alias pools) |
| `E2E_USER_A_PASSWORD`     | E2E User A password                                                   |
| `E2E_USER_B_EMAIL`        | E2E User B email (also used as Cognito username on email-alias pools) |
| `E2E_USER_B_PASSWORD`     | E2E User B password                                                   |

## Provision and run

The provisioning command uses the default AWS credentials and emits shell exports to stdout. Do not commit or log the generated passwords.

```sh
eval "$(pnpm run provision:e2e --silent)"
pnpm run test:e2e
pnpm run cleanup:e2e
```

To view the local report after a run:

```sh
pnpm exec playwright show-report
```

## Scenarios

| Scenario                                                    | Spec IDs | File                             |
| ----------------------------------------------------------- | -------- | -------------------------------- |
| Health endpoint returns HTTP 200 and plaintext `ok`         | E01      | `tests/health.spec.ts`           |
| Unauthenticated `/` redirects to `/sign-in`                 | E02      | `tests/unauth-redirect.spec.ts`  |
| Sign-in via Cognito Managed Login (idempotent on repeat)    | E03      | `tests/sign-in.spec.ts`          |
| Sign-out invalidates access on the current and new contexts | E09      | `tests/sign-out.spec.ts`         |

Use the storefront acceptance harness to verify drafts, checkout, inventory, and account isolation. With both dedicated test accounts configured, the harness places a demo order. [Storefront acceptance harness](../../../scripts/verify-live.py)

## Known brittleness

- Cognito Managed Login DOM selectors are not a public AWS contract and may need updating.

## CI readiness

The suite is environment-variable driven. User provisioning is a separate script, storage states under `e2e/.auth/` are gitignored, and HTML reports plus failure traces/screenshots/videos are configured for future artifact upload in the #127 workflow.
