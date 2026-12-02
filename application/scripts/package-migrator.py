#!/usr/bin/env python3
"""Build the versioned QDF migration Lambda ZIP from a workspace checkout."""

import argparse
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ZIP_EPOCH = (1980, 1, 1, 0, 0, 0)


def build_zip(source: Path, destination: Path) -> None:
    migrations = source / "packages/db/migrations"
    if not migrations.is_dir() or not list(migrations.glob("*.sql")):
        raise ValueError("The database migration directory needs at least one SQL file.")
    if destination.exists():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="qdf-migrator-") as directory:
        bundle = Path(directory) / "index.mjs"
        subprocess.run(
            [
                str(source / "node_modules/.bin/esbuild"),
                "apps/db-migrator/src/handler.ts",
                "--bundle",
                "--platform=node",
                "--target=node24",
                "--format=esm",
                "--external:@aws-sdk/*",
                "--external:pg-native",
                "--banner:js=import{createRequire}from'module';const require=createRequire(import.meta.url);",
                f"--outfile={bundle}",
            ],
            cwd=source,
            check=True,
        )
        files = [(bundle, bundle.name)] + [
            (path, f"migrations/{path.relative_to(migrations).as_posix()}")
            for path in sorted(migrations.rglob("*"))
            if path.is_file() and not path.is_symlink()
        ]
        with ZipFile(destination, "x", ZIP_DEFLATED) as archive:
            for file, path in files:
                entry = ZipInfo(path, ZIP_EPOCH)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, file.read_bytes(), compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    build_zip(args.source.resolve(), args.destination.resolve())
