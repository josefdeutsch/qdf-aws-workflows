# Progress

## Baseline verified on December 2, 2026

GitHub `main` was at `9a4efa9`. The workspace also held deployment changes for public email registration, optional social identity providers, and shared worker concurrency. The application source was in a separate AWS Samples starter-kit checkout at `a5bcb05` with QDF branding edits.

- Verified the AWS deployment identity and read both application stacks in N. Virginia using the CDK deployment role. `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE`.
- Verified the live main template against the recorded release. It uses Aurora DSQL, a worker that draws from shared Lambda concurrency, the database migration function, and Cognito configuration with Google federation.
- Verified that CloudFront returned HTTP 200 from `/api/health`, redirected anonymous visitors to the branded sign-in page, served all three brand images, and sent the Cognito flow back to the CloudFront callback.

At this baseline, the confirmed production behavior was the QDF task and background job demo. [Live QDF demo](https://dlvuix2knnkqk.cloudfront.net)

## Storefront rollout

| Milestone | Evidence to record |
| --- | --- |
| Baseline | GitHub commit, live stack status, public health, and Cognito redirect |
| Infrastructure | Reviewed main and edge stack diffs, existing artifact pins, and CloudFormation result |
| Application | Committed source, migration object version, web image digest, and live release |
| Acceptance | Real model response, explicit order confirmation, persisted order ID and stock, duplicate confirmation, out-of-stock handling, and cross-account isolation |

Target acceptance starts with a signed-in customer asking “Order two orange bike lights.” The customer sees the computed quantity and total, confirms the draft, and then sees the persisted order ID and remaining stock. A repeat confirmation returns the same order ID. Record checks that require production credentials separately from checks completed against local test fixtures.

### Infrastructure deployed on December 2, 2026

The `qdf-storefront-infrastructure` CloudFormation change set updated the web Lambda environment and inline role policy in place, using the existing web and worker image digests and migration version. The role grants `bedrock:InvokeModel` on the selected foundation model and AppSync publishing on the existing events API. The deployed main template matched the reviewed candidate and reported `UPDATE_COMPLETE`. The edge template matched its live baseline and its stack reported `UPDATE_COMPLETE`.

### Application deployed on December 2, 2026

The deployed application revision is `978445b2f643c5506b0cbaa16a2429729accbae3` on `main`. The ARM64 web image manifest digest is `sha256:5f7fe55632a14c17d3a294b96a4ea5f134ce6c94c87283737da9a212388abbbf`. The migration ZIP is pinned to S3 version `BmN_dqPFw80TXq5h3YzfBq0bwy0LiVpd` at the existing migration key. Both artifact references were verified after publication. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/978445b2f643c5506b0cbaa16a2429729accbae3)

The `qdf-storefront-application` change set brought `ServerlessWebappMainStack` to `UPDATE_COMPLETE` in account `797671033954`, `us-east-1`. The web function updated in place. CloudFormation created migrator Lambda version `2` and recorded the synchronous `ApplyDatabaseMigrations` trigger as `UPDATE_COMPLETE` at `03:17:05 UTC`. Both live templates matched the reviewed synthesis. `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE` with an empty diff.

| Check | Result |
| --- | --- |
| Live CloudFront health, sign-in page assets, and Cognito redirect | Passed. `/api/health` returned HTTP 200. Cognito's redirect URI pointed to the existing CloudFront callback. |
| Live access control at the public boundary | Passed. Anonymous `/storefront` redirected to sign-in. Both storefront POST routes returned HTTP 401. |
| Local application and migration tests | Passed. 34 web and 78 database unit tests, TypeScript checks, an ARM64 production build, and a PostgreSQL-compatible migration smoke test. |
| Local storefront behavior | Passed with test fixtures. Browser checks exercised the confirmation UI and receipt. Transaction tests covered stock conflicts, replay, rollback, and account isolation. |
| Signed-in production acceptance | Pending. Cognito denied `AdminCreateUser` for `codex-cdk-deploy`, and two dedicated test account credentials were unavailable. Live Bedrock invocation, the order and stock change, replay, out-of-stock handling, account isolation, and AppSync delivery remain unverified. |
| Production CloudWatch readback | Pending. The deployment identity and role were denied `logs:FilterLogEvents` on the web Lambda log group. |

The verification harness places one demo order when supplied with two dedicated Cognito test accounts. [Live storefront](https://dlvuix2knnkqk.cloudfront.net/storefront) · [Verification harness](application/scripts/verify-live.py)

### Live acceptance follow-up on December 2, 2026

The latest published QDF Cloud environment had nonempty bindings for all four `E2E_USER_*` variables. Both dedicated Cognito accounts signed in and opened the live storefront in independent browser contexts. CloudFront health, the anonymous sign-in redirect, and anonymous denial on both storefront POST routes passed. Both accounts received identical HTTP 404 responses for the same nonexistent draft ID.

The browser harness submitted “Order two orange bike lights” and received HTTP 503 before it reached confirmation. A follow-up request reproduced the 503 with the application message “The store assistant is temporarily unavailable.” An oversized quantity request received the same 503. The deployed code returns this message when the Bedrock Converse call throws before a draft is ready. Correlate requests `863aa1f9-f7b4-4e18-ab26-f4d31878fd2a` and `977367c9-22a0-45e3-8345-d5933c7d2cdc` with the web Lambda audit log. No valid draft was submitted to confirmation and no demo order was created by verification. Draft review, confirmation, the saved ID and stock decrement, replay, out-of-stock behavior, and isolation of a real draft or order remain pending.

The CDK deployment role confirmed both CloudFormation stacks still reported `UPDATE_COMPLETE`. The processed main template retained the image digest and migration object version recorded for application revision `978445b2f643c5506b0cbaa16a2429729accbae3`. CloudFormation still showed the migration trigger completion at 03:17:05 UTC. The main template grants the web role both `bedrock:InvokeModel` on GPT OSS 120B and `appsync:EventPublish` on the event API's channel namespaces.

| Pending check | Access or evidence needed |
| --- | --- |
| Bedrock Converse diagnosis | The IAM user and CDK deployment role were denied `bedrock:InvokeModel` on `arn:aws:bedrock:us-east-1::foundation-model/openai.gpt-oss-120b-1:0`. Run the storefront Converse payload with a diagnostic identity allowed that action, or provide the upstream Bedrock exception class and service request ID from the Lambda execution context. The app records the generic `invoke_failed` outcome. |
| CloudWatch audit readback | Grant `logs:FilterLogEvents` on `/aws/lambda/ServerlessWebappMainStack-NextJsWebApplication2E42-zFQSQJxjwq31` to the verification identity, or provide filtered events for the two request IDs above. Both existing identities were denied. |
| AppSync delivery | The Cloud proxy returned HTTP 403 to a CONNECT probe for `olornnq4ifd37dobwk655tcvke.appsync-realtime-api.us-east-1.amazonaws.com`. Verify with a browser network path that permits WebSocket access to that endpoint, establish the owner's subscription before confirmation, and match the received event to the saved order ID. Both existing AWS identities were also denied `appsync:GetApi` for this API. |

The browser harness now sends authenticated API probes from the signed-in page, using Chromium's Cloud proxy route. No application deployment was made during this follow-up.

### Bedrock diagnostic follow-up

Two read-only authenticated prompts reproduced the storefront HTTP 503 in about one second, including a greeting with no order request. The application returned request IDs `b1e454e6-4dfd-4668-940a-b005a8c5a336` and `03ab28ad-ecaa-46cc-9d8b-a9b8f4c09b0b`. AWS documents that the deployed model ID supports Converse in N. Virginia and that GPT OSS 120B does not require Marketplace subscription. [Model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-oss-120b.html) · [Model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access-product-ids.html)

A reviewed change set contained only two additions: a temporary Bedrock probe Lambda using the existing web execution role and a custom resource to return its diagnostic result. CloudFormation created the probe but denied its execution role `lambda:InvokeFunction` on `arn:aws:lambda:us-east-1:797671033954:function:ServerlessWebappMainStack-QdfTemporaryBedrockProbe-*`. CloudFormation rolled back and deleted the probe. The main stack reported `UPDATE_ROLLBACK_COMPLETE`, its active template matched the pre-diagnostic template, the edge stack reported `UPDATE_COMPLETE`, and the CloudFront health endpoint returned `ok`.

The Bedrock exception remains unknown. To rerun the probe under the storefront role, the AWS administrator can grant the CloudFormation execution role `cdk-hnb659fds-cfn-exec-role-797671033954-us-east-1` the scoped Lambda invoke action above. Alternatively, supply a diagnostic identity with `bedrock:InvokeModel` and `bedrock:GetFoundationModelAvailability` on `arn:aws:bedrock:us-east-1::foundation-model/openai.gpt-oss-120b-1:0`. The app deployment and order data were untouched by this follow-up.

### Bedrock probe result after the temporary IAM grant

The probe ran under the storefront Lambda execution role. In AWS account `797671033954` and Region `us-east-1`, both a plain Converse request and a Converse request with a stock-check tool returned `ThrottlingException: Too many tokens, please wait before trying again` for `openai.gpt-oss-120b-1:0`. Lowering the maximum output from 1,100 to 64 tokens produced the same error. Bedrock request IDs for the 64-token calls were `2e5fd72a-2709-4507-8e01-c51763806795` (plain) and `1a359c58-5538-40a5-b2f6-83b809026612` (with tool).

The deployment user and CDK deployment role were denied `servicequotas:GetServiceQuota` for the model's on-demand token quota. An AWS administrator can check the applied value in N. Virginia with `aws service-quotas get-service-quota --service-code bedrock --quota-code L-9DC5F595 --region us-east-1`. If the applied quota appears adequate, AWS Support can use the Bedrock request IDs to investigate the throttling. [Bedrock quotas](https://docs.aws.amazon.com/general/latest/gr/bedrock.html) · [AWS throttling guidance](https://www.repost.aws/knowledge-center/bedrock-throttling-error)

All 34 local web unit tests passed. No storefront application revision or order data changed. Live order acceptance, AppSync delivery, and CloudWatch audit readback remain pending.

CloudFormation removed the two temporary probe resources. Both stacks reported `UPDATE_COMPLETE`, and the active main template matched the pre-probe template. The live health, anonymous sign-in redirect, and anonymous API denial checks passed after cleanup. The administrator can remove the temporary `QdfTemporaryBedrockProbeInvoke` IAM policy.

### Applied Bedrock quota confirmed

An AWS administrator queried quota `L-9DC5F595` in account `797671033954`, Region `us-east-1`. Service Quotas returned an applied value of `0` tokens per minute and `Adjustable: false` for on-demand inference on OpenAI GPT OSS 120B. The zero quota explains the throttling observed under the storefront Lambda role. Continuing with the configured model requires AWS Support to enable nonzero on-demand capacity. Include the Bedrock request IDs from the probe in the support case. [AWS quota increase guidance](https://docs.aws.amazon.com/general/latest/gr/bedrock.html)

### Framework completion and live acceptance status

The storefront framework is implemented and deployed at application revision `978445b2f643c5506b0cbaa16a2429729accbae3`. It includes authenticated chat, server-side draft creation, explicit order review and confirmation, transactional order and inventory updates, confirmation replay protection, account-scoped lookups, and AppSync publishing after commit. A fresh local run passed all 34 web and 78 database unit tests. Live CloudFront health, the sign-in redirect, and anonymous API denial also passed.

The active main stack template matches the verified application deployment. The main stack reports `UPDATE_ROLLBACK_COMPLETE` after the temporary alternate-model probe rolled back, and the edge stack reports `UPDATE_COMPLETE`. The GPT OSS 20B application change set was reviewed and left unexecuted.

Live model-backed acceptance remains pending. The configured GPT OSS 120B model is throttled because the applied quota is zero in `us-east-1`. The live order flow and AppSync delivery for a committed order depend on a successful model response. CloudWatch audit readback also remains pending because the verification identity lacks log read access. This status update changes documentation only.

### Live retest after invoice payment on December 3, 2026

After the account holder reported that payment cleared, CloudFront health, the sign-in redirect, and anonymous storefront API denial passed. An authenticated shipping-policy prompt still returned HTTP 503 with “The store assistant is temporarily unavailable” (request `48a2430b-2d12-4684-9d78-dc487bd51730`). The live harness signed in both test accounts and reached the bike-light drafting step, which also returned HTTP 503 (request `bdb0998a-d1d0-4759-9f68-9e45a321e6ec`). No confirmation was submitted and no demo order was created.

The storefront response does not expose the upstream exception. Both available identities were denied direct Bedrock Converse and `servicequotas:GetServiceQuota`, and the CDK deployment role was denied `logs:FilterLogEvents`. The current applied quota and exact upstream exception after payment therefore remain unverified. The main stack reported `UPDATE_ROLLBACK_COMPLETE` and the edge stack reported `UPDATE_COMPLETE`. Live order acceptance and AppSync delivery remain pending.

### CDK Bedrock configuration rollback and restore

After the account holder confirmed payment had cleared, the main and edge templates were synthesized from CDK using the live artifact pins. The main stack was updated in two reviewed change sets. The first removed the web Lambda's `STOREFRONT_MODEL_ID` and its model-specific `bedrock:InvokeModel` grant. The second restored both for `openai.gpt-oss-120b-1:0` in `us-east-1`. Both updates reached `UPDATE_COMPLETE`, and the restored main template matched the original. The edge template matched its live baseline. The deployment reused the pinned images and migration artifact. A separate local production build and all 112 unit tests passed.

After restoration, the live health and anonymous access checks passed. A signed-in, read-only shipping-policy prompt still returned HTTP 503 (request `ceff5784-3e2f-4a00-a6ba-d6bb44dc5a62`). No order was submitted. Recreating the application's Bedrock settings did not resolve the live failure. The upstream error and current applied quota were unavailable to the verification identity.

### Post-payment Bedrock throttling confirmed directly

With the scoped diagnostic IAM grants in place, `codex-cdk-deploy` read the current applied value of quota `L-9DC5F595` in `us-east-1`. It was still `0` tokens per minute and `Adjustable: false`. A direct Bedrock Converse call to `openai.gpt-oss-120b-1:0` with the prompt “Reply OK” and a 64-token output limit returned `ThrottlingException: Too many tokens, please wait before trying again` (Bedrock request ID `ed7cfdf1-7b0d-4913-a6f9-b0511bd88b79`). Live order testing remains blocked before draft creation. The quota response does not identify why the applied value is zero.

### Claude Opus 5 EU deployment

Application revision `3960054` is deployed with Bedrock Runtime Converse targeting `eu.anthropic.claude-opus-5` from `eu-central-1`. AWS lists this as a geographic inference profile. The web role can invoke only that profile and the matching Claude foundation model in its six documented destination Regions. The rest of the application stays in `us-east-1`. Converse retains an explicit `maxTokens: 1100` and omits the GPT OSS reasoning option for Claude. [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5.html)

The ARM64 production build and 113 unit tests passed. The main stack reached `UPDATE_COMPLETE` and the active template matched the reviewed deployment with web image digest `sha256:0dc54ce5db912fc2347bd0372fa9f001ab30daa212691c91934eea162c07066f`. An intermediate image used the AppSync API ID in place of its DNS prefix. The final image uses the actual `EventHttpEndpoint` stack output, and a connectivity probe to its real-time hostname reached AppSync. The worker and migration artifacts were reused.

The final image passed CloudFront health, sign-in redirection, and anonymous API denial. A signed-in, read-only shipping-policy prompt still returned HTTP 503 (request `78647921-dde1-4765-8237-94d9de4c98ac`). No order was submitted. The deployment identity's earlier diagnostic policy covers GPT OSS only. AWS denied its direct Claude Converse request and the applied quota lookup for `L-99296DCD` in Frankfurt. An authorized first invocation of the Claude profile can verify Marketplace model access, the applied quota, and the exact upstream exception.

### Amazon Nova Lite deployment

The account holder's direct Claude Opus 5 test returned an account-level model availability denial. At the account holder's request, CDK switched the storefront to `amazon.nova-lite-v1:0` in `us-east-1` and scoped the web role's Bedrock invocation permission to that foundation model. The reviewed environment and IAM changes reached `UPDATE_COMPLETE`, and the active template matches the reviewed deployment. The same application revision, pinned artifacts, and edge template were reused. All 113 web and database unit tests passed.

The live health, sign-in redirection, and anonymous API denial checks passed. A signed-in, read-only shipping-policy prompt still returned HTTP 503 (request `3670f6e3-5868-4ead-8717-1e18ab9736af`). No order was placed. The diagnostic identity was denied direct `bedrock:InvokeModel` on `arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-lite-v1:0`, so the underlying Nova error remains unverified.

### Bedrock Quickstart walkthrough

We are following the AWS Quickstart one checkpoint at a time in the existing AWS account `797671033954`. The app uses the `bedrock-runtime` endpoint and the Converse API. QDF remains configured for `amazon.nova-lite-v1:0` in `us-east-1`. No model or deployment changes were made for this checkpoint. [AWS Bedrock Quickstart](https://docs.aws.amazon.com/bedrock/latest/userguide/getting-started.html)

| Direct test | Result already observed |
| --- | --- |
| GPT OSS 120B in `us-east-1` | `ThrottlingException`. The applied model quota was 0 tokens per minute after payment. |
| Claude Opus 5 EU profile from `eu-central-1` | `AccessDeniedException`. Bedrock said the model was unavailable for this account. |
| Nova Lite in `us-east-1` | `ThrottlingException: Too many tokens per day`. The account holder's Service Quotas output showed 0 tokens per day for Nova Lite and 150,000,000 for the region's shared daily quota. |

**Authentication checkpoint:** Earlier CloudShell requests reached Bedrock through AWS IAM credentials and returned model-specific errors. QDF uses its Lambda execution role. The walkthrough continues with those existing identities. [AWS Bedrock Quickstart](https://docs.aws.amazon.com/bedrock/latest/userguide/getting-started.html)

**Model selection checkpoint:** The existing `codex-cdk-deploy` identity was denied `servicequotas:ListServiceQuotas` in `us-east-1`. The next read-only check is to compare applied per-minute and daily token quotas for Amazon Nova Micro, Amazon Nova Pro, and OpenAI GPT OSS 20B in the account holder's CloudShell session. A direct Converse response will confirm a candidate before any storefront change.

**AWS Samples reference:** The beginner Converse example calls `bedrock-runtime` in `us-east-1` with `us.amazon.nova-lite-v1:0`, `temperature: 0.7`, and `maxTokens: 2000`. It uses the US inference profile. QDF's earlier Nova Lite test used the direct foundation model ID `amazon.nova-lite-v1:0`. The AWS Samples Lambda/CDK Converse example grants `bedrock:InvokeModel` on its exact model ARNs and invokes Bedrock from a Lambda handler. These are source-code references. No new model invocation or deployment was made for this comparison. [Python starter](https://github.com/aws-samples/sample-amazon-bedrock-for-beginners/blob/main/bedrock-examples/converse_api.py) · [Lambda/CDK example](https://github.com/aws-samples/sample-bedrock-converse-api)

**AWS Samples execution:** Ran the unmodified `converse_api.py` from AWS Samples revision `94ace392fb015997d01dcfec7fa6f2ea9eb9264a` with its standard serverless-computing prompt and Nova Lite US inference profile in `us-east-1`. STS confirmed account `797671033954`. Both the deployment user and the existing CDK deployment role received `AccessDeniedException` for `bedrock:InvokeModel` on `arn:aws:bedrock:us-east-1:797671033954:inference-profile/us.amazon.nova-lite-v1:0`. The requests stopped at authorization, so this test does not establish profile capacity. The storefront configuration remains as deployed. [Pinned AWS starter source](https://github.com/aws-samples/sample-amazon-bedrock-for-beginners/blob/94ace392fb015997d01dcfec7fa6f2ea9eb9264a/bedrock-examples/converse_api.py)

**AWS Samples retry after the IAM grant:** The same unmodified starter ran as `codex-cdk-deploy` against `us.amazon.nova-lite-v1:0` from `us-east-1`. The previous IAM denial cleared. Bedrock returned `ThrottlingException: Too many tokens per day, please wait before trying again.` The US profile therefore reproduced the same daily throttling message as the earlier direct Nova Lite call. The test did not return a model response, and no deployment changes were made.

**AWS Console Playground reproduction:** The account holder tested Nova 2 Lite with the Global routing option and shared screenshots of Chat and Single prompt. The Playground displayed `ThrottlingException: Too many tokens per day, please wait before trying again` without involving QDF. Screenshots show the console region selector in N. Virginia and Stockholm, but both visible URLs retain a `us-east-1` profile ARN prefix. The screenshots do not prove an independent Stockholm source-region invocation. Nova 2 Lite Global has a separate daily quota from the original Nova Lite quota previously confirmed at zero. The deployment identity was denied reads of the applicable Nova 2 Lite Global and shared daily quota rows in both Regions, so the exact applied limit for this test remains unverified. AWS documents a support case for non-adjustable quota requests. [Nova 2 Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html) · [Bedrock quotas](https://docs.aws.amazon.com/general/latest/gr/bedrock.html) · [AWS quota case instructions](https://docs.aws.amazon.com/awssupport/latest/user/create-service-quota-increase.html)
