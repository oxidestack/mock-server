#!/bin/sh
# The PHP client at version $1 (Packagist `mock-server/mockserver-client`) against the server MS_HOST:MS_PORT.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
composer require --quiet --no-interaction --no-progress "mock-server/mockserver-client:$1"
cp "$here/smoke.php" .
php smoke.php
