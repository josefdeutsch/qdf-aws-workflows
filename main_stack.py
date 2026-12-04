"""Define the application stack for a selected AWS account and Region."""

from hashlib import sha256

from aws_cdk import CfnOutput, Duration, Environment, RemovalPolicy, SecretValue, Stack, TimeZone
from aws_cdk import aws_appsync as appsync
from aws_cdk import aws_cloudfront as cloudfront
from aws_cdk import aws_cloudfront_origins as origins
from aws_cdk import aws_cognito as cognito
from aws_cdk import aws_dsql as dsql
from aws_cdk import aws_ecr as ecr
from aws_cdk import aws_iam as iam
from aws_cdk import aws_lambda as lambda_
from aws_cdk import aws_logs as logs
from aws_cdk import aws_s3 as s3
from aws_cdk import aws_scheduler as scheduler
from aws_cdk import aws_scheduler_targets as scheduler_targets
from aws_cdk import aws_ssm as ssm
from aws_cdk import custom_resources
from aws_cdk import triggers
from constructs import Construct

from artifact_storage import ArtifactStorage
from deployment_config import (
    CLAUDE_OPUS_5_DESTINATIONS,
    CLAUDE_OPUS_5_MODEL_ID,
    CLAUDE_OPUS_5_PROFILE_ID,
    GPT_OSS_120B_MANTLE_MODEL_ID,
    DeploymentConfig,
)


# These are the channel paths used by the upstream starter kit. Cognito
# subscribers can see authenticated public events and their own user events.
SUBSCRIPTION_HANDLER = """
import { util } from '@aws-appsync/utils';

export function onSubscribe(ctx) {
  const path = ctx.info.channel.path;
  if (path.startsWith('/event-bus/public/')) {
    return;
  }
  if (path.startsWith('/event-bus/user/' + ctx.identity.sub + '/')) {
    return;
  }
  util.unauthorized();
}
"""

CALLBACK_PATH = "/api/auth/sign-in-callback"
LOGOUT_PATH = "/api/auth/sign-out-callback"
LOCAL_WEB_ORIGIN = "http://localhost:3010"


class MainStack(Stack):
    """Provision identity and events, then add the artifact-backed application."""

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        *,
        env: Environment,
        config: DeploymentConfig,
        signing_version: lambda_.IVersion | None,
        web_acl_arn: str | None,
    ) -> None:
        """Assemble the deployment phase selected by the configuration.

        For the full phase, use the published Lambda@Edge version and optional
        WAF ACL supplied by the edge stack.
        """
        super().__init__(scope, construct_id, env=env, cross_region_references=True)

        # Retain self-registered accounts through stack deletion. The client
        # starts with local OAuth callback URLs.
        user_pool = cognito.UserPool(
            self,
            "ApplicationUsers",
            self_sign_up_enabled=True,
            sign_in_aliases=cognito.SignInAliases(email=True, username=False),
            password_policy=cognito.PasswordPolicy(
                min_length=8,
                require_digits=True,
                require_symbols=True,
                require_uppercase=True,
            ),
            feature_plan=cognito.FeaturePlan.ESSENTIALS,
            removal_policy=RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE,
        )
        identity_providers = ["COGNITO"]
        social_providers = []
        for name, secret_name, scopes, attributes in (
            (
                "Google",
                config.google_oauth_secret_name,
                "openid email profile",
                {"email": "email", "email_verified": "email_verified"},
            ),
            (
                "Facebook",
                config.facebook_oauth_secret_name,
                "public_profile,email",
                {"email": "email"},
            ),
        ):
            if secret_name is None:
                continue
            provider = cognito.CfnUserPoolIdentityProvider(
                self,
                f"{name}IdentityProvider",
                provider_name=name,
                provider_type=name,
                user_pool_id=user_pool.user_pool_id,
                attribute_mapping=attributes,
                # CloudFormation resolves these Secrets Manager references.
                provider_details={
                    "client_id": SecretValue.secrets_manager(
                        secret_name, json_field="client_id"
                    ).unsafe_unwrap(),
                    "client_secret": SecretValue.secrets_manager(
                        secret_name, json_field="client_secret"
                    ).unsafe_unwrap(),
                    "authorize_scopes": scopes,
                },
            )
            identity_providers.append(name)
            social_providers.append(provider)
        user_pool_client = user_pool.add_client(
            "WebApplicationClient",
            generate_secret=False,
            prevent_user_existence_errors=True,
            id_token_validity=Duration.days(1),
            auth_flows=cognito.AuthFlow(user_password=True, user_srp=True),
            supported_identity_providers=(
                [
                    cognito.UserPoolClientIdentityProvider.custom(provider)
                    for provider in identity_providers
                ]
                if social_providers and config.foundation_only else None
            ),
            o_auth=cognito.OAuthSettings(
                flows=cognito.OAuthFlows(authorization_code_grant=True),
                callback_urls=[LOCAL_WEB_ORIGIN + CALLBACK_PATH],
                logout_urls=[LOCAL_WEB_ORIGIN + LOGOUT_PATH],
            ),
        )
        if social_providers and config.foundation_only:
            user_pool_client.node.add_dependency(*social_providers)
        # Derive a stable Cognito domain prefix from the deployment identity.
        domain_hash = sha256(
            f"{config.account}:{config.region}:{self.stack_name}".encode()
        ).hexdigest()[:24]
        domain_prefix = f"qdf-webapp-{domain_hash}"
        user_pool.add_domain(
            "ManagedLoginDomain",
            cognito_domain=cognito.CognitoDomainOptions(domain_prefix=domain_prefix),
            managed_login_version=cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
        )
        cognito.CfnManagedLoginBranding(
            self,
            "ManagedLoginBranding",
            user_pool_id=user_pool.user_pool_id,
            client_id=user_pool_client.user_pool_client_id,
            use_cognito_provided_values=True,
        )
        cognito_domain = f"{domain_prefix}.auth.{self.region}.amazoncognito.com"

        # Use Cognito for browser subscriptions and IAM for worker publishing.
        iam_auth = appsync.AppSyncAuthorizationType.IAM
        cognito_auth = appsync.AppSyncAuthorizationType.USER_POOL
        event_api = appsync.EventApi(
            self,
            "ApplicationEvents",
            api_name=f"{self.stack_name}-events",
            authorization_config=appsync.EventApiAuthConfig(
                auth_providers=[
                    appsync.AppSyncAuthProvider(authorization_type=iam_auth),
                    appsync.AppSyncAuthProvider(
                        authorization_type=cognito_auth,
                        cognito_config=appsync.AppSyncCognitoConfig(
                            user_pool=user_pool,
                            app_id_client_regex=f"^{user_pool_client.user_pool_client_id}$",
                        ),
                    ),
                ],
                connection_auth_mode_types=[cognito_auth],
                default_publish_auth_mode_types=[iam_auth],
                default_subscribe_auth_mode_types=[cognito_auth],
            ),
        )
        appsync.ChannelNamespace(
            self,
            "ApplicationEventChannels",
            api=event_api,
            channel_namespace_name="event-bus",
            code=appsync.Code.from_inline(SUBSCRIPTION_HANDLER),
        )
        event_http_endpoint = f"https://{event_api.http_dns}"
        CfnOutput(self, "EventHttpEndpoint", value=event_http_endpoint)
        CfnOutput(self, "UserPoolId", value=user_pool.user_pool_id)
        CfnOutput(self, "UserPoolClientId", value=user_pool_client.user_pool_client_id)
        CfnOutput(self, "CognitoDomain", value=cognito_domain)

        # Prepare the upload destinations before the functions reference artifacts.
        artifacts = ArtifactStorage(self, "ApplicationArtifacts")
        CfnOutput(self, "WebImageRepositoryUri", value=artifacts.web_repository.repository_uri)
        CfnOutput(
            self, "WorkerImageRepositoryUri", value=artifacts.worker_repository.repository_uri
        )
        CfnOutput(self, "MigrationArtifactBucketName", value=artifacts.migration_bucket.bucket_name)

        # The browser bundle needs this AppSync endpoint at build time. Stop
        # here on the first pass so the image can be built for this deployment.
        if config.foundation_only:
            return

        assert config.migration_key is not None
        assert config.migration_object_version is not None
        assert signing_version is not None

        # Keep application data through stack deletion and bind the migrator to
        # an exact S3 object version so a new ZIP registers as a code change.
        cluster = dsql.CfnCluster(self, "ApplicationDatabase")
        cluster.apply_removal_policy(RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE)

        script_bucket = artifacts.migration_bucket
        if config.migration_bucket is not None:
            script_bucket = s3.Bucket.from_bucket_name(
                self, "MigrationArtifactBucket", config.migration_bucket
            )
        migration = lambda_.Function(
            self,
            "DatabaseMigrator",
            architecture=lambda_.Architecture.ARM_64,
            runtime=lambda_.Runtime.NODEJS_24_X,
            handler="index.handler",
            code=lambda_.Code.from_bucket(
                script_bucket,
                config.migration_key,
                object_version=config.migration_object_version,
            ),
            timeout=Duration.minutes(13),
            memory_size=2048,
            environment={"DSQL_ENDPOINT": cluster.attr_endpoint},
            log_group=self._lambda_logs("MigrationLogs"),
        )

        # Share one worker between web-initiated and scheduled jobs.
        worker = lambda_.DockerImageFunction(
            self,
            "BackgroundWorker",
            code=self._image_code(
                artifacts.worker_repository,
                external_uri=config.worker_image_uri,
                digest=config.worker_image_digest,
            ),
            architecture=lambda_.Architecture.ARM_64,
            timeout=Duration.minutes(10),
            memory_size=256,
            environment={
                "DSQL_ENDPOINT": cluster.attr_endpoint,
                "EVENT_HTTP_ENDPOINT": event_http_endpoint,
            },
            log_group=self._lambda_logs("WorkerLogs"),
        )
        event_api.grant_publish(worker)
        worker.add_to_role_policy(
            iam.PolicyStatement(
                actions=["translate:TranslateText", "comprehend:DetectDominantLanguage"],
                resources=["*"],
            )
        )

        # Give Next.js a parameter to look up its OAuth origin at runtime.
        # CloudFront can then use the Lambda URL without a circular dependency.
        origin_parameter = ssm.StringParameter(
            self, "WebOriginParameter", string_value="https://pending.example"
        )
        web = lambda_.DockerImageFunction(
            self,
            "NextJsWebApplication",
            code=self._image_code(
                artifacts.web_repository,
                external_uri=config.web_image_uri,
                digest=config.web_image_digest,
            ),
            architecture=lambda_.Architecture.ARM_64,
            timeout=Duration.minutes(3),
            memory_size=1024,
            environment={
                "AWS_LWA_INVOKE_MODE": "response_stream",
                "DSQL_ENDPOINT": cluster.attr_endpoint,
                "COGNITO_DOMAIN": cognito_domain,
                "USER_POOL_ID": user_pool.user_pool_id,
                "USER_POOL_CLIENT_ID": user_pool_client.user_pool_client_id,
                "ASYNC_JOB_HANDLER_ARN": worker.function_arn,
                "AMPLIFY_APP_ORIGIN_SOURCE_PARAMETER": origin_parameter.parameter_name,
            },
            log_group=self._lambda_logs("WebApplicationLogs"),
        )
        origin_parameter.grant_read(web)
        worker.grant_invoke(web)
        if config.storefront_model_id is not None:
            web.add_environment("STOREFRONT_MODEL_ID", config.storefront_model_id)
            web.add_environment("EVENT_HTTP_ENDPOINT", event_http_endpoint)
            event_api.grant_publish(web)
            if config.storefront_model_id == GPT_OSS_120B_MANTLE_MODEL_ID:
                web.add_to_role_policy(
                    iam.PolicyStatement(
                        actions=["bedrock-mantle:CreateInference"],
                        resources=[
                            f"arn:{self.partition}:bedrock-mantle:{self.region}:"
                            f"{self.account}:project/default"
                        ],
                        conditions={"StringEquals": {
                            "bedrock-mantle:Model": GPT_OSS_120B_MANTLE_MODEL_ID,
                        }},
                    )
                )
            elif config.storefront_model_id == CLAUDE_OPUS_5_PROFILE_ID:
                bedrock_region = config.storefront_bedrock_region
                assert bedrock_region is not None
                web.add_environment("STOREFRONT_BEDROCK_REGION", bedrock_region)
                profile_arn = (
                    f"arn:{self.partition}:bedrock:{bedrock_region}:{self.account}:"
                    f"inference-profile/{CLAUDE_OPUS_5_PROFILE_ID}"
                )
                web.add_to_role_policy(
                    iam.PolicyStatement(actions=["bedrock:InvokeModel"], resources=[profile_arn])
                )
                web.add_to_role_policy(
                    iam.PolicyStatement(
                        actions=["bedrock:InvokeModel"],
                        resources=[
                            f"arn:{self.partition}:bedrock:{region}::foundation-model/"
                            f"{CLAUDE_OPUS_5_MODEL_ID}"
                            for region in CLAUDE_OPUS_5_DESTINATIONS
                        ],
                        conditions={"StringEquals": {"bedrock:InferenceProfileArn": profile_arn}},
                    )
                )
            else:
                web.add_to_role_policy(
                    iam.PolicyStatement(
                        actions=["bedrock:InvokeModel"],
                        resources=[
                            f"arn:{self.partition}:bedrock:{self.region}::foundation-model/"
                            f"{config.storefront_model_id}"
                        ],
                    )
                )

        # All three upstream artifacts connect as the built-in DSQL admin.
        # Restrict this to the application cluster. A DML role for runtime
        # functions also requires changing the artifacts' database connector.
        for function in (worker, web):
            iam.Grant.add_to_principal(
                grantee=function,
                actions=["dsql:DbConnectAdmin"],
                resource_arns=[cluster.attr_resource_arn],
            )
        migration_access = iam.Grant.add_to_principal(
            grantee=migration,
            actions=["dsql:DbConnectAdmin"],
            resource_arns=[cluster.attr_resource_arn],
        )
        # Wait for the cluster and its grant before migrating, then allow the
        # web and worker functions to deploy against the migrated schema.
        migration_trigger = triggers.Trigger(
            self,
            "ApplyDatabaseMigrations",
            handler=migration,
            invocation_type=triggers.InvocationType.REQUEST_RESPONSE,
            timeout=Duration.minutes(14),
            execute_after=[cluster],
            execute_before=[worker, web],
            execute_on_handler_change=True,
        )
        migration_access.apply_before(migration_trigger)

        # Send the sample monthly job to the same worker the web app invokes.
        scheduler.Schedule(
            self,
            "MonthlyExampleJob",
            schedule=scheduler.ScheduleExpression.cron(
                minute="0", hour="0", day="1", time_zone=TimeZone.ETC_UTC
            ),
            target=scheduler_targets.LambdaInvoke(
                worker,
                input=scheduler.ScheduleTargetInput.from_object({"type": "example"}),
                retry_attempts=5,
            ),
        )

        # Store CloudFront access logs in a private bucket with stack cleanup.
        access_logs = s3.Bucket(
            self,
            "CloudFrontAccessLogs",
            encryption=s3.BucketEncryption.S3_MANAGED,
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            enforce_ssl=True,
            object_ownership=s3.ObjectOwnership.OBJECT_WRITER,
            removal_policy=RemovalPolicy.DESTROY,
            auto_delete_objects=True,
        )
        # Stream the web response through an IAM-authenticated Function URL.
        # Lambda@Edge hashes the request body for CloudFront's OAC signature.
        function_url = web.add_function_url(
            auth_type=lambda_.FunctionUrlAuthType.AWS_IAM,
            invoke_mode=lambda_.InvokeMode.RESPONSE_STREAM,
        )
        origin = origins.FunctionUrlOrigin.with_origin_access_control(
            function_url,
            connection_timeout=Duration.seconds(6),
            read_timeout=Duration.seconds(60),
        )
        hash_request_body = cloudfront.EdgeLambda(
            function_version=signing_version,
            event_type=cloudfront.LambdaEdgeEventType.ORIGIN_REQUEST,
            include_body=True,
        )
        # Keep dynamic responses uncached and cache hashed Next.js static assets.
        distribution = cloudfront.Distribution(
            self,
            "WebApplicationDistribution",
            comment="Web application and static Next.js assets",
            default_behavior=cloudfront.BehaviorOptions(
                origin=origin,
                cache_policy=cloudfront.CachePolicy.CACHING_DISABLED,
                allowed_methods=cloudfront.AllowedMethods.ALLOW_ALL,
                origin_request_policy=cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
                viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
                edge_lambdas=[hash_request_body],
            ),
            additional_behaviors={
                "/_next/static/*": cloudfront.BehaviorOptions(
                    origin=origin,
                    cache_policy=cloudfront.CachePolicy.CACHING_OPTIMIZED,
                    allowed_methods=cloudfront.AllowedMethods.ALLOW_GET_HEAD,
                    origin_request_policy=cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
                    viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
                    edge_lambdas=[hash_request_body],
                )
            },
            log_bucket=access_logs,
            log_file_prefix="web/",
            web_acl_id=web_acl_arn,
        )

        # Set the canonical application origin and register Cognito callbacks
        # after CloudFront assigns its hostname.
        frontend_url = f"https://{distribution.distribution_domain_name}"
        custom_resources.AwsCustomResource(
            self,
            "SetWebOriginParameter",
            install_latest_aws_sdk=False,
            on_update=custom_resources.AwsSdkCall(
                service="SSM",
                action="putParameter",
                parameters={
                    "Name": origin_parameter.parameter_name,
                    "Value": frontend_url,
                    "Overwrite": True,
                },
                physical_resource_id=custom_resources.PhysicalResourceId.of(
                    origin_parameter.parameter_name
                ),
            ),
            policy=custom_resources.AwsCustomResourcePolicy.from_sdk_calls(
                resources=[origin_parameter.parameter_arn]
            ),
        )
        configure_cognito_client = custom_resources.AwsCustomResource(
            self,
            "SetCognitoCallbackUrls",
            install_latest_aws_sdk=False,
            on_update=custom_resources.AwsSdkCall(
                service="@aws-sdk/client-cognito-identity-provider",
                action="updateUserPoolClient",
                parameters={
                    "ClientId": user_pool_client.user_pool_client_id,
                    "UserPoolId": user_pool.user_pool_id,
                    "AllowedOAuthFlows": ["code"],
                    "AllowedOAuthFlowsUserPoolClient": True,
                    "AllowedOAuthScopes": [
                        "profile", "phone", "email", "openid",
                        "aws.cognito.signin.user.admin",
                    ],
                    "ExplicitAuthFlows": [
                        "ALLOW_USER_PASSWORD_AUTH", "ALLOW_USER_SRP_AUTH",
                        "ALLOW_REFRESH_TOKEN_AUTH",
                    ],
                    "CallbackURLs": [
                        frontend_url + CALLBACK_PATH, LOCAL_WEB_ORIGIN + CALLBACK_PATH
                    ],
                    "LogoutURLs": [
                        frontend_url + LOGOUT_PATH, LOCAL_WEB_ORIGIN + LOGOUT_PATH
                    ],
                    "SupportedIdentityProviders": identity_providers,
                    "PreventUserExistenceErrors": "ENABLED",
                    "EnableTokenRevocation": True,
                    "TokenValidityUnits": {"IdToken": "minutes"},
                    "IdTokenValidity": 1440,
                },
                physical_resource_id=custom_resources.PhysicalResourceId.of(
                    user_pool_client.user_pool_client_id
                ),
            ),
            policy=custom_resources.AwsCustomResourcePolicy.from_sdk_calls(
                resources=[user_pool.user_pool_arn]
            ),
        )
        if social_providers:
            # Update provider choices alongside the existing public callback URLs.
            configure_cognito_client.node.add_dependency(*social_providers)

        CfnOutput(self, "FrontendUrl", value=frontend_url)
        CfnOutput(self, "CloudFrontDistributionId", value=distribution.distribution_id)
        CfnOutput(self, "DatabaseClusterEndpoint", value=cluster.attr_endpoint)
        CfnOutput(self, "MigrationFunctionName", value=migration.function_name)
        CfnOutput(self, "WorkerFunctionName", value=worker.function_name)

    def _lambda_logs(self, construct_id: str) -> logs.LogGroup:
        """Create a Lambda log group with one week of retention."""
        return logs.LogGroup(
            self,
            construct_id,
            retention=logs.RetentionDays.ONE_WEEK,
            removal_policy=RemovalPolicy.DESTROY,
        )

    def _image_code(
        self,
        repository: ecr.IRepository,
        *,
        external_uri: str | None,
        digest: str | None,
    ) -> lambda_.DockerImageCode:
        """Return image code pinned to a digest in managed or existing ECR storage."""
        repository_name = repository.repository_name
        if external_uri is not None:
            repository_name, digest = external_uri.split("/", maxsplit=1)[1].rsplit(
                "@", maxsplit=1
            )
        # Binding through an imported reference leaves the repository's scoped
        # Lambda retrieval policy defined in ArtifactStorage.
        image_repository = ecr.Repository.from_repository_name(
            self, f"{repository.node.id}ImageSource", repository_name
        )
        assert digest is not None
        return lambda_.DockerImageCode.from_ecr(image_repository, tag_or_digest=digest)
