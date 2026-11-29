"""Define CloudFront request hashing and filtering resources."""

from aws_cdk import Duration, Environment, RemovalPolicy, Stack
from aws_cdk import aws_iam as iam
from aws_cdk import aws_lambda as lambda_
from aws_cdk import aws_wafv2 as wafv2
from constructs import Construct


SIGN_ORIGIN_PAYLOAD = """\
const { createHash } = require("node:crypto");

exports.handler = async (event) => {
    const request = event.Records[0].cf.request;
    const body = request.body;

    // CloudFront forwards the full body even when Lambda@Edge sees a truncated copy.
    if (body?.inputTruncated) {
        return { status: "413", statusDescription: "Payload Too Large" };
    }

    const payload = Buffer.from(body?.data ?? "", "base64");
    const hash = createHash("sha256").update(payload).digest("hex");
    request.headers["x-amz-content-sha256"] = [
        { key: "x-amz-content-sha256", value: hash },
    ];
    return request;
};
"""


class EdgeStack(Stack):
    """Supply a request-body hasher and optional WAF ACL to the main stack."""

    def __init__(
        self,
        scope: Construct,
        construct_id: str,
        *,
        env: Environment,
        enable_waf: bool = True,
    ) -> None:
        """Create the CloudFront dependencies in the required us-east-1 Region."""
        if env.region != "us-east-1":
            raise ValueError("CloudFront's Lambda@Edge function and web ACL require us-east-1.")

        super().__init__(scope, construct_id, env=env, cross_region_references=True)

        # Trust both Lambda service principals so the function can run at the edge.
        role = iam.Role(
            self,
            "PayloadHasherRole",
            assumed_by=iam.CompositePrincipal(
                iam.ServicePrincipal("lambda.amazonaws.com"),
                iam.ServicePrincipal("edgelambda.amazonaws.com"),
            ),
            managed_policies=[
                iam.ManagedPolicy.from_aws_managed_policy_name(
                    "service-role/AWSLambdaBasicExecutionRole"
                )
            ],
        )
        # Publish a version because CloudFront associates a versioned function ARN.
        signing_function = lambda_.Function(
            self,
            "PayloadHasher",
            runtime=lambda_.Runtime.NODEJS_22_X,
            architecture=lambda_.Architecture.X86_64,
            handler="index.handler",
            code=lambda_.Code.from_inline(SIGN_ORIGIN_PAYLOAD),
            role=role,
            timeout=Duration.seconds(5),
            current_version_options=lambda_.VersionOptions(
                removal_policy=RemovalPolicy.RETAIN
            ),
        )

        # Retain the function and its versions while CloudFront clears replicas
        # asynchronously after the association is removed.
        signing_function.apply_removal_policy(RemovalPolicy.RETAIN)
        self.signing_version: lambda_.IVersion = signing_function.current_version

        # Let the main stack associate a CloudFront-scoped ACL that allows
        # traffic by default and applies the managed Known Bad Inputs rules.
        self.web_acl_arn: str | None = None
        if enable_waf:
            web_acl = wafv2.CfnWebACL(
                self,
                "WebAcl",
                scope="CLOUDFRONT",
                default_action=wafv2.CfnWebACL.DefaultActionProperty(allow={}),
                visibility_config=wafv2.CfnWebACL.VisibilityConfigProperty(
                    cloud_watch_metrics_enabled=True,
                    metric_name="QdfWebappWebAcl",
                    sampled_requests_enabled=True,
                ),
                rules=[
                    wafv2.CfnWebACL.RuleProperty(
                        name="AWSManagedKnownBadInputs",
                        priority=1,
                        override_action=wafv2.CfnWebACL.OverrideActionProperty(none={}),
                        statement=wafv2.CfnWebACL.StatementProperty(
                            managed_rule_group_statement=(
                                wafv2.CfnWebACL.ManagedRuleGroupStatementProperty(
                                    name="AWSManagedRulesKnownBadInputsRuleSet",
                                    vendor_name="AWS",
                                )
                            ),
                        ),
                        visibility_config=wafv2.CfnWebACL.VisibilityConfigProperty(
                            cloud_watch_metrics_enabled=True,
                            metric_name="QdfKnownBadInputs",
                            sampled_requests_enabled=True,
                        ),
                    )
                ],
            )
            self.web_acl_arn = web_acl.attr_arn
