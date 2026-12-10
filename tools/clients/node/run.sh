#!/bin/sh
# The Node client at version $1 (npm `mockserver-client`) against the server MS_HOST:MS_PORT.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
npm init -y > /dev/null
npm install --no-audit --no-fund --silent "mockserver-client@$1"
cp "$here/smoke.js" .
node smoke.js
