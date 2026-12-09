#!/usr/bin/env bash
# Builds the dashboard bundle (dashboard-ui/) into dashboard/, which build.rs embeds into the binary: `npm ci && npm
# run build` in a copy under target/dashboard-ui/, so the source tree gets no node_modules or dist from it. The build
# writes dashboard-ui/THIRD-PARTY-NOTICES.txt from the bundle's module graph (dashboard-ui/scripts/notices.ts).
# Skips the build when the output was built from the same sources and this script (its `.stamp`); FORCE=1 rebuilds.
# Needs node 22, npm, tar, git, shasum and python3 on PATH.
#
# build.rs runs it too, when no bundle is in dashboard/, with:
#   DASHBOARD_OUT=<dir>      the bundle's directory instead of dashboard/
#   DASHBOARD_NOTICES=<file> where the notices go instead of dashboard-ui/THIRD-PARTY-NOTICES.txt
#   DASHBOARD_WORK=<dir>     the working copy instead of target/dashboard-ui
#   DASHBOARD_AUTO=1         a node other than 22 counts as missing rather than a warning
#   DASHBOARD_NODE=download  installs node (dashboard-ui/.nvmrc's version) from nodejs.org under the working copy's
#                            parent, `frontend/`; checked against SHASUMS256.txt (scripts/dashboard-node.sh)
# A missing prerequisite exits 2 with a `missing: …` line on stderr; build.rs reports it as a warning.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
source_dir="$root/dashboard-ui"
work="${DASHBOARD_WORK:-${CARGO_TARGET_DIR:-$root/target}/dashboard-ui}"
notices="${DASHBOARD_NOTICES:-$root/dashboard-ui/THIRD-PARTY-NOTICES.txt}"
out="${DASHBOARD_OUT:-$root/dashboard}"
# Installed or generated, never sources (.dockerignore lists the same).
excludes=(node_modules dist test-results playwright-report)

missing() { echo "missing: $*" >&2; exit 2; }

for tool in git shasum tar python3; do
    command -v "$tool" > /dev/null || missing "$tool on PATH"
done

# What the bundle is built from: the contents of every source file, and this script.
stamp=$( {
    (cd "$source_dir" && find . \( -name node_modules -o -name dist -o -name test-results -o -name playwright-report \) -prune \
        -o -type f ! -name THIRD-PARTY-NOTICES.txt ! -name '*.tsbuildinfo' -print | LC_ALL=C sort | while IFS= read -r f; do shasum "$f"; done)
    cat "$0"
} | shasum | cut -d' ' -f1)
if [ -z "${FORCE:-}" ] && [ -f "$out/index.html" ] && [ "$(cat "$out/.stamp" 2>/dev/null)" = "$stamp" ]; then
    echo "dashboard bundle up to date: $out"
    exit 0
fi

node_version=$(cat "$source_dir/.nvmrc")
if [ "${DASHBOARD_NODE:-}" = download ]; then
    node_bin=$(bash "$root/scripts/dashboard-node.sh" "$node_version" "$(dirname "$work")/frontend")
    export PATH="$node_bin:$PATH"
fi
command -v node > /dev/null || missing "node $node_version on PATH (or MOCK_SERVER_DASHBOARD_NODE=download)"
command -v npm > /dev/null || missing "npm on PATH"
node_major=$(node --version | sed 's/^v\([0-9]*\).*/\1/')
if [ "$node_major" != "${node_version%%.*}" ]; then
    [ -n "${DASHBOARD_AUTO:-}" ] && missing "node ${node_version%%.*} on PATH (found $(node --version))"
    echo "warning: node $(node --version); the dashboard builds with v$node_version" >&2
fi

# A fresh copy of the sources; node_modules survives between runs (npm ci replaces it anyway).
mkdir -p "$work"
find "$work" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
tar -C "$source_dir" "${excludes[@]/#/--exclude=./}" -cf - . | tar -C "$work" -xf -
cd "$work"
npm ci --no-audit --no-fund
npm run build
# Through a temporary file, so a failure leaves the previous notices in place rather than an empty file.
cp THIRD-PARTY-NOTICES.txt "$notices.tmp"
mv "$notices.tmp" "$notices"

# Replace the bundle but keep dashboard/.gitignore, which keeps the directory tracked. Vite's manifest
# (`.vite/`) is the size check's input, not part of what is served.
mkdir -p "$out"
find "$out" -mindepth 1 -maxdepth 1 ! -name .gitignore -exec rm -rf {} +
cp -R "dist/." "$out/"
rm -rf "$out/.vite"
echo "$stamp" > "$out/.stamp"
echo "ours" > "$out/.ui"
echo "dashboard bundle: $out ($(du -sh "$out" | cut -f1))"
