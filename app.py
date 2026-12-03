"""Define the entry point for the Python CDK application.

Without a deployment configuration, synthesize the SSM connection test.
With a configuration, synthesize the foundation or the full application.
"""

from aws_cdk import App, BootstraplessSynthesizer, CfnOutput, Environment, Stack, Tags
from aws_cdk import aws_ssm as ssm
from constructs import Construct

from deployment_config import DeploymentConfig
from edge_stack import EdgeStack
from main_stack import MainStack


class ConnectionTestStack(Stack):
    """Provide a one-resource stack for testing CloudFormation updates."""

    def __init__(self, scope: Construct, construct_id: str, *, value: str) -> None:
        """Create a standard SSM parameter and expose its name as an output."""
        # This stack publishes no deployment assets and can use the caller's role.
        super().__init__(scope, construct_id, synthesizer=BootstraplessSynthesizer())

        parameter = ssm.StringParameter(
            self,
            "DemoParameter",
            parameter_name="/qdf-aws-workflows/connection-test/environment",
            string_value=value,
            tier=ssm.ParameterTier.STANDARD,
        )
        CfnOutput(self, "ParameterName", value=parameter.parameter_name)


def main() -> None:
    """Select stacks from CDK context and synthesize their templates."""
    app = App()
    config_path = app.node.try_get_context("config")

    if config_path is None:
        # Use demoValue to preview an update to the same parameter.
        demo_value = app.node.try_get_context("demoValue")
        ConnectionTestStack(
            app, "ConnectionTestStack", value="demo" if demo_value is None else demo_value
        )
    else:
        config = DeploymentConfig.from_file(config_path)
        # The foundation supplies the AppSync endpoint before the web image is built.
        edge = None
        if not config.foundation_only:
            edge = EdgeStack(
                app,
                "ServerlessWebappEdgeStack",
                env=Environment(account=config.account, region="us-east-1"),
                enable_waf=config.enable_waf,
            )

        application_stack = MainStack(
            app,
            "ServerlessWebappMainStack",
            env=Environment(account=config.account, region=config.region),
            config=config,
            signing_version=edge.signing_version if edge is not None else None,
            web_acl_arn=edge.web_acl_arn if edge is not None else None,
        )
        Tags.of(application_stack).add("Project", "ServerlessWebapp")
        Tags.of(application_stack).add("CostStack", application_stack.stack_name)

        if edge is not None:
            # CloudFront consumes the edge function version and optional WAF ARN.
            application_stack.add_stack_dependency(edge)
            # Keep the existing stack tag. A new stack-level tag would reach the ACL.
            Tags.of(edge).add(
                "CostStack", edge.stack_name, exclude_resource_types=["AWS::WAFv2::WebACL"]
            )
            Tags.of(edge).add(
                "Project", "ServerlessWebapp",
                include_resource_types=["AWS::IAM::Role", "AWS::Lambda::Function"],
            )

    app.synth()


if __name__ == "__main__":
    main()
