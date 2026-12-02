#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  echo "Usage: $0 <new release directory> <local web image tag>" >&2
  exit 2
fi

: "${NEXT_PUBLIC_EVENT_HTTP_ENDPOINT:?Set EventHttpEndpoint from the application stack}"
: "${NEXT_PUBLIC_AWS_REGION:?Set the application stack region}"
: "${ALLOWED_ORIGIN_HOST:?Set the deployed hostname or approved hostname pattern}"

release_dir=$(realpath -m -- "$1")
image_tag=$2
application=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$application"

if [[ -n ${QDF_PNPM_ENTRY:-} ]]; then
  pnpm=(node "$QDF_PNPM_ENTRY")
else
  pnpm=(pnpm)
fi
expected_version=$(node -p 'require("./package.json").packageManager.replace(/^pnpm@/, "")')
if [[ $("${pnpm[@]}" --version) != "$expected_version" ]]; then
  echo "Use pnpm $expected_version or set QDF_PNPM_ENTRY to its JavaScript entry point." >&2
  exit 2
fi

mkdir -- "$release_dir"
install_args=(--frozen-lockfile)
if [[ -n ${QDF_PNPM_STORE:-} ]]; then
  install_args+=(--store-dir "$QDF_PNPM_STORE")
fi
SKIP_INSTALL_SIMPLE_GIT_HOOKS=1 "${pnpm[@]}" install "${install_args[@]}"

# AWS resolves the application configuration at runtime. Build-time values
# permit Next to load Amplify without contacting the live parameter store.
(
  unset AMPLIFY_APP_ORIGIN_SOURCE_PARAMETER
  export USER_POOL_CLIENT_ID=dummy USER_POOL_ID=dummy
  export AMPLIFY_APP_ORIGIN=https://dummy.example.com COGNITO_DOMAIN=dummy.example.com
  export NEXT_TELEMETRY_DISABLED=1
  "${pnpm[@]}" --filter @repo/webapp run build
)

package_args=()
if [[ -n ${QDF_SHARP_ARCHIVES:-} ]]; then
  package_args+=(--sharp-archives "$QDF_SHARP_ARCHIVES")
fi
if [[ -n ${QDF_ARM64_BASE:-} ]]; then
  package_args+=(--base "$QDF_ARM64_BASE")
fi

python3 scripts/package-web.py apps/webapp "$release_dir/web" "${package_args[@]}"
python3 scripts/package-migrator.py . "$release_dir/migration-runner.zip"
docker buildx build --platform linux/arm64 --provenance=false --sbom=false --load \
  --tag "$image_tag" "$release_dir/web"

arch=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image_tag")
[[ $arch == linux/arm64 ]]
docker image inspect --format '{{.Id}}' "$image_tag" > "$release_dir/web-image-id"
echo "Built verified $arch image $image_tag and $release_dir/migration-runner.zip."
