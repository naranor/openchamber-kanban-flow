#!/usr/bin/env bash
# Pack the files OpenChamber installs from a zip. The version argument is YYYYMMDD-N.
set -euo pipefail

version="${1:?version YYYYMMDD-N is required}"
root="$(cd "$(dirname "$0")/.." && pwd)"
stage="$(mktemp -d)"
archive="${root}/openchamber-kanban-flow-${version}.zip"

mkdir -p "${stage}/panel" "${stage}/service" "${stage}/plugin"
cp "${root}/package.json" "${root}/README.md" "${stage}/"
cp \
  "${root}/panel/index.html" \
  "${root}/panel/page.html" \
  "${root}/panel/style.css" \
  "${root}/panel/main.js" \
  "${root}/panel/page.js" \
  "${stage}/panel/"
cp "${root}/service/main.js" "${stage}/service/"
cp "${root}/plugin/package.json" "${root}/plugin/index.js" "${stage}/plugin/"
printf '%s\n' "${version}" > "${stage}/VERSION"

rm -f "${archive}"
(
  cd "${stage}"
  zip -r "${archive}" .
)

echo "Wrote ${archive}"
