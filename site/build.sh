#!/bin/sh
# Build the documentation site into site/dist/: the lockfile's licences are checked, npm installs exactly
# package-lock.json's tree, then the build stages README.md and docs/guide/ and fails on a broken internal link or
# anchor (astro.config.mjs). It runs where node 22 is: `make site` runs it in the pinned node image (Makefile,
# SITE_NODE_IMAGE), so no host needs node.
set -eu
cd "$(dirname "$0")"
# Every package of the lockfile against deny.toml's licence allowlist, before npm fetches one (scripts/licences.mjs).
node scripts/licences.mjs
# The Benchmarks page generator's own tests: every figure on the page is read from the results, none typed by hand
# (scripts/benchmarks.mjs; the build's prebuild runs its check on the committed results itself). They expect the
# default base: a release's site built under /mock-server/<x.y>/ (site/versions/build.sh) must not change them.
SITE_BASE= node --test scripts/benchmarks.test.mjs
# npm's cache stays in the repository's target/ (SITE_NPM_CACHE overrides), never in the source tree or a home directory.
npm ci --ignore-scripts --no-audit --no-fund --no-update-notifier --cache "${SITE_NPM_CACHE:-../target/site/npm-cache}" --loglevel=error
# The diagram plugin's tests: a ```mermaid block is drawn as a themed inline SVG, and one without an accTitle or that
# does not parse fails (scripts/diagrams.mjs; it needs beautiful-mermaid, so it runs after npm ci).
node --test scripts/diagrams.test.mjs
# Astro's telemetry would send a request home on every build, and npm's update check one more.
ASTRO_TELEMETRY_DISABLED=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run build
