#!/bin/sh
# The README's quick start against an image, as a reader types it. Reads README.md's "Quick start" section (its ```sh
# blocks, not a copy of them): the one `docker run` line of the first block, run with the registry reference swapped
# for IMAGE; then, once the container is healthy, the second block as it is, every line of it. The last line's comment
# says what the reader should see (`# 200, world`): that status and that body are expected of the last `curl`.
# Exits non-zero on any difference; the container is always removed.
#
#   sh tools/ci/quickstart.sh IMAGE [README]     (`make image-quickstart`; README defaults to README.md)
#
# What is added to the README's lines, and why: `--detach --name <name>` after `docker run` (the README runs it in a
# terminal of its own; this needs the name to wait for it and remove it). Every flag the README gives is kept, so a
# port or a flag the image does not serve fails here.
#
# Where the curls run. The `docker run` publishes on the Docker host. On Linux (the CI image job, on the runner) that
# host is this one, so the block runs here. Anywhere else (macOS) the Docker host is a VM whose published ports are
# forwarded to this machine's loopback by the Docker VM, so it runs here too.
#
# Environment: READY_TIMEOUT=<s> (default 60).
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=${1:?usage: sh tools/ci/quickstart.sh IMAGE [README]}
README=${2:-$ROOT/README.md}
READY_TIMEOUT=${READY_TIMEOUT:-60}
# The registry reference the README names, whatever its tag.
REGISTRY=quay.io/oxidestack/mock-server:
NAME=mock-server-quickstart-$$

fail() {
	echo "FAIL    $*"
	exit 1
}

[ -f "$README" ] || fail "no $README"
docker image inspect "$IMAGE" > /dev/null 2>&1 || {
	echo "no image $IMAGE (make image)"
	exit 2
}

# The Quick start section's ```sh block number $1 (1, 2, …), as it is.
block() {
	awk -v want="$1" '
		/^## / { in_section = ($0 == "## Quick start") }
		in_section && /^```/ { if (fence) fence = 0; else if ($0 == "```sh") { fence = 1; n++ } ; next }
		in_section && fence && n == want { print }
	' "$README"
}
RUN=$(block 1)
CALLS=$(block 2)
[ "$(printf '%s\n' "$RUN" | grep -c .)" = 1 ] || fail "$README: the quick start's first block is not one docker line: $RUN"
[ -n "$CALLS" ] || fail "$README: the quick start has no second block (the curls)"
[ -z "$(block 3)" ] || fail "$README: the quick start has more than two sh blocks; this replays two"
echo "README  $RUN"
printf '%s\n' "$CALLS" | sed 's/^/README  /'

# What the reader is told to expect: the last line's comment, `# <status>, <body>`.
expect=$(printf '%s\n' "$CALLS" | tail -n 1 | sed -n 's/.*#[[:space:]]*\([0-9][0-9][0-9]\),[[:space:]]*\(.*[^[:space:]]\)[[:space:]]*$/\1 \2/p')
[ -n "$expect" ] || fail "$README: the quick start's last line has no '# <status>, <body>' comment"
want_status=${expect%% *}
want_body=${expect#* }

# The docker run: its words as the shell splits them, the registry reference swapped for IMAGE.
eval "set -- $RUN"
[ "$1 $2" = "docker run" ] || fail "not a docker run: $RUN"
shift 2
run_args=""
swapped=0
for word in "$@"; do
	case "$word" in
	"$REGISTRY"*)
		word=$IMAGE
		swapped=1
		;;
	esac
	run_args="$run_args '$(printf '%s' "$word" | sed "s/'/'\\\\''/g")'"
done
[ "$swapped" = 1 ] || fail "$README: the docker run names no $REGISTRY<tag>"

WORK=$(mktemp -d)
cleanup() {
	docker rm -f -v "$NAME" > /dev/null 2>&1
	rm -rf "$WORK"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "run     docker run --detach --name $NAME$run_args"
eval "docker run --detach --name $NAME$run_args" > "$WORK/run.log" 2>&1 || {
	cat "$WORK/run.log"
	fail "the quick start's docker run did not start against $IMAGE"
}

# "Once it has started": the image's own health check.
start=$(date +%s)
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$NAME" 2> /dev/null)" = healthy ]; do
	if [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2> /dev/null)" != true ]; then
		docker logs --tail 20 "$NAME" 2>&1
		fail "the container stopped before it was healthy"
	fi
	[ $(($(date +%s) - start)) -lt "$READY_TIMEOUT" ] || {
		docker logs --tail 20 "$NAME" 2>&1
		fail "not healthy within ${READY_TIMEOUT}s"
	}
	sleep 1
done
echo "ok      healthy after $(($(date +%s) - start))s"

# The second block as the reader pastes it, in a shell that stops at the first failing line.
printf 'set -e\n%s\n' "$CALLS" > "$WORK/calls.sh"
(cd "$WORK" && sh calls.sh) > "$WORK/out" 2> "$WORK/err" || {
	cat "$WORK/out" "$WORK/err"
	docker logs --tail 20 "$NAME" 2>&1
	fail "the quick start's curls failed"
}
# The last curl is `curl -i`: its status line and, after the blank line, its body. The curl before it prints its
# answer with no newline at the end, so the status line may follow it on the same line.
tr -d '\r' < "$WORK/out" | awk '
	{ i = index($0, "HTTP/") }
	i && !in_head { in_head = 1; split(substr($0, i), f, " "); print f[2] > "/dev/stderr"; next }
	in_head && !in_body && $0 == "" { in_body = 1; next }
	in_body { print }
' > "$WORK/body" 2> "$WORK/status"
status=$(cat "$WORK/status")
body=$(cat "$WORK/body")
[ "$status" = "$want_status" ] || {
	cat "$WORK/out"
	fail "the quick start's last curl answered $status, the README says $want_status"
}
[ "$body" = "$want_body" ] || {
	cat "$WORK/out"
	fail "the quick start's last curl answered '$body', the README says '$want_body'"
}
echo "ok      the quick start's last curl: $status, $body"
