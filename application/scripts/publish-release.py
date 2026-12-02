#!/usr/bin/env python3
"""Publish verified QDF web and migration artifacts and write the next deployment config."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError


MANIFEST_TYPES = (
    "application/vnd.docker.distribution.manifest.v2+json",
    "application/vnd.oci.image.manifest.v1+json",
)
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")


def docker(*command: str, config: str | None = None, password: str | None = None) -> str:
    args = ["docker", *([] if config is None else ["--config", config]), *command]
    env = {
        key: value
        for key, value in os.environ.items()
        if key not in {"AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"}
    }
    result = subprocess.run(
        args, env=env, input=f"{password}\n" if password else None,
        capture_output=True, text=True, check=False,
    )
    if result.returncode:
        raise RuntimeError(f"Docker {command[0]} failed with status {result.returncode}.")
    return result.stdout


def image_digest(ecr, repository: str, tag: str, image_id: str) -> str | None:
    result = ecr.batch_get_image(
        repositoryName=repository,
        imageIds=[{"imageTag": tag}],
        acceptedMediaTypes=list(MANIFEST_TYPES),
    )
    if not result["images"]:
        if [failure["failureCode"] for failure in result["failures"]] == ["ImageNotFound"]:
            return None
        raise RuntimeError("The ECR manifest lookup failed.")
    image, = result["images"]
    manifest = json.loads(image["imageManifest"])
    digest = image["imageId"]["imageDigest"]
    if (
        manifest.get("schemaVersion") != 2 or not manifest.get("layers") or "manifests" in manifest
        or manifest.get("config", {}).get("digest") != image_id
        or digest != "sha256:" + hashlib.sha256(image["imageManifest"].encode()).hexdigest()
    ):
        raise RuntimeError("The release tag does not reference the verified single-platform image.")
    return digest


def publish_image(ecr, registry: str, repository: str, local_tag: str, image_id: str) -> str:
    tag = f"qdf-storefront-{image_id.removeprefix('sha256:')[:20]}"
    existing = image_digest(ecr, repository, tag, image_id)
    if existing is not None:
        return existing
    auth, = (
        entry for entry in ecr.get_authorization_token()["authorizationData"]
        if entry["proxyEndpoint"] == f"https://{registry}"
    )
    user, password = base64.b64decode(auth["authorizationToken"]).decode().split(":", 1)
    if user != "AWS":
        raise RuntimeError("Unexpected ECR login principal.")
    target = f"{registry}/{repository}:{tag}"
    with tempfile.TemporaryDirectory(prefix="qdf-registry-") as config:
        docker("login", "--username", user, "--password-stdin", registry, config=config, password=password)
        docker("image", "tag", local_tag, target, config=config)
        docker("image", "push", target, config=config)
    digest = image_digest(ecr, repository, tag, image_id)
    if digest is None:
        raise RuntimeError("The published ECR manifest could not be verified.")
    return digest


def read_migration(s3, target: dict, size: int, version: str | None = None) -> tuple[str, str, bytes]:
    selection = {} if version is None else {"VersionId": version}
    result = s3.get_object(**target, **selection)
    try:
        contents = result["Body"].read(size + 1)
    finally:
        result["Body"].close()
    version_id = result.get("VersionId")
    if not version_id or version_id == "null":
        raise RuntimeError("The migration artifact does not have an S3 version ID.")
    return version_id, result["ETag"], contents


def publish_migration(s3, config: dict, bucket: str, contents: bytes) -> str:
    target = {"Bucket": bucket, "Key": config["migration_key"], "ExpectedBucketOwner": config["account"]}
    versioning = s3.get_bucket_versioning(Bucket=bucket, ExpectedBucketOwner=config["account"])
    if versioning.get("Status") != "Enabled":
        raise RuntimeError("The migration bucket must have S3 versioning enabled.")
    current_version, current_etag, current_bytes = read_migration(s3, target, len(contents))
    if contents == current_bytes:
        return current_version
    if current_version != config["migration_object_version"]:
        raise RuntimeError("The current S3 version differs from the baseline deployment.")
    checksum = base64.b64encode(hashlib.sha256(contents).digest()).decode()
    try:
        result = s3.put_object(
            **target, Body=contents, IfMatch=current_etag, ChecksumSHA256=checksum,
            ContentType="application/zip",
        )
    except ClientError as error:
        if error.response["ResponseMetadata"]["HTTPStatusCode"] not in (409, 412):
            raise
        latest_version, _, latest_bytes = read_migration(s3, target, len(contents))
        if latest_bytes == contents:
            return latest_version
        raise RuntimeError("A different release changed the migration ZIP during publication.") from None
    version_id = result.get("VersionId")
    if not version_id or version_id == "null":
        raise RuntimeError("S3 did not return a migration version ID.")
    recorded_version, _, recorded_contents = read_migration(s3, target, len(contents), version_id)
    if recorded_version != version_id or recorded_contents != contents:
        raise RuntimeError("The versioned migration ZIP failed read-back verification.")
    return version_id


def main(args: argparse.Namespace) -> None:
    config = json.loads(args.current_config.read_text())
    if args.next_config.exists() or config.get("foundation_only"):
        raise ValueError("Provide the live full-mode config and a new output path.")
    if not args.next_config.parent.is_dir():
        raise ValueError("The next deployment config directory must already exist.")
    registry = f"{config['account']}.dkr.ecr.{config['region']}.amazonaws.com"
    host, _, repository = args.web_repository.partition("/")
    if host != registry or not re.fullmatch(r"[a-z0-9][a-z0-9._/-]*", repository):
        raise ValueError("The web image repository does not match the deployment registry.")
    if config.get("web_image_uri") and config["web_image_uri"].split("@")[0] != args.web_repository:
        raise ValueError("The web image repository differs from the baseline deployment.")
    if config.get("migration_bucket") and config["migration_bucket"] != args.migration_bucket:
        raise ValueError("The migration bucket differs from the baseline deployment.")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]*", args.local_tag):
        raise ValueError("Provide a local Docker image tag.")
    image_id = (args.release_dir / "web-image-id").read_text().strip()
    image, = json.loads(docker("image", "inspect", args.local_tag))
    if not DIGEST.fullmatch(image_id) or (image["Id"], image["Os"], image["Architecture"]) != (
        image_id, "linux", "arm64",
    ):
        raise ValueError("The Docker image does not match the verified ARM64 build.")
    contents = (args.release_dir / "migration-runner.zip").read_bytes()
    session = boto3.Session(region_name=config["region"])
    aws_options = Config(connect_timeout=10, read_timeout=30, retries={"total_max_attempts": 3})
    identity = session.client("sts", config=aws_options).get_caller_identity()
    if identity["Account"] != config["account"] or identity["Arn"] != args.expected_caller:
        raise RuntimeError("The AWS publishing caller does not match the expected identity.")

    digest = publish_image(session.client("ecr", config=aws_options), registry, repository, args.local_tag, image_id)
    version_id = publish_migration(session.client("s3", config=aws_options), config, args.migration_bucket, contents)
    if config.get("web_image_uri"):
        config["web_image_uri"] = f"{args.web_repository}@{digest}"
    else:
        config["web_image_digest"] = digest
    config["migration_object_version"] = version_id
    descriptor = os.open(args.next_config, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(descriptor, "w") as out:
        json.dump(config, out, indent=2)
        out.write("\n")
    print(f"Verified web image {digest} and migration version {version_id}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--current-config", type=Path, required=True)
    parser.add_argument("--next-config", type=Path, required=True)
    parser.add_argument("--release-dir", type=Path, required=True)
    parser.add_argument("--local-tag", required=True)
    parser.add_argument("--web-repository", required=True)
    parser.add_argument("--migration-bucket", required=True)
    parser.add_argument("--expected-caller", required=True)
    try:
        main(parser.parse_args())
    except ClientError as error:
        sys.exit(f"AWS {error.operation_name} failed: {error.response['Error']['Code']}")
    except BotoCoreError as error:
        sys.exit(f"AWS publishing failed: {type(error).__name__}")
    except (OSError, RuntimeError, ValueError, KeyError) as error:
        sys.exit(str(error))
