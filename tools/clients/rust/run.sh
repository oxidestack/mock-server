#!/bin/sh
# The Rust client at version $1 (crates.io `mockserver-client`) against the server MS_HOST:MS_PORT.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cp "$here/src/main.rs" "$work/src/"
cat > "$work/Cargo.toml" << EOF
[package]
name = "smoke"
version = "0.0.0"
edition = "2021"

[dependencies]
mockserver-client = "=$1"
EOF
cd "$work"
cargo run --quiet
