# QDF implementation

## Source baseline

The repository contains Python CDK at the root and the storefront application under `application/`. The application builds on AWS Samples starter-kit revision `a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1`. The stack retains the starter kit's background worker and task data. [Application baseline](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/tree/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1)

| Application path | Role |
| --- | --- |
| `apps/webapp/src/proxy.ts` and `apps/webapp/src/app/api/auth/[slug]/route.ts` | Redirect anonymous page requests to `/sign-in` and start or complete the Cognito authorization-code flow. [Proxy](application/apps/webapp/src/proxy.ts) · [Auth route](application/apps/webapp/src/app/api/auth/%5Bslug%5D/route.ts) |
| `apps/webapp/src/app/(root)/storefront/` | Render chat, the cart, and the shopper's saved orders. [Storefront UI](application/apps/webapp/src/app/%28root%29/storefront/) |
| `apps/webapp/src/app/api/storefront/` and `apps/webapp/src/lib/storefront/` | Prepare drafts from chat, validate cart changes, and save confirmed orders for the signed-in shopper. [Routes](application/apps/webapp/src/app/api/storefront/) · [Storefront agent](Agent.md) |
| `packages/db/src/schema.ts`, `packages/db/src/client.ts`, and `packages/db/migrations/` | Define the Aurora DSQL schema, connect with IAM credentials, and apply versioned migrations. [Schema](application/packages/db/src/schema.ts) · [Client](application/packages/db/src/client.ts) · [Migrations](application/packages/db/migrations/) |

## Build and synthesis

The Python entry point is `python app.py` and [requirements.txt](requirements.txt) pins `aws-cdk-lib` at `2.278.0`. From the infrastructure repository root, `cdk synth ConnectionTestStack --no-lookups` selects the SSM smoke test. `cdk synth ServerlessWebappMainStack --no-lookups -c config=<foundation-config>` selects the foundation. The full config selects both main and edge assemblies. The examples describe the config file shape and use placeholders for release artifacts. [cdk.json](cdk.json) · [foundation.example.json](foundation.example.json) · [deployment.example.json](deployment.example.json) · [deployment_config.py](deployment_config.py)

The foundation provides the ECR repositories, migration bucket, and AppSync Events endpoint. The pnpm workspace in `application/` provides the build inputs.

| Artifact | Build and deployment contract |
| --- | --- |
| Web image | Build the standalone Next.js output for `linux/arm64` with Node.js 24 and Lambda Web Adapter on port `3000`. Set `NEXT_PUBLIC_EVENT_HTTP_ENDPOINT` from the foundation output, `NEXT_PUBLIC_AWS_REGION=us-east-1`, and `ALLOWED_ORIGIN_HOST=*.cloudfront.net` for the CloudFront hostname. Include standalone runtime files and hashed static assets, readable by Lambda's runtime user. [Web Dockerfile](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/webapp/Dockerfile) |
| Worker image | Build for `linux/arm64` with the Node.js 24 Lambda base image and an esbuild ESM bundle with `handler.handler` as the entry point. The CDK stack supplies `DSQL_ENDPOINT` and `EVENT_HTTP_ENDPOINT` at runtime. [Worker Dockerfile](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/async-job/Dockerfile) |
| Migration ZIP | Bundle `index.mjs` exporting `handler` for Node.js 24 and include `migrations/` at the ZIP root. The full stack uses the S3 object key and exact version ID. [Upstream migrator build](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/cdk/lib/constructs/dsql-migrator/index.ts) |

The deployed release uses immutable ECR tags and pins both Lambda images by published manifest digest. Artifacts remain in ECR and versioned S3 across stack updates. The CloudFormation migration trigger runs after the DSQL cluster and migration grant are in place and before web and worker updates. [artifact_storage.py](artifact_storage.py) · [main_stack.py](main_stack.py)

## Deployment and verification record

The deployment targeted account `797671033954` in `us-east-1`. The initial STS check identified `arn:aws:iam::797671033954:user/codex-cdk-deploy`. The CDK toolkit was bootstrapped separately with scoped deployment roles. The foundation was deployed first, then the edge stack. After the application artifacts were published, the full assembly updated the existing main stack using a reviewed CloudFormation change set. Branding-only releases updated the web image reference and reused the worker and migration artifacts.

The recorded application checks covered the main stack's completion status and outputs, `GET /api/health` returning HTTP `200` with `ok`, the anonymous redirect from `/` to `/sign-in`, the landing page and its brand assets, and the Cognito authorization request with the CloudFront callback. Managed login displayed an email sign-up option and Google. The Google redirect returned to Cognito's `/oauth2/idpresponse` endpoint after provider authentication. The recorded redirect check stopped at the provider. [Public sign-in page](https://dlvuix2knnkqk.cloudfront.net/sign-in)

Social provider credentials are stored in Secrets Manager and resolved by CloudFormation. The release configuration holds artifact references and the configured provider secret name. [main_stack.py](main_stack.py) · [deployment_config.py](deployment_config.py)

## Storefront implementation

The QDF repository keeps the application under `application/`, based on AWS Samples starter-kit revision `a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1`. The storefront UI, authenticated tool dispatch, and Drizzle persistence live in that workspace. Python CDK owns Lambda configuration, deployment policy, and artifact references. [Starter-kit baseline](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/tree/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1)

The AWS Retail Agent sample supplies the interaction pattern for checking inventory and placing an order. QDF implements it with typed TypeScript tools called through the Bedrock Mantle Responses API, with Cognito session ownership and Aurora DSQL persistence. [Retail Agent action schema](https://github.com/aws-samples/agentsforbedrock-retailagent/blob/40a4cec573a3ecbc369f81083e788aedc2301295/open-api-spec/customerservicebot.json#L78-L137) · [QDF model adapter](application/apps/webapp/src/lib/storefront/model.ts)

The server validates requests and uses the signed-in shopper's identity when reading or changing drafts and orders. Chat prepares a draft through the model's storefront tools. The cart handles quantity edits and removal. Confirmation rechecks current stock and writes the order and inventory change in one transaction, returns the receipt to the shopper, and publishes an AppSync event after commit. [QDF architecture](Architecture.md)

## Storefront release and rollback

1. Retain the live full deployment configuration and its pinned artifacts. Synthesize both stacks with `--no-lookups` and compare the templates with the live deployment. Review changes to the web environment, its model-scoped inference grant, and the AppSync publishing grant. The Mantle configuration uses `bedrock-mantle:CreateInference` on the regional default project with a `bedrock-mantle:Model` condition.
2. Build and verify the single-platform ARM64 Next.js image from `application/` and publish it under a new immutable ECR tag. Pin the verified web manifest digest. Reuse the worker digest and migration object version when their sources are unchanged.
3. Review the final change set and deploy the main stack. Verify stack completion, health, both test sign-ins, stock lookup, draft review, confirmation, replay, out-of-stock behavior, account isolation, and AppSync delivery. Check the web Lambda audit log using the application request IDs from the run.
4. If the storefront release needs rollback, redeploy the prior pinned web image with its prior environment and permissions. Keep the applied migration version and tables available to the prior application. Retain the previous artifacts and configuration for recovery.

## Storefront release tooling

Run the application build with Node.js 24 and the pnpm version pinned in `application/package.json`. Set `NEXT_PUBLIC_EVENT_HTTP_ENDPOINT`, `NEXT_PUBLIC_AWS_REGION`, and `ALLOWED_ORIGIN_HOST` from the live stack outputs. The build script produces a Linux ARM64 image and a migration ZIP. When publishing both artifacts, the publishing script checks the AWS caller, the ECR manifest digest, and the S3 object version before generating a local full-mode config for synthesis. [Build script](application/scripts/build-release.sh) · [Publishing script](application/scripts/publish-release.py)

Run `python3 application/scripts/verify-live.py` for the CloudFront health and anonymous access checks. Supply two dedicated Cognito test accounts through `E2E_USER_A_EMAIL`, `E2E_USER_A_PASSWORD`, `E2E_USER_B_EMAIL`, and `E2E_USER_B_PASSWORD` to enable the Chromium checks. The authenticated run places one demo order. It verifies the quoted total, the saved receipt, a replay of the same confirmation, account isolation, and a request above available stock. Record the draft ID before confirming. If confirmation is interrupted, reload the receipt as the owner and use that same draft ID for any retry. [Verification script](application/scripts/verify-live.py)
