"""Define storage for Lambda images and the database migration package."""

from aws_cdk import ArnFormat, RemovalPolicy, Stack
from aws_cdk import aws_ecr as ecr
from aws_cdk import aws_iam as iam
from aws_cdk import aws_s3 as s3
from constructs import Construct


class ArtifactStorage(Construct):
    """Keep release artifacts available across application deployments."""

    def __init__(self, scope: Construct, construct_id: str) -> None:
        """Create two image repositories and a versioned migration bucket."""
        super().__init__(scope, construct_id)

        # Immutable tags protect an existing release from being overwritten.
        self.web_repository = self._image_repository("WebImageRepository")
        self.worker_repository = self._image_repository("WorkerImageRepository")

        # Lambda can load the exact ZIP object version chosen for a deployment.
        self.migration_bucket = s3.Bucket(
            self,
            "MigrationArtifacts",
            versioned=True,
            encryption=s3.BucketEncryption.S3_MANAGED,
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            object_ownership=s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
            enforce_ssl=True,
            removal_policy=RemovalPolicy.RETAIN,
        )
        # Keep TLS enforcement attached to the retained bucket.
        transport_policy = self.migration_bucket.policy
        assert transport_policy is not None
        transport_policy.apply_removal_policy(RemovalPolicy.RETAIN)

    def _image_repository(self, construct_id: str) -> ecr.Repository:
        """Allow the regional Lambda service to retrieve images from a repository."""
        repository = ecr.Repository(
            self,
            construct_id,
            encryption=ecr.RepositoryEncryption.AES_256,
            image_scan_on_push=True,
            image_tag_mutability=ecr.TagMutability.IMMUTABLE,
            removal_policy=RemovalPolicy.RETAIN,
        )
        function_arn = Stack.of(self).format_arn(
            service="lambda",
            resource="function",
            resource_name="*",
            arn_format=ArnFormat.COLON_RESOURCE_NAME,
        )
        repository.add_to_resource_policy(
            iam.PolicyStatement(
                sid="LambdaImageRetrieval",
                principals=[iam.ServicePrincipal("lambda.amazonaws.com")],
                actions=["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"],
                conditions={"ArnLike": {"aws:SourceArn": function_arn}},
            )
        )
        return repository
