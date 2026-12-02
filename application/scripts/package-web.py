#!/usr/bin/env python3
"""Package a native Next.js standalone build for the ARM64 Lambda runtime."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile


NATIVE_PACKAGES = ("sharp-linux-arm64", "sharp-libvips-linux-arm64")
NODE_RUNTIME = (
    "public.ecr.aws/lambda/nodejs:24@"
    "sha256:1c079852e99026ff550c258e3bf142474c655c3f4cae90a76511b1726a4c5896"
)
LAMBDA_ADAPTER = (
    "public.ecr.aws/awsguru/aws-lambda-adapter:1.0.1@"
    "sha256:8fcedca3d6991c3e0a317855aa08ad15e0884f5db8235daaf02292db426c69d3"
)


def extract_npm_package(archive: Path, destination: Path) -> None:
    destination.mkdir(parents=True)
    with tarfile.open(archive, "r:gz") as source:
        for member in source.getmembers():
            path = Path(member.name)
            if len(path.parts) < 2:
                continue
            if path.parts[0] != "package":
                raise ValueError(f"Unexpected npm member layout: {member.name}")
            member.name = str(Path(*path.parts[1:]))
            source.extract(member, destination, filter="data")


def link_package(location: Path, target: Path) -> None:
    location.parent.mkdir(parents=True, exist_ok=True)
    if location.is_symlink() and location.resolve() == target:
        return
    location.symlink_to(os.path.relpath(target, location.parent))


def install_arm64_sharp(module_root: Path, local_archives: Path | None, downloads: Path) -> None:
    sharp_root, = module_root.glob("sharp@*")
    sharp = json.loads((sharp_root / "node_modules/sharp/package.json").read_text())
    native = {}
    for package in NATIVE_PACKAGES:
        version = sharp["optionalDependencies"][f"@img/{package}"]
        if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
            raise ValueError(f"Unpinned Sharp native package @{version}")
        archive = (local_archives or downloads) / f"img-{package}-{version}.tgz"
        if local_archives is None:
            subprocess.run(
                [
                    "npm", "pack", "--ignore-scripts",
                    "--cache", str(downloads / "npm-cache"),
                    "--pack-destination", str(downloads), f"@img/{package}@{version}",
                ],
                check=True,
                cwd=downloads,
            )
        native[package] = module_root / f"@img+{package}@{version}" / "node_modules" / "@img" / package
        if not native[package].is_dir():
            extract_npm_package(archive, native[package])
        link_package(module_root / "node_modules" / "@img" / package, native[package])
        link_package(sharp_root / "node_modules" / "@img" / package, native[package])
    link_package(
        native["sharp-linux-arm64"].parent / "sharp-libvips-linux-arm64",
        native["sharp-libvips-linux-arm64"],
    )
    for directory in module_root.glob("@img+sharp*-x64@*"):
        shutil.rmtree(directory)
    for package in ("sharp-linux-x64", "sharp-libvips-linux-x64"):
        for link in module_root.glob(f"**/@img/{package}"):
            if link.is_symlink():
                link.unlink()


def is_arm64_elf(path: Path) -> bool:
    with path.open("rb") as binary:
        header = binary.read(20)
    return header[:6] == b"\x7fELF\x02\x01" and int.from_bytes(header[18:20], "little") == 183


def prepare(web: Path, context: Path, archives: Path | None, base: str | None) -> None:
    if context.exists() and any(context.iterdir()):
        raise ValueError("Image build context must be empty")
    root = context / "rootfs"
    shutil.copytree(web / ".next/standalone", root, symlinks=True)
    build = root / "apps/webapp/.next"
    shutil.copytree(web / ".next/static", build / "static", symlinks=True)
    if (web / "public").is_dir():
        shutil.copytree(web / "public", build.parent / "public", symlinks=True)
    shutil.copy2(web / "run.sh", root / "run.sh")
    (build / "cache").symlink_to("/tmp/cache", target_is_directory=True)

    with tempfile.TemporaryDirectory(prefix="qdf-sharp-") as downloads:
        install_arm64_sharp(root / "node_modules/.pnpm", archives, Path(downloads))
    for path in [root, *root.rglob("*")]:
        if not path.is_symlink():
            permission = path.stat().st_mode & 0o777
            path.chmod(permission | (0o555 if path.is_dir() or permission & 0o111 else 0o444))
    extensions = list(root.rglob("*.node"))
    if not extensions or any(not is_arm64_elf(file) for file in extensions):
        raise ValueError("Unexpected native extensions in the Lambda filesystem")

    dockerfile = (
        f"FROM {base}\n" if base else
        f"FROM {NODE_RUNTIME}\n"
        f"COPY --from={LAMBDA_ADAPTER} /lambda-adapter /opt/extensions/lambda-adapter\n"
        'ENV AWS_LWA_PORT=3000 AWS_LWA_READINESS_CHECK_PATH=/api/health AWS_LWA_INVOKE_MODE=response_stream\n'
    )
    (context / "Dockerfile").write_text(dockerfile + 'COPY rootfs/ /var/task/\nENTRYPOINT ["sh"]\nCMD ["run.sh"]\n')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("web", type=Path)
    parser.add_argument("context", type=Path)
    parser.add_argument("--sharp-archives", type=Path)
    parser.add_argument("--base")
    options = parser.parse_args()
    if options.base and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/@-]+", options.base):
        parser.error("--base must be a container image reference")
    prepare(options.web.resolve(), options.context.resolve(), options.sharp_archives, options.base)
