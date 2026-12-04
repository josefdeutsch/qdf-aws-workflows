# Quick & Dirty Fix

QDF demonstrates **shopping in natural language**. A customer tells the storefront agent what they need, asks about availability or store policy, and gets a draft they can review before placing an order. It is an AWS reference app for teams building conversational storefronts around their own catalog, inventory, and business rules.

**QDF is the backbone for a future voice agent.** The current demo exercises that backbone through text chat. A future voice interface could turn spoken requests into the same storefront actions and read back the draft or receipt. That interaction would reuse QDF’s customer identity, catalog and policy lookups, order drafts, explicit confirmation, inventory updates, and saved order lookup. Speech input and spoken responses are future work.

## Customer journey

| What the customer does | How the storefront helps |
| --- | --- |
| **Sign in and describe what you need.** “Do you have orange bike lights in stock?” | The assistant checks the catalog for current availability and price. The demo has one product, so the assistant helps the shopper decide whether that item and quantity fit their needs. |
| **Ask a policy question before deciding.** “What’s your return policy?” | The assistant uses the store’s published shipping and returns rules to explain what to expect. |
| **Ask for an order in your own words.** “Order two orange bike lights.” | The app checks stock and returns a draft with the product, quantity, and total. Inventory stays available while you review. |
| **Change your mind before confirming.** “Draft a new order for one orange bike light.” | You can ask for a new draft with the revised quantity, choose which draft to confirm, or leave them unconfirmed. |
| **Save the order.** Select **Confirm Order** on the draft you want. | The app rechecks stock and saves the order and inventory update together. You see the saved order ID and stock remaining. Retrying the same confirmation returns the existing order. |
| **Look up the saved order.** “What’s the status of this order ID?” | The assistant looks up the record under your signed-in account. |

```mermaid
flowchart TD
    accTitle: Natural-language storefront customer journey
    accDescr: The shopper signs in, checks stock and store policy, requests and reviews a draft, then revises it, leaves it unconfirmed, or approves it and receives a saved order ID.
    SignIn["Sign in and describe what you need"] --> Explore["Ask about the product, stock, price, or store policy"]
    Explore --> Ask["Request an order in plain language"]
    Ask --> Review["Review the item, quantity, and total"]
    Review -->|Change your mind| Revise["Ask for a revised draft"]
    Revise --> Review
    Review -->|Walk away| Leave["Leave the draft unconfirmed"]
    Review -->|Approve| Confirm["Select Confirm Order"]
    Confirm --> Receipt["See the saved order ID and remaining stock"]
    Receipt --> Lookup["Look up your order later"]

    classDef interaction fill:#e8f1ff,stroke:#3766a0,color:#132744,stroke-width:1.5px
    classDef service fill:#f0edff,stroke:#6553a3,color:#282047,stroke-width:1.5px
    classDef outcome fill:#e6f5ee,stroke:#36775a,color:#143729,stroke-width:1.5px
    class SignIn,Explore,Ask,Review,Revise interaction
    class Confirm service
    class Leave,Receipt,Lookup outcome
```

The current storefront supports new drafts, confirmed saves, and order lookup. Editing, deleting, or cancelling a saved order would require new tools and server-side rules for ownership, order status, and inventory. The demo uses shared store policies. A deployment with customer-specific purchasing rules would need to supply and enforce those rules in its server tools.

[Sign in to the live demo](https://dlvuix2knnkqk.cloudfront.net/sign-in) · [Open the storefront](https://dlvuix2knnkqk.cloudfront.net/storefront) · [See the release status](Progress.md)

> **Live storefront status.** GPT OSS 120B runs through Bedrock Mantle in N. Virginia. Live verification saved one demo order for two orange bike lights and received its AppSync confirmation event. Demo orders carry no payment or fulfillment.

The [personal task list](https://dlvuix2knnkqk.cloudfront.net) demonstrates creating, editing, and deleting saved records in the same app. You can also request a Japanese translation of a task title. A background worker saves the translated task and updates the browser when the job finishes.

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
        Agent["Storefront agent<br/>Text chat, stock checks, and drafts"]
        Confirm["Order confirmation"]
    end

    Bedrock["Amazon Bedrock Mantle<br/>GPT OSS 120B"]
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

    classDef interaction fill:#e8f1ff,stroke:#3766a0,color:#132744,stroke-width:1.5px
    classDef service fill:#f0edff,stroke:#6553a3,color:#282047,stroke-width:1.5px
    classDef outcome fill:#e6f5ee,stroke:#36775a,color:#143729,stroke-width:1.5px
    class Browser,Cognito,Tasks interaction
    class CloudFront,Agent,Confirm,Bedrock,Worker,Translate service
    class DB,Events outcome
```

The dashed arrow from the storefront agent to order confirmation represents the shopper’s action. The browser receives the order receipt directly from the confirmation route, while the server publishes the order event after the database commit. [Architecture and stack boundaries](Architecture.md)

## Tech stack

| Layer | Technology | Role in QDF |
| --- | --- | --- |
| Web app | Next.js, React, TypeScript, Node.js 24 | Render both demos and run authenticated server routes and actions. |
| Hosting and edge | AWS Lambda, Lambda Web Adapter, Amazon CloudFront, Lambda@Edge | Run the web app, serve it over HTTPS, and sign requests to the Lambda origin. The edge stack supports optional AWS WAF. |
| Identity | Amazon Cognito, AWS Amplify | Handle managed sign-in and make the user session available to the web app. |
| AI agent | Amazon Bedrock Mantle Responses API, GPT OSS 120B | Interpret chat and request structured calls to storefront tools. The application owns the tools, authorization, and order writes. |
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
3. **Review and deploy the full stack.** Use the same account and Region in the foundation and full configurations. Review the synthesized main and edge templates and the CloudFormation change set. For Mantle with GPT OSS 120B, set `storefront_model_id` to `openai.gpt-oss-120b` and use the main stack Region `us-east-1`. Verify model access before live acceptance. Keep the prior artifact references for rollback.
4. **Verify the release.** Check stack status, app health, Cognito sign-in, and the authenticated storefront flow. Review audit logs and AppSync delivery if the verification identity and network have access.

Email registration uses Cognito managed login. Optional Google or Facebook sign-in uses `google_oauth_secret_name` or `facebook_oauth_secret_name` referencing Secrets Manager JSON with `client_id` and `client_secret`. Register `https://<CognitoDomain>/oauth2/idpresponse` with the provider. [Deployment and rollback guide](Implemention.md) · [Foundation configuration](foundation.example.json) · [Full configuration](deployment.example.json)

## Verification and deployment status

| Check | Status |
| --- | --- |
| Application | The main stack runs the ARM64 web image from application revision `761de39`. Both CloudFormation stacks reported `UPDATE_COMPLETE`. |
| Local tests | 115 unit tests passed across the web app and database. The production ARM64 image built successfully. |
| Live access | CloudFront health, anonymous sign-in redirect, storefront API access controls, and sign-in for two dedicated accounts passed. |
| Live Bedrock and order flow | Passed. The two-light draft cost $48. Confirmation saved one order and reduced stock from eight to six. Replaying confirmation kept the same receipt and stock. The other test account could not access the draft or receipt. A request for seven lights returned no draft. |
| Event delivery and audit | AppSync delivered the matching `order.confirmed` event to the authenticated shopper. CloudWatch audit readback is pending `logs:FilterLogEvents` access to the web Lambda log group. |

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
