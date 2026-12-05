# QDF architecture

## Application

Quick & Dirty Fix is an AWS serverless storefront for ordering through natural-language chat. It runs in AWS account `797671033954`, with regional services in `us-east-1`. [Live storefront](https://dlvuix2knnkqk.cloudfront.net/) · [Implementation and release process](Implemention.md)

The public `/sign-in` page sends visitors to Cognito managed login. The recorded deployment offers email registration and Google sign-in. CDK supports Facebook through an optional provider setting.

## CloudFormation stacks

| Stack | Scope |
| --- | --- |
| `ConnectionTestStack` | Standalone, bootstrapless CDK stack with a Standard SSM string parameter at `/qdf-aws-workflows/connection-test/environment`. The default value is `demo` and `ParameterName` exposes the parameter name. |
| `ServerlessWebappMainStack`, foundation mode | Cognito user pool, public app client, managed-login domain and branding, AppSync Events API and namespace, two private ECR repositories, and a private, versioned S3 migration bucket. Outputs identify the user pool, user pool client, Cognito domain, event endpoint, and the three artifact destinations. |
| `ServerlessWebappEdgeStack` | `us-east-1` stack for the versioned Node.js 22 x86-64 Lambda@Edge payload hasher and the optional CloudFront-scope WAF web ACL. The recorded configuration enables the AWS Managed Known Bad Inputs rule group. |
| `ServerlessWebappMainStack`, full mode | Updates the foundation stack in place and adds Aurora DSQL, three Lambda functions, EventBridge Scheduler, a CloudFront distribution and private access-log bucket, and custom resources for the web origin and Cognito client. Consumes the signing function version and optional WAF ARN from the edge stack. |

The CDK entry point selects the mode from context and defines the stack dependency. [app.py](app.py) · [main_stack.py](main_stack.py) · [edge_stack.py](edge_stack.py) · [artifact_storage.py](artifact_storage.py)

## Request path

1. The browser connects over HTTPS to CloudFront, which uses Origin Access Control to invoke an IAM-authenticated Lambda function URL. Lambda@Edge supplies the request-body SHA-256 header and returns `413` when the edge body is truncated. CloudFront disables caching for dynamic routes and caches `/_next/static/*`.
2. The ARM64 web Lambda runs standalone Next.js through Lambda Web Adapter in response-streaming mode. Amplify handles the Cognito authorization-code flow. The application resolves its canonical origin from SSM. The Cognito app client accepts the CloudFront sign-in and sign-out callback URLs as well as local development callbacks.
3. Signed-in Next.js routes validate inputs and use the Cognito session's user ID for database operations. Drizzle and the Aurora DSQL PostgreSQL connector read drafts, orders, stock, and catalog data. The migration Lambda applies the versioned schema package. Web, worker, and migrator use IAM database authentication scoped to the application cluster.

The Cognito pool, Aurora DSQL cluster, ECR repositories, migration bucket, and Lambda@Edge versions have retention policies. The application uses the built-in DSQL administrator with an IAM grant restricted to its cluster. The stack retains the starter kit's task data and background Lambda. EventBridge Scheduler invokes the worker's `example` job at midnight UTC on the first day of each month. The regional Lambda log groups have one-week retention. [main_stack.py](main_stack.py) · [edge_stack.py](edge_stack.py) · [artifact_storage.py](artifact_storage.py)

## Storefront

The signed-in home opens the storefront with chat and a cart. `/storefront` also serves storefront and saved-order deep links. The interface shows four stages. Shoppers ask for items in chat, review the cart, confirm the order, and can open a checkout draft. Quantity edits replace the active draft after checking stock and pricing. Shoppers can remove a draft or display the catalog's Japanese product label in the cart.

The Next.js web Lambda runs a bounded, server-side tool loop using GPT OSS 120B through the Bedrock Mantle Responses API in `us-east-1`. QDF validates tool inputs, reads catalog and stock from Aurora DSQL, and derives user identity from the Cognito session. Confirmation consumes the draft, takes units out of inventory, and saves an unpaid demo order in one transaction. Repeating confirmation returns the saved receipt while the order exists. A receipt shows the stock level when that order was confirmed. Catalog lookup reports current availability.

Checkout displays the selected order from the signed-in shopper's saved receipts. It is a read-only review of the order ID, quantity, and total. The demo collects no payment and schedules no delivery. An explicit deletion removes the shopper's saved order, removes any draft retained by an older release, and restores stock in one DSQL transaction. Clearing a retained draft prevents a confirmation replay from recreating the deleted order.

The web execution role signs Mantle requests with SigV4 and receives `bedrock-mantle:CreateInference` on the regional default project, conditioned on the `openai.gpt-oss-120b` model. It also receives publish access to the existing AppSync Events API and `EVENT_HTTP_ENDPOINT` for signed server publishing. After the database transaction, the web server publishes an order confirmation to `/event-bus/user/<sub>/storefront`, where a client authenticated as the shopper can subscribe. The confirmation response supplies the visible receipt. The signed-in page can also reload it from the database.

The storefront runs in the full main stack and uses Cognito, Aurora DSQL, AppSync Events, and CloudFront. [Deploy and verify the storefront](Implemention.md)
