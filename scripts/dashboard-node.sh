#!/usr/bin/env bash
# Installs node <version> from nodejs.org under <install dir> unless it is there already, as frontend-maven-plugin does,
# checked against the release's SHASUMS256.txt, and prints its bin directory. scripts/build-dashboard.sh runs it for
# DASHBOARD_NODE=download, and CI's dashboard-browser job for Playwright.
#
#     scripts/dashboard-node.sh <version> <install dir>
#
# A missing prerequisite (curl, a build for this system) exits 2 with a `missing: …` line on stderr.
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: $0 <version> <install dir>" >&2; exit 1; }
version=$1
install=$2

missing() { echo "missing: $*" >&2; exit 2; }

case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) missing "a nodejs.org build for $(uname -s)" ;; esac
case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) missing "a nodejs.org build for $(uname -m)" ;; esac
name="node-v$version-$os-$arch"
if [ ! -x "$install/$name/bin/node" ]; then
    command -v curl > /dev/null || missing "curl on PATH (to download node)"
    mkdir -p "$install"
    echo "downloading $name from nodejs.org into $install" >&2
    curl -fsSL -o "$install/$name.tar.gz" "https://nodejs.org/dist/v$version/$name.tar.gz"
    expected=$(curl -fsSL "https://nodejs.org/dist/v$version/SHASUMS256.txt" | awk -v f="$name.tar.gz" '$2 == f {print $1}')
    if command -v sha256sum > /dev/null; then
        actual=$(sha256sum "$install/$name.tar.gz" | cut -d' ' -f1)
    else
        actual=$(shasum -a 256 "$install/$name.tar.gz" | cut -d' ' -f1)
    fi
    [ -n "$expected" ] && [ "$expected" = "$actual" ] || { echo "checksum mismatch for $name.tar.gz" >&2; exit 1; }
    tar -C "$install" -xzf "$install/$name.tar.gz"
    rm "$install/$name.tar.gz"
fi
echo "$install/$name/bin"
