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

## Target storefront agent

Run the chat route in the existing Next.js web Lambda. Use Amazon Bedrock Runtime Converse with OpenAI gpt-oss-120b, model ID `openai.gpt-oss-120b-1:0`, in `us-east-1`. Limit inference access to the configured model through the web Lambda role. Bound history size, message size, tool rounds, and model output. Each turn reports only stages the server actually performed. [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-oss-120b.html) · [Converse API](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html)

Both routes validate the Cognito server session and validate input with strict Zod schemas. The server takes ownership from the authenticated session on every call. Conversation text and prior browser-supplied assistant messages are untrusted input.

| Model tool | Strict input | Authority and result |
|---|---|---|
| `check_stock` | `{sku}` | Reads the configured demo product and reports current availability. |
| `get_store_policy` | `{topic}` | Reads the versioned demo shipping or returns policy. The answer can identify its topic and version. |
| `draft_order` | `{sku, quantity}` | Validates product and quantity, calculates pricing from the catalog, and persists an owner-scoped draft. Returns its preview. |
| `get_order_status` | `{orderId}` | Reads a committed order owned by the session user. Foreign and unknown order IDs have the same response. |

### HTTP contracts

| Route | Request | Success response |
|---|---|---|
| `POST /api/storefront/chat` | `{messages: [{role: 'user' \| 'assistant', content: string}]}` | `{answer, steps, draft?, requestId}` with optional `draft: {id, product, quantity, totalCents, currency}`. |
| `POST /api/storefront/confirm` | `{draftId}` | `{order: {id, product, quantity, totalCents, currency, stockRemaining}, requestId}`. |

Errors return `{error, requestId}` with an appropriate HTTP status. The interface renders the draft from structured server data. The confirmation route is called by the shopper's explicit button action and sits outside the model's tool list.

### Order confirmation and events

Confirmation uses the persisted draft for the current user as its input. Use the draft ID as the order's stable identity so a repeat request returns the same committed order. In one Aurora DSQL transaction, verify ownership, check for an existing order, conditionally decrement stock only when enough remains, and insert the confirmed order. The stock update and order insert commit together or roll back together. A bounded retry for transaction conflicts uses the same draft ID and checks for a committed result again.

Publish a minimal order update to the user's AppSync Events channel after commit. A retry or duplicate notification carries the same order ID. The database is the source of order status, so an AppSync failure is logged and a committed order remains successful.

Record a request ID for each route and log bounded diagnostics such as operation, outcome, duration, and notification failure. Keep raw conversation text, credentials, personal data, and full tool payloads out of logs. Use the request ID to correlate errors across the UI and CloudWatch.
