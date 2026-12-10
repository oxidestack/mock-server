#!/bin/sh
# The Python client at version $1 (PyPI `mockserver-client`) against the server MS_HOST:MS_PORT.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
python3 -m venv "$work/venv"
"$work/venv/bin/pip" install --quiet --disable-pip-version-check "mockserver-client==$1"
"$work/venv/bin/python" "$here/smoke.py"
