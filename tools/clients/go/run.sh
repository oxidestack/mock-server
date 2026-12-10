#!/bin/sh
# The Go client at version $1 (module mockserver-client-go/v9, tag v$1) against the server MS_HOST:MS_PORT.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mod=github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9
cp "$here/smoke.go" "$work/"
cd "$work"
go mod init smoke > /dev/null 2>&1
go get "$mod@v$1"
go run .
