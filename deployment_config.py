"""Load and validate the deployment inputs supplied to the CDK app."""

import json
import re
from dataclasses import dataclass
from pathlib import Path


STOREFRONT_MODEL_ID = "openai.gpt-oss-120b-1:0"
GPT_OSS_120B_MANTLE_MODEL_ID = "openai.gpt-oss-120b"
NOVA_LITE_MODEL_ID = "amazon.nova-lite-v1:0"
CLAUDE_OPUS_5_MODEL_ID = "anthropic.claude-opus-5"
CLAUDE_OPUS_5_PROFILE_ID = f"eu.{CLAUDE_OPUS_5_MODEL_ID}"
CLAUDE_OPUS_5_REGION = "eu-central-1"
CLAUDE_OPUS_5_DESTINATIONS = (
    "eu-central-1", "eu-north-1", "eu-south-1", "eu-south-2", "eu-west-1", "eu-west-3",
)


@dataclass(frozen=True)
class DeploymentConfig:
    """Describe the target AWS environment and application artifacts.

    The account and Region place the main stack. Use foundation-only mode
    to create identity and event resources before building the web image.
    The full application also needs two image digests and a versioned
    migration ZIP. By default these refer to storage created by the main
    stack. Full image URIs and a bucket name can select existing storage.
    """

    account: str
    region: str
    web_image_uri: str | None = None
    worker_image_uri: str | None = None
    migration_bucket: str | None = None
    migration_key: str | None = None
    migration_object_version: str | None = None
    enable_waf: bool = True
    foundation_only: bool = False
    web_image_digest: str | None = None
    worker_image_digest: str | None = None
    google_oauth_secret_name: str | None = None
    facebook_oauth_secret_name: str | None = None
    storefront_model_id: str | None = None
    storefront_bedrock_region: str | None = None

    def __post_init__(self) -> None:
        """Validate the target and the artifact references for the selected mode."""
        if not isinstance(self.account, str) or not re.fullmatch(
            r"[0-9]{12}", self.account
        ):
            raise ValueError("account must be a 12-digit AWS account ID")
        if not isinstance(self.region, str) or not re.fullmatch(
            r"[a-z]{2}(?:-[a-z]+)+-[0-9]+", self.region
        ):
            raise ValueError("region must be an AWS Region name")
        for name in ("enable_waf", "foundation_only"):
            if type(getattr(self, name)) is not bool:
                raise ValueError(f"{name} must be a JSON boolean")
        if self.storefront_model_id not in (
            None,
            STOREFRONT_MODEL_ID,
            GPT_OSS_120B_MANTLE_MODEL_ID,
            NOVA_LITE_MODEL_ID,
            CLAUDE_OPUS_5_PROFILE_ID,
        ):
            raise ValueError("storefront_model_id must be a supported Bedrock model or profile")
        if self.storefront_model_id == CLAUDE_OPUS_5_PROFILE_ID:
            if self.storefront_bedrock_region != CLAUDE_OPUS_5_REGION:
                raise ValueError(f"{CLAUDE_OPUS_5_PROFILE_ID} requires {CLAUDE_OPUS_5_REGION}")
        elif self.storefront_bedrock_region not in (None, self.region):
            raise ValueError("A separate Bedrock region requires the Claude inference profile")
        for name in ("google_oauth_secret_name", "facebook_oauth_secret_name"):
            secret_name = getattr(self, name)
            if secret_name is not None and (
                not isinstance(secret_name, str)
                or not re.fullmatch(r"[A-Za-z0-9/_+=.@-]{1,512}", secret_name)
            ):
                raise ValueError(f"{name} must be an AWS Secrets Manager secret name")

        # The first pass exposes the AppSync endpoint needed by the web build.
        if self.foundation_only:
            return

        registry = re.escape(f"{self.account}.dkr.ecr.{self.region}.amazonaws.com")
        for component in ("web", "worker"):
            digest = getattr(self, f"{component}_image_digest")
            uri = getattr(self, f"{component}_image_uri")
            if (digest is None) == (uri is None):
                raise ValueError(
                    f"Set either {component}_image_digest or {component}_image_uri"
                )
            if digest is not None and (
                not isinstance(digest, str)
                or not re.fullmatch(r"sha256:[0-9a-f]{64}", digest)
            ):
                raise ValueError(f"{component}_image_digest must be a SHA-256 digest")
            if uri is not None and (
                not isinstance(uri, str)
                or not re.fullmatch(
                    rf"{registry}/[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{{64}}", uri
                )
            ):
                raise ValueError(
                    f"{component}_image_uri must be a digest-pinned ECR image URI "
                    "in the stack's account and Region"
                )

        if self.migration_bucket is not None and (
            not isinstance(self.migration_bucket, str) or not self.migration_bucket.strip()
        ):
            raise ValueError("migration_bucket must be a bucket name when supplied")

        for name in ("migration_key", "migration_object_version"):
            value = getattr(self, name)
            if not isinstance(value, str) or not value.strip():
                raise ValueError(f"{name} is required for the full application stack")

    @classmethod
    def from_file(cls, path: str) -> "DeploymentConfig":
        """Read a JSON object from the path supplied in CDK context."""
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("deployment config must be a JSON object")
        return cls(**data)
