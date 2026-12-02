# Progress

## Baseline verified on December 2, 2026

GitHub `main` was at `9a4efa9`. The workspace also held deployment changes for public email registration, optional social identity providers, and shared worker concurrency. The application source was in a separate AWS Samples starter-kit checkout at `a5bcb05` with QDF branding edits.

- Verified the AWS deployment identity and read both application stacks in N. Virginia using the CDK deployment role. `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE`.
- Verified the live main template against the recorded release. It uses Aurora DSQL, a worker that draws from shared Lambda concurrency, the database migration function, and Cognito configuration with Google federation.
- Verified that CloudFront returned HTTP 200 from `/api/health`, redirected anonymous visitors to the branded sign-in page, served all three brand images, and sent the Cognito flow back to the CloudFront callback.

The latest confirmed production behavior is the QDF task and background job demo. [Live QDF demo](https://dlvuix2knnkqk.cloudfront.net)
