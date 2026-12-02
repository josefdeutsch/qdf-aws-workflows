# Progress

## Baseline verified on December 2, 2026

GitHub `main` was at `9a4efa9`. The workspace also held deployment changes for public email registration, optional social identity providers, and shared worker concurrency. The application source was in a separate AWS Samples starter-kit checkout at `a5bcb05` with QDF branding edits.

- Verified the AWS deployment identity and read both application stacks in N. Virginia using the CDK deployment role. `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE`.
- Verified the live main template against the recorded release. It uses Aurora DSQL, a worker that draws from shared Lambda concurrency, the database migration function, and Cognito configuration with Google federation.
- Verified that CloudFront returned HTTP 200 from `/api/health`, redirected anonymous visitors to the branded sign-in page, served all three brand images, and sent the Cognito flow back to the CloudFront callback.

At this baseline, the confirmed production behavior was the QDF task and background job demo. [Live QDF demo](https://dlvuix2knnkqk.cloudfront.net)

## Storefront rollout

| Milestone | Evidence to record |
| --- | --- |
| Baseline | GitHub commit, live stack status, public health, and Cognito redirect |
| Infrastructure | Reviewed main and edge stack diffs, existing artifact pins, and CloudFormation result |
| Application | Committed source, migration object version, web image digest, and live release |
| Acceptance | Real model response, explicit order confirmation, persisted order ID and stock, duplicate confirmation, out-of-stock handling, and cross-account isolation |

Target acceptance starts with a signed-in customer asking “Order two orange bike lights.” The customer sees the computed quantity and total, confirms the draft, and then sees the persisted order ID and remaining stock. A repeat confirmation returns the same order ID. Record checks that require production credentials separately from checks completed against local test fixtures.

### Infrastructure deployed on December 2, 2026

The `qdf-storefront-infrastructure` CloudFormation change set updated the web Lambda environment and inline role policy in place, using the existing web and worker image digests and migration version. The role grants `bedrock:InvokeModel` on the selected foundation model and AppSync publishing on the existing events API. The deployed main template matched the reviewed candidate and reported `UPDATE_COMPLETE`. The edge template matched its live baseline and its stack reported `UPDATE_COMPLETE`.

### Application deployed on December 2, 2026

The deployed application revision is `978445b2f643c5506b0cbaa16a2429729accbae3` on `main`. The ARM64 web image manifest digest is `sha256:5f7fe55632a14c17d3a294b96a4ea5f134ce6c94c87283737da9a212388abbbf`. The migration ZIP is pinned to S3 version `BmN_dqPFw80TXq5h3YzfBq0bwy0LiVpd` at the existing migration key. Both artifact references were verified after publication. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/978445b2f643c5506b0cbaa16a2429729accbae3)

The `qdf-storefront-application` change set brought `ServerlessWebappMainStack` to `UPDATE_COMPLETE` in account `797671033954`, `us-east-1`. The web function updated in place. CloudFormation created migrator Lambda version `2` and recorded the synchronous `ApplyDatabaseMigrations` trigger as `UPDATE_COMPLETE` at `03:17:05 UTC`. Both live templates matched the reviewed synthesis. `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE` with an empty diff.

| Check | Result |
| --- | --- |
| Live CloudFront health, sign-in page assets, and Cognito redirect | Passed. `/api/health` returned HTTP 200. Cognito's redirect URI pointed to the existing CloudFront callback. |
| Live access control at the public boundary | Passed. Anonymous `/storefront` redirected to sign-in. Both storefront POST routes returned HTTP 401. |
| Local application and migration tests | Passed. 34 web and 78 database unit tests, TypeScript checks, an ARM64 production build, and a PostgreSQL-compatible migration smoke test. |
| Local storefront behavior | Passed with test fixtures. Browser checks exercised the confirmation UI and receipt. Transaction tests covered stock conflicts, replay, rollback, and account isolation. |
| Signed-in production acceptance | Pending. Cognito denied `AdminCreateUser` for `codex-cdk-deploy`, and two dedicated test account credentials were unavailable. Live Bedrock invocation, the order and stock change, replay, out-of-stock handling, account isolation, and AppSync delivery remain unverified. |
| Production CloudWatch readback | Pending. The deployment identity and role were denied `logs:FilterLogEvents` on the web Lambda log group. |

The verification harness places one demo order when supplied with two dedicated Cognito test accounts. [Live storefront](https://dlvuix2knnkqk.cloudfront.net/storefront) · [Verification harness](application/scripts/verify-live.py)
