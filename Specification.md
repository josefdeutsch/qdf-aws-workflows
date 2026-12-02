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
