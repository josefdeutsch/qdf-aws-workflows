# Quick & Dirty Fix

QDF demonstrates **shopping in natural language**. A customer tells the storefront agent what they need, asks about availability or store policy, and gets a draft they can review before placing an order. It is an AWS reference app for teams building conversational storefronts around their own catalog, inventory, and business rules.

**QDF is the backbone for a future voice agent.** The current demo exercises that backbone through text chat. A future voice interface could turn spoken requests into the same storefront actions and read back the draft or receipt. That interaction would reuse QDF’s customer identity, catalog and policy lookups, order drafts, explicit confirmation, inventory updates, and saved order lookup. Speech input and spoken responses are future work.

## Customer journey

| What the customer does | How the storefront helps |
| --- | --- |
| **Sign in and describe what you need.** “Do you have orange bike lights in stock?” | The assistant checks the catalog for current availability and price. The demo has one product, so the assistant helps the shopper decide whether that item and quantity fit their needs. |
| **Ask a policy question before deciding.** “What’s your return policy?” | The assistant uses the store’s published shipping and returns rules to explain what to expect. |
| **Ask for an order in chat.** “Order two orange bike lights.” | The app checks stock and puts the draft in the cart. |
| **Review or change the cart.** | The cart shows the item, quantity, and total. You can edit the quantity, remove the draft, or display the Japanese product name alongside the English label. Editing refreshes the quote and checks available stock. |
| **Save the order.** Select **Confirm Order**. | The app rechecks stock, takes the ordered units out of inventory, and saves an unpaid demo order. The receipt shows the order ID and stock immediately after that order. Retrying confirmation returns the same saved order. |
| **Review checkout.** Open a saved receipt and select **Checkout**. | The checkout draft shows the order ID, quantity, and total for review. The demo collects no payment and schedules no delivery. |
| **Find the receipt later.** | Open **Saved orders** or ask the assistant about an order ID. The app looks up orders under your signed-in account. |
| **Delete a saved order.** Open the receipt, select **Delete order**, and confirm. | The app removes the unpaid order and returns its items to stock in one operation. Select **Keep order** to return to the receipt. |

```mermaid
flowchart TD
    accTitle: Natural-language storefront customer journey
    accDescr: The shopper requests an item in chat, reviews the cart, confirms the unpaid order, and can open a checkout draft. From the saved receipt they can delete the order and return its items to stock.
    SignIn["Sign in and describe what you need"] --> Explore["Ask about the product, stock, price, or store policy"]
    Explore --> Ask["Request an order in chat"]
    Ask --> Review["Review the draft in the cart"]
    Review -->|Change quantity| Revise["Recheck stock and refresh the quote"]
    Revise --> Review
    Review -->|Remove| Leave["Clear the draft"]
    Review -->|Approve| Confirm["Select Confirm Order"]
    Confirm --> Receipt["See the saved order ID and stock after the order"]
    Receipt -->|Checkout| Checkout["Review the unpaid checkout draft"]
    Checkout -->|Back to order| Receipt
    Lookup["Open Saved orders later"] --> Receipt
    Receipt -->|Confirm deletion| Restock["Delete the order and restore stock"]

    classDef interaction fill:#e8f1ff,stroke:#3766a0,color:#132744,stroke-width:1.5px
    classDef service fill:#f0edff,stroke:#6553a3,color:#282047,stroke-width:1.5px
    classDef outcome fill:#e6f5ee,stroke:#36775a,color:#143729,stroke-width:1.5px
    class SignIn,Explore,Ask,Review,Revise,Checkout,Lookup interaction
    class Confirm service
    class Leave,Receipt,Restock outcome
```

The progress bar follows **Ask in chat**, **Review cart**, **Confirm order**, and **Checkout draft**. On mobile, **Show cart** opens the same controls. Ask in chat about current catalog availability. The stock shown on a saved receipt reflects when that order was confirmed. The demo uses shared store policies. A deployment with customer-specific purchasing rules would need to supply and enforce those rules in its server tools.

[Sign in to the live demo](https://dlvuix2knnkqk.cloudfront.net/sign-in) · [Open the storefront](https://dlvuix2knnkqk.cloudfront.net/) · [See the release status](Progress.md)

> **Live storefront status.** The signed-in home opens the storefront with chat, cart, and saved receipts. GPT OSS 120B runs through Bedrock Mantle in N. Virginia. Demo orders carry no payment or fulfillment.

## Framework components

The web Lambda serves the storefront. Separate authenticated routes handle chat, cart changes, confirmation, and order deletion. Checkout displays the selected shopper's saved order for review.

```mermaid
flowchart TD
    accTitle: Quick and Dirty Fix framework components
    accDescr: CloudFront routes the browser to the Next.js Lambda. Cognito supplies the shopper's session. The app uses Bedrock to interpret chat and prepare a draft. Confirmation saves the order and updates stock. Deleting a saved order restores stock.
    Browser["User browser"]
    CloudFront["Amazon CloudFront"]
    Cognito["Amazon Cognito<br/>Sign-in"]

    subgraph Web["AWS Lambda · Next.js and TypeScript"]
        Agent["Storefront agent<br/>Text chat, stock checks, and drafts"]
        Cart["Cart<br/>Review, edit, or remove drafts"]
        Confirm["Order confirmation"]
        Orders["Saved orders<br/>Receipts, checkout drafts, and deletion"]
    end

    Bedrock["Amazon Bedrock Mantle<br/>GPT OSS 120B"]
    DB[("Aurora DSQL<br/>Catalog, drafts, orders, and inventory")]
    Events["AWS AppSync Events"]

    Browser -->|HTTPS| CloudFront
    Browser -->|Signs in| Cognito
    Cognito -.->|User session| Web
    CloudFront -->|Signed origin request| Web

    Agent <-->|Interprets chat and selects tools| Bedrock
    Agent -->|Checks stock and saves draft| DB
    Agent -->|Returns draft for review| Cart
    Cart -->|Updates or removes draft| DB
    Cart -.->|Shopper confirms| Confirm
    Confirm -->|Saves order and updates stock together| DB
    Confirm -->|Returns unpaid receipt| Orders
    Orders <-->|Reads saved orders or deletes and restocks| DB
    Confirm -->|Publishes event after commit| Events

    classDef interaction fill:#e8f1ff,stroke:#3766a0,color:#132744,stroke-width:1.5px
    classDef service fill:#f0edff,stroke:#6553a3,color:#282047,stroke-width:1.5px
    classDef outcome fill:#e6f5ee,stroke:#36775a,color:#143729,stroke-width:1.5px
    class Browser,Cognito,Cart,Orders interaction
    class CloudFront,Agent,Confirm,Bedrock service
    class DB,Events outcome
```

The server publishes the confirmation event after the database commit. A confirmed deletion removes the order and restores stock in one transaction. [Architecture and stack boundaries](Architecture.md)

## Tech stack

| Layer | Technology | Role in QDF |
| --- | --- | --- |
| Web app | Next.js, React, TypeScript, Node.js 24 | Render the storefront and run authenticated server routes. |
| Hosting and edge | AWS Lambda, Lambda Web Adapter, Amazon CloudFront, Lambda@Edge | Run the web app, serve it over HTTPS, and sign requests to the Lambda origin. The edge stack supports optional AWS WAF. |
| Identity | Amazon Cognito, AWS Amplify | Handle managed sign-in and make the user session available to the web app. |
| AI agent | Amazon Bedrock Mantle Responses API, GPT OSS 120B | Interpret chat and request structured calls to storefront tools. The application owns the tools, authorization, and order writes. |
| Data | Amazon Aurora DSQL, Drizzle ORM | Store the catalog, drafts, orders, and inventory. Apply confirmation or deletion and its stock change together. |
| Events | AWS AppSync Events | Publish confirmation events to the signed-in shopper's channel. |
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

Open [localhost:3010](http://localhost:3010). Configure Cognito, the DSQL endpoint, and the AWS Region from the development stack. Keep `AMPLIFY_APP_ORIGIN` set to `http://localhost:3010` and register the local callbacks on the Cognito app client. Set the event endpoint for confirmation notifications. To enable storefront chat in development, set `STOREFRONT_MODEL_ID` and use AWS credentials with Bedrock invocation access in a Region where the model has usable quota. Keep local credentials and configuration out of Git. [Environment template](application/apps/webapp/.env.local.example) · [Database development and migrations](application/packages/db/README.md)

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
| Application | The main stack runs the ARM64 image for application revision `7ac7caa`. Both CloudFormation stacks reported `UPDATE_COMPLETE`. |
| Local tests | The ARM64 production build and all 128 unit tests passed. Browser fixtures covered the four order stages, the checkout draft, and deletion. Transaction tests covered restoring stock once and rolling back incomplete deletions. |
| Live access | The revised sign-in page and Cognito link passed desktop and mobile checks. Health and anonymous access checks passed. Earlier releases verified two independent sign-ins, both storefront URLs, and the `/tasks` redirect. |
| Live checkout and saved orders | The owner opened the unpaid checkout draft for an existing saved order, reloaded it, returned to the receipt, and canceled a deletion prompt. The second account could open neither the receipt nor the draft. The live test made no application writes. |
| Prior cart and AppSync checks | Previous releases verified cart editing, translation, draft removal, and an AppSync `order.confirmed` event. CloudWatch audit readback for that acceptance run is pending `logs:FilterLogEvents` on the web Lambda log group. |

The repository’s harness runs read-only public checks when test credentials are absent. With the four `E2E_USER_A_EMAIL`, `E2E_USER_A_PASSWORD`, `E2E_USER_B_EMAIL`, and `E2E_USER_B_PASSWORD` variables set, it uses Playwright and Chromium to exercise the live flow and places one demo order. Use dedicated accounts. If a run fails after confirmation, check whether the order committed before retrying. [Verification harness](application/scripts/verify-live.py) · [Detailed rollout and test evidence](Progress.md)

## Repository map

| Path | Contents |
| --- | --- |
| [application/apps/webapp](application/apps/webapp) | Next.js storefront, Cognito integration, and authenticated routes |
| [application/apps/async-job](application/apps/async-job) | Retained background worker and job handlers from the starter kit |
| [application/packages/db](application/packages/db) | Drizzle schema, Aurora DSQL client, and migrations |
| [application/packages/event-utils](application/packages/event-utils) | AppSync event publishing |
| [application/scripts](application/scripts) | Release packaging, publishing, and live verification |
| [app.py](app.py), [main_stack.py](main_stack.py), [edge_stack.py](edge_stack.py) | Python CDK entry point and application stacks |

The application builds on the [AWS Samples serverless full-stack web app starter kit](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit). See the [application license](application/LICENSE).
