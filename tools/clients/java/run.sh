#!/bin/sh
# The Java scenario of variant $1 at version $2:
#   client  the Java client $2 against the server MS_HOST:MS_PORT
#   tc1     Testcontainers' `org.testcontainers:mockserver` $2 (1.x), with client 9.4.1, starting the image MS_IMAGE
#   tc2     Testcontainers' `org.testcontainers:testcontainers-mockserver` $2 (2.x), with client 9.4.1, starting MS_IMAGE
#   mstc    MockServer's `org.mock-server:mockserver-testcontainers` $2, with its own client, starting MS_IMAGE
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R "$here/pom.xml" "$here/src" "$work/"
cd "$work"
case "$1" in
tc1) set -- -Dvariant=tc1 -Dtc1.version="$2" ;;
tc2) set -- -Dvariant=tc2 -Dtc2.version="$2" ;;
client | mstc) set -- -Dvariant="$1" -Dmockserver.version="$2" ;;
*)
	echo "run.sh: unknown variant $1" >&2
	exit 2
	;;
esac
# Maven's downloads from Central now and then fail ("No plugin found for prefix", "Could not transfer"): try again.
attempt=1
while :; do
	rc=0
	mvn -B -q -U "$@" compile org.codehaus.mojo:exec-maven-plugin:3.5.0:java > "$work/mvn.log" 2>&1 || rc=$?
	cat "$work/mvn.log"
	[ $rc -eq 0 ] && exit 0
	if [ $attempt -lt 5 ] && grep -q "No plugin found\|Could not transfer\|Could not resolve\|Could not find artifact\|could not be resolved\|Connection reset" "$work/mvn.log"; then
		attempt=$((attempt + 1))
		sleep $((attempt * 20))
		continue
	fi
	exit $rc
done
