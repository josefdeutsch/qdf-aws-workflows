# Progress

## Baseline verified on December 2, 2026

GitHub `main` was at `9a4efa9`. The workspace also held deployment changes for public email registration, optional social identity providers, and shared worker concurrency. The application source was in a separate AWS Samples starter-kit checkout at `a5bcb05` with QDF branding edits.

- Verified the AWS deployment identity and read both application stacks in N. Virginia using the CDK deployment role. `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE`.
- Verified the live main template against the recorded release. It uses Aurora DSQL, a worker that draws from shared Lambda concurrency, the database migration function, and Cognito configuration with Google federation.
- Verified that CloudFront returned HTTP 200 from `/api/health`, redirected anonymous visitors to the branded sign-in page, served all three brand images, and sent the Cognito flow back to the CloudFront callback.

The latest confirmed production behavior is the QDF task and background job demo. [Live QDF demo](https://dlvuix2knnkqk.cloudfront.net)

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
