# Quick & Dirty Fix

Quick & Dirty Fix (QDF) is a working AWS serverless demo for developers who want to see how sign-in, a database, background jobs, real-time events, and AI tool calling fit together. A single Next.js app offers two workflows: a personal task list and a chat-based demo storefront. Python AWS CDK defines the infrastructure for both.

[Open the live demo](https://dlvuix2knnkqk.cloudfront.net) · [Open the storefront](https://dlvuix2knnkqk.cloudfront.net/storefront) · [See the release status](Progress.md)

| Workflow | What you can do | What it demonstrates |
| --- | --- | --- |
| **Personal tasks** | Create, edit, complete, and delete your own tasks. Request a Japanese translation of a task title and see the translated task when the job finishes. | Cognito sign-in, data scoped to the signed-in user, asynchronous Lambda work, Amazon Translate, and real-time updates through AppSync Events. |
| **Demo storefront** | Ask for stock or store policies, request an order draft, review the quantity and price, then confirm and see a saved order ID and stock remaining. | Bedrock tool calling, explicit user approval, database transactions, safe retries, and account-scoped order history. |

The storefront records demo orders. It does not collect payment or ship products. The deployed storefront is currently blocked at the chat step because the selected Bedrock model has an applied quota of zero in `us-east-1`. See [Verification and deployment status](#verification-and-deployment-status).

## How a storefront order works

Try **“Order two orange bike lights.”** Bedrock interprets the request and can ask the server to check stock or create a draft. The server validates tool inputs and looks up the current price and stock in Aurora DSQL. The draft is ready for review without reserving inventory.

```mermaid
flowchart TD
    accTitle: Demo order flow
    accDescr: The shopper requests an order, reviews a draft, and explicitly confirms before the app saves the order and publishes an event.
    Ask["Ask for two orange bike lights"] --> Draft["Check stock and prepare a draft"]
    Draft --> Review["Review quantity and price"]
    Review --> Confirm["Select Confirm Order"]
    Confirm --> Save["Recheck stock and save in one transaction"]
    Save --> Receipt["Show order ID and remaining stock"]
    Save --> Event["Publish order event after commit"]
```

Confirmation uses the signed-in customer’s identity. The database transaction updates stock and saves the order together. If the stock has changed, confirmation checks the latest availability. Repeating a successful confirmation returns the existing order and avoids a second stock deduction. The saved order is the source of truth for the receipt. [Storefront specification](Agent.md)

## AWS architecture

```mermaid
flowchart TD
    accTitle: QDF serverless application architecture
    accDescr: CloudFront routes requests to the web Lambda, which uses Cognito sessions, Aurora DSQL, Bedrock, and a background worker. AppSync sends job updates to the browser.
    Browser["Browser"]
    CloudFront["Amazon CloudFront"]
    Cognito["Amazon Cognito<br/>Managed sign-in"]
    Web["AWS Lambda<br/>Next.js web app"]
    Database["Aurora DSQL<br/>Tasks, drafts, orders, stock"]
    Bedrock["Amazon Bedrock<br/>Converse and tool calling"]
    Worker["AWS Lambda<br/>Background worker"]
    Translate["Amazon Translate"]
    Events["AWS AppSync Events"]

    Browser -->|HTTPS| CloudFront
    Browser -->|Sign in| Cognito
    CloudFront -->|Signed origin request| Web
    Web -->|Read and write| Database
    Web -->|Interpret chat| Bedrock
    Web -->|Queue translation| Worker
    Worker --> Translate
    Worker -->|Save translated task| Database
    Worker -->|Publish job completion| Events
    Events -->|Refresh task list| Browser
    Web -->|Publish confirmed order| Events
```

CloudFront fronts the IAM-authenticated web Lambda function URL. Lambda@Edge supplies the request-body hash used for signing, and the edge stack can attach an AWS WAF web ACL. The web and worker functions access Aurora DSQL using IAM authentication. A separate migration Lambda applies the versioned schema package, and EventBridge Scheduler demonstrates scheduled invocation of the background worker. [Architecture and stack boundaries](Architecture.md)

## Run locally

Use Node.js 24 and pnpm `10.34.4`, the version pinned in the application workspace. The unit tests run without AWS credentials. For signed-in browser development, use your own development AWS resources and credentials.

Run these commands from the repository root:

```bash
cd application
pnpm install --frozen-lockfile
pnpm --filter @repo/webapp test:unit
pnpm --filter @repo/db test:unit
```

For the development server, run the following from `application/`. Fill in the environment file before starting the server:

```bash
cp apps/webapp/.env.local.example apps/webapp/.env.local
pnpm --filter @repo/webapp dev
```

Open [localhost:3010](http://localhost:3010). Configure Cognito, the DSQL endpoint, and the AWS Region from the development stack. Keep `AMPLIFY_APP_ORIGIN` set to `http://localhost:3010` and register the local callbacks on the Cognito app client. The event endpoint and worker ARN enable the background task flow. To enable storefront chat in development, also set `STOREFRONT_MODEL_ID` and use AWS credentials with Bedrock invocation access in a Region where the model has usable quota. Keep local credentials and configuration out of Git. [Environment template](application/apps/webapp/.env.local.example) · [Database development and migrations](application/packages/db/README.md)

## Deploy to AWS

Use Python 3, the dependencies pinned in `requirements.txt`, the AWS CDK CLI, and credentials for the target AWS account. Use a bootstrapped CDK environment for the application stacks. Docker with Buildx is used to package the Lambda images. The separate `ConnectionTestStack` provides a one-resource Systems Manager smoke test when you omit the deployment configuration.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cdk synth --no-lookups -c config=foundation.example.json
cdk synth --no-lookups -c config=deployment.example.json
```

The example configurations are for synthesis. For an actual deployment, copy the examples to local configuration files and supply your own account, Region, and artifact references.

1. **Deploy the foundation.** It creates the Cognito user pool, AppSync Events API, private ECR repositories, and a private versioned S3 bucket. Capture `EventHttpEndpoint`, `WebImageRepositoryUri`, `WorkerImageRepositoryUri`, and `MigrationArtifactBucketName` from the stack outputs.
2. **Build and publish artifacts.** Build the web and worker as single-platform `linux/arm64` images, and publish them to the designated ECR repositories with unique tags. Build the web image with `NEXT_PUBLIC_EVENT_HTTP_ENDPOINT`, `NEXT_PUBLIC_AWS_REGION`, and `ALLOWED_ORIGIN_HOST` set for the target deployment. Upload the migration ZIP to the S3 bucket. Keep the two image digests and the ZIP key and version ID for the full configuration.
3. **Review and deploy the full stack.** Use the same account and Region in the foundation and full configurations. Review the synthesized main and edge templates and the CloudFormation change set. For the documented storefront in N. Virginia, set `storefront_model_id` to `openai.gpt-oss-120b-1:0`. Verify model availability and applied quota in the target account before live acceptance. Keep the prior artifact references for rollback.
4. **Verify the release.** Check stack status, app health, Cognito sign-in, and the authenticated storefront flow. Review audit logs and AppSync delivery if the verification identity and network have access.

Email registration uses Cognito managed login. Optional Google or Facebook sign-in uses `google_oauth_secret_name` or `facebook_oauth_secret_name` referencing Secrets Manager JSON with `client_id` and `client_secret`. Register `https://<CognitoDomain>/oauth2/idpresponse` with the provider. [Deployment and rollback guide](Implemention.md) · [Foundation configuration](foundation.example.json) · [Full configuration](deployment.example.json)

## Verification and deployment status

| Check | Status |
| --- | --- |
| Application | Framework deployed at `978445b`. The active main stack template was verified against that deployment. |
| Local tests | 112 unit tests passed across the web app and database. |
| Live access | CloudFront health, anonymous sign-in redirect, storefront API access controls, and sign-in for two dedicated accounts passed. |
| Live Bedrock and order flow | Bedrock throttled the configured GPT OSS 120B model, with an applied quota of zero in `us-east-1`. Live draft, confirmation, receipt, stock decrement, replay, and real-order isolation checks are pending. |
| Event delivery and audit | A successful order is needed to verify its AppSync event, and the verification environment could not reach the real-time endpoint. CloudWatch audit readback requires log read access. |

The repository’s harness runs read-only public checks when test credentials are absent. With the four `E2E_USER_A_EMAIL`, `E2E_USER_A_PASSWORD`, `E2E_USER_B_EMAIL`, and `E2E_USER_B_PASSWORD` variables set, it uses Playwright and Chromium to exercise the live flow and places one demo order. Use dedicated accounts. If a run fails after confirmation, check whether the order committed before retrying. [Verification harness](application/scripts/verify-live.py) · [Detailed rollout and test evidence](Progress.md)

## Repository map

| Path | Contents |
| --- | --- |
| [application/apps/webapp](application/apps/webapp) | Next.js UI, Cognito integration, task actions, and storefront routes |
| [application/apps/async-job](application/apps/async-job) | Lambda worker and translation jobs |
| [application/packages/db](application/packages/db) | Drizzle schema, Aurora DSQL client, and migrations |
| [application/packages/event-utils](application/packages/event-utils) | AppSync event publishing |
| [application/scripts](application/scripts) | Release packaging, publishing, and live verification |
| [app.py](app.py), [main_stack.py](main_stack.py), [edge_stack.py](edge_stack.py) | Python CDK entry point and application stacks |

The application builds on the [AWS Samples serverless full-stack web app starter kit](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit). See the [application license](application/LICENSE).
