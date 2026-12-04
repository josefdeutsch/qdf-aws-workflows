# QDF architecture

## Baseline

Quick & Dirty Fix is an AWS serverless demo for personal tasks, background jobs, and real-time updates. Its recorded public origin is [dlvuix2knnkqk.cloudfront.net](https://dlvuix2knnkqk.cloudfront.net) in AWS account `797671033954`, with regional services in `us-east-1`. The material below describes the Python CDK working copy and prior deployment observations. See [Implemention.md](Implemention.md) for the application source and release process.

The public `/sign-in` page carries QDF branding and sends visitors to Cognito managed login. A signed-in user can create, edit, change the status of, delete, or translate their own tasks. Translation runs in the background and creates a second task. The recorded deployment offered email registration and Google sign-in. The CDK working copy also supports Facebook through an optional provider setting. The recorded deployment configuration leaves Facebook unset.

## CloudFormation stacks

| Stack | Scope |
| --- | --- |
| `ConnectionTestStack` | Standalone, bootstrapless CDK stack with a Standard SSM string parameter at `/qdf-aws-workflows/connection-test/environment`. The default value is `demo` and `ParameterName` exposes the parameter name. |
| `ServerlessWebappMainStack`, foundation mode | Cognito user pool, public app client, managed-login domain and branding, AppSync Events API and namespace, two private ECR repositories, and a private, versioned S3 migration bucket. Outputs identify the user pool, user pool client, Cognito domain, event endpoint, and the three artifact destinations. |
| `ServerlessWebappEdgeStack` | `us-east-1` stack for the versioned Node.js 22 x86-64 Lambda@Edge payload hasher and the optional CloudFront-scope WAF web ACL. The recorded configuration enables the AWS Managed Known Bad Inputs rule group. |
| `ServerlessWebappMainStack`, full mode | Updates the foundation stack in place and adds Aurora DSQL, three Lambda functions, EventBridge Scheduler, a CloudFront distribution and private access-log bucket, and custom resources for the web origin and Cognito client. Consumes the signing function version and optional WAF ARN from the edge stack. |

The CDK entry point selects the mode from context and defines the stack dependency. [app.py](app.py) · [main_stack.py](main_stack.py) · [edge_stack.py](edge_stack.py) · [artifact_storage.py](artifact_storage.py)

## Request and job paths

1. The browser connects over HTTPS to CloudFront, which uses Origin Access Control to invoke an IAM-authenticated Lambda function URL. Lambda@Edge supplies the request-body SHA-256 header and returns `413` when the edge body is truncated. CloudFront disables caching for dynamic routes and caches `/_next/static/*`.
2. The ARM64 web Lambda runs standalone Next.js through Lambda Web Adapter in response-streaming mode. Amplify handles the Cognito authorization-code flow. The application resolves its canonical origin from SSM. The Cognito app client accepts the CloudFront sign-in and sign-out callback URLs as well as local development callbacks.
3. Signed-in Next.js server actions validate their inputs and use the Cognito session's user ID for database operations. Drizzle and the Aurora DSQL PostgreSQL connector access the `User` and `TodoItem` tables. The migration Lambda applies the versioned schema package before the application functions are deployed. Web, worker, and migrator use IAM database authentication scoped to the application cluster.
4. The web Lambda sends an asynchronous invoke to the ARM64 worker Lambda. The worker validates the job payload, verifies task ownership, translates the title to Japanese with Amazon Translate, writes the translated task, and publishes completion to AppSync Events using IAM. The browser subscribes with Cognito authentication on `/event-bus/user/<sub>/jobs` and refreshes the task list when the event arrives. The namespace authorizes the user's own channels and the public channel prefix.
5. EventBridge Scheduler invokes the same worker at midnight UTC on the first day of each month. Its `example` job writes to the worker log. The three regional Lambda log groups have one-week retention.

The Cognito pool, Aurora DSQL cluster, ECR repositories, migration bucket, and Lambda@Edge versions have retention policies. The web Lambda can read the application origin parameter and invoke the worker. The worker can publish events and call Translate and Comprehend for language detection. The application code uses the built-in DSQL administrator with an IAM grant restricted to its cluster. [main_stack.py](main_stack.py) · [edge_stack.py](edge_stack.py) · [artifact_storage.py](artifact_storage.py)

## Storefront

The signed-in home route opens the storefront with chat and a cart. `/storefront` still serves storefront and saved-order deep links, and `/tasks` opens the task list. A shopper can request a draft in chat or add the demo product from the cart. Quantity edits replace the active draft after checking stock and pricing. Cart removal discards the draft, and the cart can show the catalog's Japanese label. Orders are demo records and carry no payment or fulfillment.

The Next.js web Lambda runs a bounded, server-side tool loop using GPT OSS 120B through the Bedrock Mantle Responses API in `us-east-1`. QDF validates tool inputs, reads catalog and stock from Aurora DSQL, and derives user identity from the Cognito session. Confirmation consumes the draft, updates inventory, and saves the order in one transaction. Repeating confirmation returns the saved receipt. Saved-order and draft lookups use the signed-in shopper's account. Product, stock, and order tables keep storefront writes separate from task data.

The web execution role signs Mantle requests with SigV4 and receives `bedrock-mantle:CreateInference` on the regional default project, conditioned on the `openai.gpt-oss-120b` model. It also receives publish access to the existing AppSync Events API and `EVENT_HTTP_ENDPOINT` for signed server publishing. After the database transaction, the web server publishes an order confirmation to `/event-bus/user/<sub>/storefront`, where a client authenticated as the shopper can subscribe. The confirmation response supplies the visible receipt. The signed-in page can also reload it from the database.

The storefront runs in the full main stack and uses the existing Cognito pool, Aurora DSQL cluster, AppSync Events API, CloudFront distribution, and background worker. [Deploy and verify the storefront](Implemention.md)
