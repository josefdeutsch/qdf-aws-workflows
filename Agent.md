# QDF storefront agent

## Runtime and access

The Next.js web Lambda runs the chat route using the Bedrock Mantle Responses API with GPT OSS 120B, model ID `openai.gpt-oss-120b`, in `us-east-1`. The Lambda execution role signs the request and limits inference access to that model. The route bounds history size, message size, tool rounds, and model output. Each turn reports only stages the server performed. [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-oss-120b.html) · [Responses API](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-responses-api.html)

Chat, cart, and confirmation routes check request origin and the Cognito server session and validate input with strict Zod schemas. The authenticated session supplies the user's identity on every call. Conversation text and prior browser-supplied assistant messages are untrusted input.

| Model tool | Strict input | Authority and result |
|---|---|---|
| `check_stock` | `{sku}` | Reads the configured demo product and reports current availability. |
| `get_store_policy` | `{topic}` | Reads the versioned demo shipping or returns policy. The answer can identify its topic and version. |
| `draft_order` | `{sku, quantity}` | Validates product and quantity, calculates pricing from the catalog, and persists an owner-scoped draft. Returns its preview. |
| `get_order_status` | `{orderId}` | Reads a committed order owned by the session user. Foreign and unknown order IDs have the same response. |

## HTTP contracts

| Route | Request | Success response |
|---|---|---|
| `POST /api/storefront/chat` | `{messages: [{role: 'user' \| 'assistant', content: string}]}` | `{answer, steps, draft?, requestId}` with optional `draft: {id, sku, product, quantity, totalCents, currency}`. |
| `POST /api/storefront/cart` | `{action: 'edit', draftId, quantity}` or `{action: 'remove', draftId}` | `{draft, requestId}` with the replacement draft after editing or `draft: null` after removal. The route also accepts `{action: 'add', quantity}` from older clients. |
| `POST /api/storefront/confirm` | `{draftId}` | `{order: {id, product, quantity, totalCents, currency, stockRemaining}, requestId}`. |

Errors return `{error, requestId}` with an appropriate HTTP status. Chat prepares the draft and the cart renders the structured result. The shopper uses **Confirm Order** to call the confirmation route directly.

## Order confirmation and events

Confirmation uses the persisted draft for the current user as its input. In one Aurora DSQL transaction, the route checks for an existing owned order, consumes the owned draft, decrements stock when enough remains, and inserts the order using the draft's ID. A repeat request returns the existing order. A bounded retry for transaction conflicts uses the same draft ID and checks for a committed result again.

After commit, the web Lambda publishes an order update to the user's AppSync Events channel. A client authenticated with Cognito can subscribe to its own channel. The database is the source of order status, so an AppSync failure is logged and a committed order remains successful.

Record a request ID for each route and log bounded diagnostics such as operation, outcome, duration, and notification failure. Keep raw conversation text, credentials, personal data, and full tool payloads out of logs. Use the request ID to correlate errors across the UI and CloudWatch.
