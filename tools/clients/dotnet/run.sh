#!/bin/sh
# The .NET client at version $1 (NuGet `MockServerClient`) against the server MS_HOST:MS_PORT.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$here/Smoke.csproj" "$here/Program.cs" "$work/"
cd "$work"
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
dotnet run -v q -p:MockServerVersion="$1"
