#!/usr/bin/env bash
# Builds the dashboard bundle into dashboard/, which build.rs embeds into the binary. Which dashboard is
# MOCK_SERVER_DASHBOARD_UI's choice:
#   mockserver (the default)  MockServer's dashboard UI (upstream/mockserver/mockserver-ui), built the way upstream's
#                             `build-ui` Maven profile does (`npm ci`, then `npm run build` = `tsc -b && vite build`) in a
#                             copy under target/dashboard-ui/ so the submodule stays clean, with
#                             scripts/dashboard-vite.config.ts (mockserver-ui's config plus a module list) so that
#                             DASHBOARD-THIRD-PARTY-NOTICES.txt is regenerated from what the bundle contains.
#   ours                      this repository's own dashboard (dashboard-ui/), built with `npm ci && npm run build` in a
#                             copy under target/dashboard-ui-ours/; its build writes dashboard-ui/THIRD-PARTY-NOTICES.txt
#                             from the bundle's module graph.
# Skips the build when the output was built from the same sources and scripts (its `.stamp`); FORCE=1 rebuilds. The
# bundle's `.ui` names the dashboard it holds. Needs node 22, npm, tar, git, shasum and python3 on PATH.
#
# build.rs runs it too, when no bundle is in dashboard/, with:
#   DASHBOARD_OUT=<dir>      the bundle's directory instead of dashboard/
#   DASHBOARD_NOTICES=<file> where the notices go instead of the committed file
#   DASHBOARD_WORK=<dir>     the working copy instead of target/dashboard-ui (target/dashboard-ui-ours)
#                            For MockServer's, it keeps upstream's sibling layout: <work>/mockserver-ui/ next to
#                            <work>/mockserver-client-rust/Cargo.toml, whose version mockserver-ui/build-constants.ts
#                            reads through ../mockserver-client-rust.
#   DASHBOARD_AUTO=1         a node other than 22 counts as missing rather than a warning
#   DASHBOARD_NODE=download  installs node (the UI's .nvmrc version) from nodejs.org under the working copy's
#                            parent, `frontend/`, as frontend-maven-plugin does; checked against SHASUMS256.txt
#                            (scripts/dashboard-node.sh)
# A missing prerequisite exits 2 with a `missing: …` line on stderr; build.rs reports it as a warning.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
ui_choice="${MOCK_SERVER_DASHBOARD_UI:-mockserver}"
case "$ui_choice" in
    mockserver)
        source_dir="$root/upstream/mockserver/mockserver-ui"
        work="${DASHBOARD_WORK:-${CARGO_TARGET_DIR:-$root/target}/dashboard-ui}"
        notices="${DASHBOARD_NOTICES:-$root/DASHBOARD-THIRD-PARTY-NOTICES.txt}"
        ;;
    ours)
        source_dir="$root/dashboard-ui"
        work="${DASHBOARD_WORK:-${CARGO_TARGET_DIR:-$root/target}/dashboard-ui-ours}"
        notices="${DASHBOARD_NOTICES:-$root/dashboard-ui/THIRD-PARTY-NOTICES.txt}"
        ;;
    *)
        echo "MOCK_SERVER_DASHBOARD_UI is '$ui_choice': it must be mockserver or ours" >&2
        exit 1
        ;;
esac
out="${DASHBOARD_OUT:-$root/dashboard}"
# Files outside mockserver-ui that its build reads, relative to upstream/mockserver; .dockerignore and the
# Dockerfile's `ui-mockserver` stage list the same.
siblings=(mockserver-client-rust/Cargo.toml)
# Installed or generated, never sources (.dockerignore lists the same).
excludes=(node_modules build test-results playwright-report)
[ "$ui_choice" = ours ] && excludes=(node_modules dist test-results playwright-report)

missing() { echo "missing: $*" >&2; exit 2; }

if [ "$ui_choice" = mockserver ]; then
    [ -f "$source_dir/package.json" ] || missing "$source_dir (run: git submodule update --init upstream/mockserver)"
fi
for tool in git shasum tar python3; do
    command -v "$tool" > /dev/null || missing "$tool on PATH"
done

# What the bundle is built from: for MockServer's, the submodule's mockserver-ui tree and siblings (plus any
# uncommitted change); for ours, the contents of every source file; and these scripts.
stamp=$( {
    echo "$ui_choice"
    if [ "$ui_choice" = mockserver ]; then
        git -C "$root/upstream/mockserver" rev-parse HEAD:mockserver-ui "${siblings[@]/#/HEAD:}"
        git -C "$root/upstream/mockserver" status --porcelain -- mockserver-ui "${siblings[@]}"
        cat "$root/scripts/dashboard-vite.config.ts" "$root/scripts/dashboard-notices.py"
    else
        (cd "$source_dir" && find . \( -name node_modules -o -name dist -o -name test-results -o -name playwright-report \) -prune \
            -o -type f ! -name THIRD-PARTY-NOTICES.txt -print | LC_ALL=C sort | while IFS= read -r f; do shasum "$f"; done)
    fi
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
if [ "$ui_choice" = mockserver ]; then
    ui="$work/mockserver-ui"
    mkdir -p "$ui"
    find "$work" -mindepth 1 -maxdepth 1 ! -name mockserver-ui -exec rm -rf {} +
else
    ui="$work"
    mkdir -p "$ui"
fi
find "$ui" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
tar -C "$source_dir" "${excludes[@]/#/--exclude=./}" -cf - . | tar -C "$ui" -xf -
cd "$ui"
npm ci --no-audit --no-fund
if [ "$ui_choice" = mockserver ]; then
    for sibling in "${siblings[@]}"; do
        mkdir -p "$(dirname "$work/$sibling")"
        cp "$root/upstream/mockserver/$sibling" "$work/$sibling"
    done
    cp "$root/scripts/dashboard-vite.config.ts" "$ui/vite.msrs.config.ts"
    npx tsc -b
    npx vite build --config vite.msrs.config.ts
    built=build
    # Through a temporary file, so a failure leaves the previous notices in place rather than an empty file.
    "$root/scripts/dashboard-notices.py" "$ui" > "$notices.tmp" || { rm -f "$notices.tmp"; exit 1; }
    mv "$notices.tmp" "$notices"
else
    npm run build
    built=dist
    # The build wrote it from the bundle's module graph (dashboard-ui/scripts/notices.ts).
    cp THIRD-PARTY-NOTICES.txt "$notices.tmp"
    mv "$notices.tmp" "$notices"
fi

# Replace the bundle but keep dashboard/.gitignore, which keeps the directory tracked. Vite's manifest
# (`.vite/`) is the size check's input, not part of what is served.
mkdir -p "$out"
find "$out" -mindepth 1 -maxdepth 1 ! -name .gitignore -exec rm -rf {} +
cp -R "$built/." "$out/"
rm -rf "$out/.vite"
echo "$stamp" > "$out/.stamp"
echo "$ui_choice" > "$out/.ui"
echo "dashboard bundle ($ui_choice): $out ($(du -sh "$out" | cut -f1))"
