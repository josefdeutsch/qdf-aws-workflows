# Quick & Dirty Fix

QDF is a serverless AWS demo for building apps where an AI agent prepares an action and the customer decides whether to approve it. The storefront demonstrates that pattern with a demo order.

## Customer journey

1. **Sign in and open the storefront.** Use your account to start shopping.
2. **Ask for what you want.** Type **“Order two orange bike lights.”** The assistant checks stock and prepares a draft.
3. **Review the draft.** Check the item, quantity, and total before you decide.
4. **Select Confirm Order.** The app rechecks stock, then saves the demo order and updates inventory together.
5. **See the receipt.** The app shows your order ID and the remaining stock. If you confirm again, you get the same order ID.

```mermaid
flowchart TD
    accTitle: Storefront customer journey
    accDescr: The customer signs in, asks for two orange bike lights, reviews the draft, confirms, and sees the saved order and remaining stock.
    SignIn["Sign in and open the storefront"] --> Ask["Ask for two orange bike lights"]
    Ask --> Review["Review the item, quantity, and total"]
    Review --> Confirm["Select Confirm Order"]
    Confirm --> Receipt["See the order ID and remaining stock"]
```

[Open the storefront](https://dlvuix2knnkqk.cloudfront.net/storefront) · [See the release status](Progress.md)

> **Live storefront status:** Bedrock currently throttles requests because the configured model has a zero quota in `us-east-1`. The live journey stops at the chat step. Demo orders carry no payment or fulfillment.

The app also includes a [personal task list](https://dlvuix2knnkqk.cloudfront.net). You can manage your tasks and request a Japanese translation of a task title. A background worker saves the translated task and updates the browser when the job finishes.

## Framework components

Both workflows run in the same web Lambda. The task list sends translation work to a second Lambda. The storefront keeps the AI chat and order confirmation in separate server routes, so the shopper can review the draft before inventory changes.

```mermaid
flowchart TD
    accTitle: Quick and Dirty Fix framework components
    accDescr: CloudFront routes the browser to the Next.js Lambda. Cognito supplies the user session. Tasks use a translation worker and AppSync, while the storefront uses Bedrock to prepare a draft and saves the order after shopper confirmation.
    Browser["User browser"]
    CloudFront["Amazon CloudFront"]
    Cognito["Amazon Cognito<br/>Sign-in"]

    subgraph Web["AWS Lambda · Next.js and TypeScript"]
        Tasks["Task list"]
        Agent["Storefront agent<br/>Chat, stock checks, and drafts"]
        Confirm["Order confirmation"]
    end

    Bedrock["Amazon Bedrock<br/>GPT OSS 120B"]
    DB[("Aurora DSQL<br/>Tasks, drafts, orders, and inventory")]
    Worker["Background Lambda"]
    Translate["Amazon Translate"]
    Events["AWS AppSync Events"]

    Browser -->|HTTPS| CloudFront
    Browser -->|Signs in| Cognito
    Cognito -.->|User session| Web
    CloudFront -->|Signed origin request| Web

    Tasks -->|Reads and saves tasks| DB
    Tasks -->|Queues translation| Worker
    Worker --> Translate
    Worker -->|Saves translated task| DB
    Worker -->|Publishes job completion| Events
    Events -->|Refreshes task list| Browser

    Agent <-->|Interprets chat and selects tools| Bedrock
    Agent -->|Checks stock and saves draft| DB
    Agent -.->|Shopper reviews and confirms| Confirm
    Confirm -->|Saves order and updates stock together| DB
    Confirm -->|Publishes event after commit| Events
```

The dashed arrow from the storefront agent to order confirmation represents the shopper’s action. The browser receives the order receipt directly from the confirmation route, while the server publishes the order event after the database commit. [Architecture and stack boundaries](Architecture.md)

## Tech stack

| Layer | Technology | Role in QDF |
| --- | --- | --- |
| Web app | Next.js, React, TypeScript, Node.js 24 | Render both demos and run authenticated server routes and actions. |
| Hosting and edge | AWS Lambda, Lambda Web Adapter, Amazon CloudFront, Lambda@Edge | Run the web app, serve it over HTTPS, and sign requests to the Lambda origin. The edge stack supports optional AWS WAF. |
| Identity | Amazon Cognito, AWS Amplify | Handle managed sign-in and make the user session available to the web app. |
| AI agent | Amazon Bedrock Runtime Converse, OpenAI GPT OSS 120B | Interpret chat and request structured calls to storefront tools. The application owns the tools, authorization, and order writes. |
| Data | Amazon Aurora DSQL, Drizzle ORM | Store tasks, drafts, orders, and inventory. Commit orders and stock changes together. |
| Jobs and events | AWS Lambda, Amazon Translate, Amazon EventBridge Scheduler, AWS AppSync Events | Run translation and scheduled jobs, and publish updates after actions complete. |
| Infrastructure and artifacts | Python AWS CDK, AWS CloudFormation, Amazon ECR, versioned Amazon S3 | Define the stacks and deploy pinned Lambda images and a versioned database migration package. |
| Development and testing | pnpm, Vitest, Playwright, Docker Buildx | Install the workspace, run unit and browser checks, and build ARM64 Lambda images. |

[Bedrock agent source](application/apps/webapp/src/lib/storefront/chat.ts) · [Order confirmation route](application/apps/webapp/src/app/api/storefront/confirm/route.ts)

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
