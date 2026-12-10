#!/bin/sh
# The Ruby client at version $1 (gem `mockserver-client`) against the server MS_HOST:MS_PORT. 5.x is an OpenAPI
# generated client with its own API (smoke5.rb); 6.x and later share one (smoke.rb).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GEM_HOME="$work/gems"
gem install --no-document --silent "mockserver-client" -v "$1"
case "$1" in
5.*) script=smoke5.rb ;;
*) script=smoke.rb ;;
esac
ruby "$here/$script"
