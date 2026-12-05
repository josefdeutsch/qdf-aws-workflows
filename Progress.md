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

## Bedrock Mantle storefront release, December 4, 2026

Application revision `761de392c0c8de1586cff707d66ebf1622a87c22` is deployed in AWS account `797671033954`, `us-east-1`, with GPT OSS 120B (`openai.gpt-oss-120b`) through the Bedrock Mantle Responses API. The web Lambda signs requests with its execution role, which can run that model on the regional default project. CloudFormation change set `qdf-mantle-24676889ae59` changed the web image, environment, and inference policy. The final main template matched the reviewed template, and both `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE`. The edge template matched its original snapshot. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/761de392c0c8de1586cff707d66ebf1622a87c22)

The published single-platform ARM64 web image digest is `sha256:3e9f840febdd7e859e23ed924b245d15ccab615c73bf5c972c925505b19d02fe`. The release kept worker digest `sha256:19411c53436f018e86f279cf4201d9643be374143eadde1495708f6ee8a80ebd` and migration object version `BmN_dqPFw80TXq5h3YzfBq0bwy0LiVpd`. All 115 web and database unit tests, the production build and TypeScript check, and targeted formatting and syntax lint passed. The repository's type-aware lint tool stopped on `no-generated-empty-object-type`. The targeted syntax lint used the existing rule configuration with type-aware mode off.

All four `E2E_USER_*` variables were available. The acceptance run used the repository's Chromium sign-in and request helpers with a private checkpoint to track the first draft ID. It verified that ID in the owner's saved receipt before replaying confirmation. Independent DSQL enumeration was unavailable from the Cloud environment over port 5432. The preceding rollout recorded zero valid confirmations, and this run created one demo order.

| Live check | Result |
| --- | --- |
| Public access and sign-in | CloudFront health, anonymous redirection and API denial, and two independent Cognito sign-ins passed. |
| Draft review | The browser requested two orange bike lights. The draft showed quantity two and USD 48.00 with a **Confirm Order** action. Chat request `eebb06e4-4811-446e-aae8-b7f11e882e95`. |
| Confirmation and persisted stock | The browser displayed saved order `1cb5d0a4-e05c-4748-9c97-691d4a16fd7b`. Stock dropped from eight to six, and the owner could reload the same receipt. Confirmation request `79b65101-d586-4922-83bb-70b44665a617`. |
| Repeated confirmation and customer isolation | Replay returned the same order ID and stock. The other signed-in account received the same result for a foreign draft or order as for an unknown identifier. Replay request `6b88d67e-7b5f-4497-996a-30c71d9952bf`. |
| Out of stock | A request for seven lights returned no draft and explained that stock was insufficient. A separate catalog read confirmed six remained. Requests `e71e2bf3-71f1-4474-9d3b-d917001396ab` and `564f71a2-396b-4fca-9aae-74e004a18152`. The follow-up read the saved order and did not submit another confirmation. |
| AppSync delivery | An authenticated subscriber joined the shopper's storefront channel before confirmation and received `order.confirmed` with the saved order ID. The build used the live `EventHttpEndpoint` stack output. |
| CloudWatch audit | Pending access. AWS denied `logs:FilterLogEvents` to `codex-cdk-deploy` and the assumed CDK deploy role. The deploy role was also denied `logs:DescribeLogStreams` and `logs:StartQuery`. A verifier needs `logs:FilterLogEvents` on `arn:aws:logs:us-east-1:797671033954:log-group:/aws/lambda/ServerlessWebappMainStack-NextJsWebApplication2E42-zFQSQJxjwq31` to look up the request IDs above. |

## Storefront cart release, December 4, 2026

Application revision `4bd4ce47a8d53726188dcc72ca8f5dc2a5836a68` is live. After sign-in, `/` opens the storefront with chat, the cart, and saved receipts. `/storefront` still serves the same view and receipt links. The task list opens at `/tasks`. The production ARM64 build and 121 unit tests passed. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/4bd4ce47a8d53726188dcc72ca8f5dc2a5836a68)

CloudFormation change set `qdf-cart-ec41c9ff6203` pinned web image `sha256:3b1ac53e378f1fbea1ce1127ebf681da73d2fbd1f8d3e785a2be028fd3df878f`. The reviewed template changed only the web Lambda image property. The existing Mantle configuration, worker image, migration version, and edge template stayed pinned. Both stacks returned `UPDATE_COMPLETE` and matched the reviewed templates.

Live Chromium verification passed health and anonymous access checks, sign-in for two dedicated accounts, both storefront paths, and the Tasks page. Tests created temporary drafts through both the **Add orange bike light** button and chat. Editing raised the quote from $24 for one light to $48 for two. The revised draft survived reload, account B could neither view nor edit it, and removal cleared both draft URLs. The Japanese label toggled in the cart, and the cart opened and collapsed at a 390-pixel viewport. Live stock was four before and after each run. Both test sessions blocked checkout. The previous demo receipt was visible to its owner from Saved orders and the legacy URL and was unavailable to account B.

Manual add, edit, and remove requests were `a4d421fc-ec0d-409f-b0ed-9e1312755b66`, `1da21c78-7a02-4c38-ae35-751a0160bc35`, and `3e9f2fe5-af38-44b9-8db0-7bb8ffd4c97b`. The chat-drafted path used requests `a1e909a1-9015-455c-8ce5-9577ca1f1fc6`, `736c5fa5-2b46-414a-a947-a0b792bdc7c4`, and `e7a3f26b-9972-4f6c-a0e7-4290431db788`. [Open the live storefront](https://dlvuix2knnkqk.cloudfront.net/storefront)

## Storefront-only release, December 5, 2026

Application revision `28cfc695e4a0bb549cdb89816b2aa7d4e2ced80e` is live. It removes the cart's manual **Add orange bike light** button and the Tasks screen and navigation. The old `/tasks` URL redirects to the storefront. The release preserves stored task data and the background worker. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/28cfc695e4a0bb549cdb89816b2aa7d4e2ced80e)

CloudFormation change set `qdf-chat-only-f1cdec5e4a54` pinned web image `sha256:f566d3c4fd743707fbbc7edfc476dfe2f2884e40723d3ee256f262e5a8b530b9`. The reviewed template changed only the web image property. The ARM64 build and 121 unit tests passed, and both stacks reached `UPDATE_COMPLETE` with the reviewed templates.

Live Chromium verification confirmed that `/` and `/storefront` show chat and a cart with no direct Add button or Tasks entry. The old `/tasks` URL redirected successfully. Chat created a one-light draft, editing repriced two lights to $48.00, the Japanese label toggled, and removal cleared the revised draft. The draft survived reload before removal, the second account could neither see nor edit it, and the existing saved receipt remained available to its owner. The mobile cart opened and collapsed. The test blocked checkout and stock stayed at four. Chat, edit, and remove requests were `6e601882-8052-4b33-88ba-47a6b7094af0`, `fa116b94-7831-4304-a3de-a9383e7af7d9`, and `99922235-41f7-48eb-87ab-557054c84c99`. [Open the live storefront](https://dlvuix2knnkqk.cloudfront.net/storefront)

## Checkout draft and saved-order deletion, December 5, 2026

Application revision `ef73da04a787c8c86c70ddeb894cec5c38187589` adds four visible stages from chat through the checkout draft. Confirmation saves an unpaid demo order and adjusts stock. Checkout opens the saved order for review and displays its ID, items, and total. The shopper can explicitly delete an unpaid saved order, which restores its items to stock in the same transaction. The receipt labels its historical quantity **Stock after order**. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/ef73da04a787c8c86c70ddeb894cec5c38187589)

CloudFormation change set `qdf-checkout-e3152c6962e7` changed the web Lambda image to `sha256:b818c1353642579ed506c8aa8bc7a0916f803b61c61b35c0e4160bb6d13fd604`. `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` both reported `UPDATE_COMPLETE` and matched the reviewed templates. The rollout required only the web image update.

| Check | Result |
| --- | --- |
| Production build and unit tests | The ARM64 build and all 128 tests passed. Tests covered owner-scoped deletion, transaction rollback, and restoring stock once on repeated deletion. |
| Local Chromium | Desktop and mobile fixtures passed the order stages, checkout draft and reload, canceling deletion, and confirming deletion. |
| Live access | CloudFront health, protected-page redirects, anonymous API denial, and two dedicated Cognito sign-ins passed. |
| Live receipt and checkout | The owner opened the existing demo receipt from both storefront URLs. Checkout showed the unpaid draft with no payment fields, and reload restored it. Returning to the receipt showed historical stock of six. Keep order canceled the deletion prompt and preserved the receipt. |
| Live isolation | The second account could open neither the receipt nor its direct checkout URL. Live browser verification made no application writes or external checkout requests. |

[Open the live storefront](https://dlvuix2knnkqk.cloudfront.net/storefront)

## Sign-in copy release, December 5, 2026

Application revision `7ac7caa2c27a0b87cce1e903cff7f8bf8a25d250` updates the public sign-in heading to **Shop in natural language** and explains that the demo storefront uses AWS serverless architecture. The ARM64 build and all 128 unit tests passed. [Application revision](https://github.com/josefdeutsch/qdf-aws-workflows/commit/7ac7caa2c27a0b87cce1e903cff7f8bf8a25d250)

CloudFormation change set `qdf-sign-in-b2d283f80bfa` updated the web Lambda image to `sha256:1ce941f4e56c988211c81b8b5da43000c4ca2ca0b83979c7b9cd5189461ee099`. `ServerlessWebappMainStack` and `ServerlessWebappEdgeStack` reported `UPDATE_COMPLETE` and matched the reviewed templates.

Live Chromium checks verified the exact headline, description, and Cognito link at desktop and mobile widths. The mobile check followed the anonymous home-page redirect to `/sign-in`. CloudFront health, protected-page redirects, and anonymous storefront API denial passed. [Open the sign-in page](https://dlvuix2knnkqk.cloudfront.net/sign-in)
