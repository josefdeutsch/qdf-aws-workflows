# QDF application baseline

## What users can do

QDF is a signed-in serverless task demo. The public sign-in page explains the demo and sends users to Cognito managed login. The signed-in page lists the current user's tasks in Pending and Completed groups. A task has a title, description, owner, status, and creation and update timestamps.

| Action | Current behavior |
|---|---|
| Create a task | Saves a title and description with the current user as owner and a status of `PENDING`. |
| View tasks | Reads the signed-in user's tasks, newest first. |
| Edit a task | Updates the title, description, and status of a task owned by the signed-in user. |
| Mark complete or reopen | Changes the task's status between `PENDING` and `COMPLETED`. |
| Delete a task | Removes the signed-in user's selected task. |
| Translate a task | Starts a background job that translates its title into Japanese and creates a separate task with the result. |
| Sign out | Ends the application sign-in session through the Cognito sign-out route. |

The server derives ownership from the authenticated session. Browser subscriptions use Cognito authorization. The AppSync namespace permits authenticated public subscriptions and scopes user channels to the subscriber's own Cognito subject. [Starter-kit application source](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/tree/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/webapp/src) · [QDF AppSync configuration](main_stack.py)

## Application and infrastructure

CloudFront routes dynamic requests to the Next.js web Lambda through an IAM-authenticated function URL. The web and background worker are separate ARM64 container images. A Node.js migration Lambda applies database migrations from a versioned S3 artifact before the web and worker functions deploy. Aurora DSQL stores users and tasks. AppSync Events sends background-job updates to the browser. The application checkout uses Node.js 24, Next.js 16.4.6, React 19.3.1, TypeScript 5.9.3, AWS Amplify, and Drizzle. [QDF main stack](main_stack.py) · [Starter-kit dependency lockfile](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/pnpm-lock.yaml)

| Stack | Current role |
|---|---|
| `ConnectionTestStack` | Tests CloudFormation connectivity with a single SSM parameter. CDK selects it when no deployment configuration is supplied. |
| `CDKToolkit` | Supplies the CDK bootstrap resources used to publish artifacts and deploy application stacks. |
| `ServerlessWebappMainStack` | Defines the regional application. Foundation mode creates Cognito, AppSync Events, and artifact storage. Full mode adds the deployed application runtime. |
| `ServerlessWebappEdgeStack` | Supplies the CloudFront request-signing Lambda@Edge version and optional AWS WAF web ACL. |

## Baseline evidence

The latest recorded CloudFormation check in `us-east-1` returned `UPDATE_COMPLETE` for `ServerlessWebappMainStack`. That check verified that Cognito, AppSync, Lambda, Aurora DSQL, and CloudFront resources were present.

The Python CDK repository is at `9a4efa9` with local infrastructure edits. Its full deployment configuration references separately built images and a migration ZIP. The local application checkout is based on upstream starter-kit commit `a5bcb05` and includes QDF branding edits. The current CDK worktree enables email registration and supports optional Google or Facebook identity provider configuration. Source features and dependency versions describe the respective working copies. [QDF release inputs](README.md) · [Deployment configuration](deployment_config.py)

## Target storefront specification

The storefront demonstrates how a signed-in shopper can check stock, ask about shipping or returns, preview an order, explicitly confirm it, and later look up its status. The demonstration uses fictional products, inventory, and store policies. A confirmed order represents a demo record and inventory change.

| Step | Expected behavior |
|---|---|
| Ask | The shopper asks about a product, a policy, or an order. The reply uses application records and shows which checks actually ran for that turn. |
| Review | The shopper requests an order draft and sees the product, quantity, total, and currency. Aurora DSQL stores the draft under the current user without reserving inventory. |
| Confirm | The shopper selects **Confirm Order** on the draft. The server verifies ownership and checks current inventory. It records the order and adjusts inventory in one transaction. |
| Follow up | The shopper can ask for the status of an order they own. The UI displays the committed order immediately and can receive a post-commit AppSync update on the shopper's channel. |

Use the local QDF mark and brand fonts. Space Grotesk is the display typeface and DM Sans is the body typeface. Use ink `#111111`, orange `#FF5C00`, warm paper `#FAFAF6`, and rule gray `#C9C9C2`. Keep the progress strip with the current answer. Progress states represent actual completed checks, with confirmation as a separate user action.

### Acceptance

- Signed-out chat and confirmation requests return `401`. The shopper can review and confirm only their own drafts and look up only their own orders.
- Stock and policy replies reflect their application sources. A drafted quantity and total come from the server. An unavailable or foreign order returns the same result as an unknown order.
- Creating or reviewing a draft leaves stock intact. Explicit confirmation creates exactly one order and decrements stock once, including under repeated or concurrent requests for the same draft. Competing drafts cannot sell more stock than is available.
- The displayed order survives refresh and AppSync publication errors. A failed transaction produces no order notification.
- The storefront reads and works on desktop and mobile, and the existing task workflow remains accessible.

The AWS Retail Agent sample supplies the retail interaction reference. Kingfisher supplies a reference for showing tool stages. [AWS Retail Agent at `40a4cec`](https://github.com/aws-samples/agentsforbedrock-retailagent/tree/40a4cec573a3ecbc369f81083e788aedc2301295) · [Kingfisher at `cebff12`](https://github.com/aws-samples/sample-kingfisher/tree/cebff12ea7c0bf56267473daf604a8d270208caf)
