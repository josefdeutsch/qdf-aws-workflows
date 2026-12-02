# QDF automation baseline

The current QDF task application has a deterministic background worker. It has no chat interface, language-model agent, model-selected tools, storefront, inventory, or order workflow.

## Runtime and job types

The web app sends a validated job payload to the worker Lambda using asynchronous Lambda invocation. The worker dispatches on the payload's `type`. A translation request carries the task ID and the user identity taken from the authenticated server session. The worker looks up the task using both values. [Web job submission](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/webapp/src/lib/jobs.ts) · [Worker handler](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/async-job/src/handler.ts)

| Job type | Runtime behavior |
|---|---|
| `translate` | Looks up the user's task, calls Amazon Translate with automatic source language detection and Japanese as the target language, then stores a separate translated task with the original status. The worker publishes a completion event to the user's AppSync channel. |
| `example` | Records that the sample job was processed. An EventBridge Scheduler rule invokes it on the first day of each month at midnight UTC. |

The worker's execution role can publish AppSync events and call Amazon Translate and Amazon Comprehend language detection. Lambda log groups retain logs for seven days in the current CDK source. CloudFront access logs go to a private S3 bucket. [Translation job](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/async-job/src/jobs/translate.ts) · [QDF runtime configuration](main_stack.py)

## Access boundaries

The web server validates the user session and supplies the Cognito subject to task actions. The worker receives jobs through IAM-authorized Lambda invocation. It signs AppSync publish requests with its AWS role. The browser subscribes with its Cognito session, and the AppSync namespace checks the user channel against that session's subject. [Application session handling](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/apps/webapp/src/lib/auth.ts) · [Event publisher](https://github.com/aws-samples/serverless-full-stack-webapp-starter-kit/blob/a5bcb05a7316c6efb1c8b14b700aef4e7c50d4e1/packages/event-utils/src/send-event.ts) · [QDF permissions](main_stack.py)

This baseline describes the QDF CDK worktree and the local starter-kit application source at upstream commit `a5bcb05`. [Application baseline](Specification.md)
