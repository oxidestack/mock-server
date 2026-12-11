#!/bin/sh
# Validates security-insights.yml against the OpenSSF Security Insights schema of the version its
# `header.schema-version` names, and only that one: tools/lint/tools.txt pins one schema, so a file that moves to
# another version fails until the pin follows it. The schema's definitions are closed, so a misspelt or unknown key
# fails as well. Linux only (tools/lint/fetch-tool.sh); `make lint-security-insights` runs it in a container.
#
#   sh tools/lint/security-insights.sh [file]        default: security-insights.yml
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
file=${1:-security-insights.yml}

cue=$(sh tools/lint/fetch-tool.sh cue)
schema=$(sh tools/lint/fetch-tool.sh security-insights-schema)
pinned=$(awk '$1 == "security-insights-schema" { print $2; exit }' tools/lint/tools.txt)
named=$("$cue" export --out text -e 'header."schema-version"' "$file")
[ "$named" = "$pinned" ] || {
	echo "security-insights: $file names schema $named, tools/lint/tools.txt pins $pinned" >&2
	exit 1
}
# cue loads a schema by its extension; the fetched file has none.
dir=target/lint/security-insights
rm -rf "$dir"
mkdir -p "$dir"
cp "$schema" "$dir/schema.cue"
# -c: a required field left out is a failure, not an incomplete value that vet lets pass.
"$cue" vet -c -d '#SecurityInsights' "$dir/schema.cue" "$file"
echo "security-insights: $file is valid against schema $pinned"
