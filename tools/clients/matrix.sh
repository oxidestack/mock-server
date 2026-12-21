#!/bin/sh
# One cell of the client compatibility matrix: client $1 at version $2 runs its smoke scenario against this
# project's image and, as the control, against MockServer's own image, each in a container of its own.
#
#   sh tools/clients/matrix.sh <client> <version> [<reported-version>]
#
# Clients: java, node, python, ruby, go, dotnet, php, rust (the language's MockServer client), and the Java
# Testcontainers modules testcontainers-1x (`org.testcontainers:mockserver`, with client 9.4.0), testcontainers-2x
# (`org.testcontainers:testcontainers-mockserver`, with client 9.4.0) and mockserver-testcontainers (MockServer's
# own, with its own client). Each scenario is tools/clients/README.md's: reset, create an expectation, send a matching
# request, verify it, clear it, reset.
#
# Environment: OURS_IMAGE (default mock-server-ci:<arch>); ORACLE_IMAGE (default the one oracle.env pins). Needs
# Docker, curl and the client's toolchain. Prints `RESULT <client> <version> ours=<pass|fail> oracle=<pass|fail>`.
# With a third argument (java only: its client starts nothing itself) this project's image runs with
# `MOCKSERVER_REPORTED_VERSION=<reported-version>` and the cell is labelled `java-reportedVersion`; the control runs
# unchanged, as MockServer's image has no such setting.
# Exit 0: ours passed (the control's outcome is only reported: a client that MockServer's own image refuses is no
# finding about this one), or both refused the client by its version check alone (a Java client of another
# major.minor, refused by MockServer's image the same way: the reportedVersion cells cover it); 1: ours failed;
# 2: usage.
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
client=${1:?client} version=${2:?version} reported=${3:-}
if [ -n "$reported" ] && [ "$client" != java ]; then
	echo "matrix.sh: a reported version applies to the java client only" >&2
	exit 2
fi
label=$client
[ -n "$reported" ] && label=java-reportedVersion

case "$(uname -m)" in
aarch64 | arm64) arch=arm64 ;;
*) arch=amd64 ;;
esac
OURS_IMAGE=${OURS_IMAGE:-mock-server-ci:$arch}
if [ -z "${ORACLE_IMAGE:-}" ]; then
	ORACLE_IMAGE=$(sed -n 's/^ORACLE_IMAGE=//p' "$ROOT/oracle.env")
fi

case "$client" in
java) run="sh $ROOT/tools/clients/java/run.sh client $version" ;;
testcontainers-1x) run="sh $ROOT/tools/clients/java/run.sh tc1 $version" ;;
testcontainers-2x) run="sh $ROOT/tools/clients/java/run.sh tc2 $version" ;;
mockserver-testcontainers) run="sh $ROOT/tools/clients/java/run.sh mstc $version" ;;
node | python | ruby | go | dotnet | php | rust) run="sh $ROOT/tools/clients/$client/run.sh $version" ;;
*)
	echo "matrix.sh: unknown client $client" >&2
	exit 2
	;;
esac

names=""
cleanup() {
	for n in $names; do docker rm -f -v "$n" > /dev/null 2>&1; done
	return 0
}
trap cleanup EXIT

# Runs the scenario against image $2 as target $1; sets the variable `<target>_result`.
attempt() {
	target=$1 image=$2
	name="clients-$target-$$"
	names="$names $name"
	setting=""
	if [ "$target" = ours ] && [ -n "$reported" ]; then setting="-e MOCKSERVER_REPORTED_VERSION=$reported"; fi
	# shellcheck disable=SC2086
	if ! docker run -d --name "$name" $setting -p 127.0.0.1::1080 "$image" > /dev/null; then
		echo "== $target: the container did not start"
		eval "${target}_result=fail"
		return
	fi
	port=$(docker port "$name" 1080/tcp | sed -n '1s/.*://p')
	i=0
	until curl -sf -m 3 -X PUT "http://127.0.0.1:$port/mockserver/status" > /dev/null; do
		i=$((i + 1))
		if [ $i -gt 60 ]; then
			echo "== $target: no answer from the server after 60 s"
			docker logs "$name" 2>&1 | tail -20
			eval "${target}_result=fail"
			return
		fi
		sleep 1
	done
	echo "== $target ($image) on port $port"
	# both outcomes are kept: the exit below tells a version refusal from any other failure
	if MS_HOST=127.0.0.1 MS_PORT=$port MS_IMAGE=$image $run > "$tmp/$target.log" 2>&1; then
		eval "${target}_result=pass"
	else
		eval "${target}_result=fail"
	fi
	cat "$tmp/$target.log"
	docker rm -f -v "$name" > /dev/null 2>&1
}

tmp=$(mktemp -d)
ours_result=fail oracle_result=fail
attempt ours "$OURS_IMAGE"
attempt oracle "$ORACLE_IMAGE"
echo "RESULT $label $version ours=$ours_result oracle=$oracle_result"
refusal='major and minor versions do not match server version'
if [ "$ours_result" = fail ] && [ "$oracle_result" = fail ] && grep -q "$refusal" "$tmp/ours.log" 2>/dev/null \
	&& grep -q "$refusal" "$tmp/oracle.log" 2>/dev/null; then
	echo "RESULT $label $version refused by the client's version check, as MockServer's image refuses it"
	rm -rf "$tmp"
	exit 0
fi
rm -rf "$tmp"
[ "$ours_result" = pass ]
