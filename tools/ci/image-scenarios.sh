#!/bin/sh
# Replays the oracle's golden scenarios (tests/scenarios, and the harvested cases under tests/scenarios/upstream)
# against a built image, as tests/oracle.rs replays them against an in-process server: every answer is compared with
# the golden, under the same skips (skips-rs.txt) and divergences. The test binary reaches the image by URL
# (MOCK_SERVER_REPLAY_TARGET, documented at `ImageReplay` in tests/oracle.rs):
#
# - two sets of shared servers (the top-level scenarios', the harvested cases'), containers of the image with `tests/files` (read-only) and `target/scratch` mounted at their
#   own paths and the processors and heap the oracle sizes itself from (oracle.env), serve the scenarios that need no
#   server of their own;
# - a scenario that does ("properties", "env", "isolated", a peer) gets containers the test starts from the same image,
#   as recording starts the oracle's.
#
#   sh tools/ci/image-scenarios.sh <image>
#
# The scenarios whose steps are timed within a second or a few hundred milliseconds (`timing_tight` in tests/oracle.rs)
# replay last, one at a time, with no other scenario running; the rest replay WORKERS at once.
#
# Left out (named on stderr): the callback-class scenarios, which run in-process only, and the `"image": "clustered"`
# ones unless CLUSTERED_IMAGE names the clustered target's image.
#
# Needs Docker, jq, a Rust toolchain that builds the workspace and, on Linux, sudo. Environment: SERVERS, the number of shared servers in each set
# (default 4); WORKERS, how many scenarios replay at once (default 8); CLUSTERED_IMAGE. Everything it starts is named
# mock-server-image-scenarios-<pid> and removed at exit. Exit 0: every scenario answered as its golden says.
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
[ "$#" -eq 1 ] || {
	echo "usage: sh tools/ci/image-scenarios.sh <image>" >&2
	exit 2
}
image=$1
SERVERS=${SERVERS:-4}
WORKERS=${WORKERS:-8}
prefix="mock-server-image-scenarios-$$"
# the processors and heap the oracle's defaults derive from, which the image's own derive from too
# shellcheck disable=SC1091
. ./oracle.env

say() { echo "image-scenarios: $*" >&2; }

cleanup() {
	# the shared servers and every container the test started under this prefix
	ids=$(docker ps -aq --filter "name=$prefix") || true
	# shellcheck disable=SC2086 # container ids
	[ -z "$ids" ] || docker rm -f -v $ids > /dev/null 2>&1 || true
}
trap cleanup EXIT

# {{scratch}}: a container writes into it as its own user
mkdir -p target/scratch
chmod a+rwx target/scratch
# one set of shared servers for the top-level scenarios and one for the harvested cases, as the in-process replay has
start_shared() {
	set=$1
	list=""
	i=0
	while [ "$i" -lt "$SERVERS" ]; do
		docker run -d --rm --name "$prefix-$set-$i" -p 127.0.0.1::1080 \
			-e "JDK_JAVA_OPTIONS=-XX:ActiveProcessorCount=$ORACLE_ACTIVE_PROCESSORS -Xmx$ORACLE_MAX_HEAP_BYTES" \
			--mount "type=bind,\"source=$ROOT/tests/files\",\"target=$ROOT/tests/files\",readonly" \
			--mount "type=bind,\"source=$ROOT/target/scratch\",\"target=$ROOT/target/scratch\"" \
			"$image" > /dev/null
		port=$(docker port "$prefix-$set-$i" 1080/tcp | head -n 1 | sed 's/.*://')
		list="${list:+$list,}http://127.0.0.1:$port"
		i=$((i + 1))
	done
	for url in $(echo "$list" | tr ',' ' '); do
		n=0
		until [ "$(curl -s -o /dev/null -w '%{http_code}' -X PUT "$url/mockserver/status")" = 200 ]; do
			n=$((n + 1))
			[ "$n" -lt 60 ] || {
				say "$url does not answer after 60 s"
				exit 1
			}
			sleep 1
		done
	done
	echo "$list"
}
urls=$(start_shared top)
upstream_urls=$(start_shared upstream)

# The test binary is built as the caller and, on Linux, run as root: a container writes the files a scenario reads back
# and deletes (`{{scratch}}`) as the image's user, whom the host's user may not overwrite (Docker on macOS maps owners).
bin=$(cargo test --locked --test oracle --no-run --message-format=json | jq -r 'select(.executable != null and .target.name == "oracle") | .executable')
[ -n "$bin" ] || {
	say "no oracle test binary"
	exit 1
}
as_root=""
if [ "$(uname -s)" = Linux ] && [ "$(id -u)" != 0 ]; then as_root="sudo -E"; fi

say "replaying against $image on $urls and $upstream_urls (load average $(cut -d' ' -f1-3 /proc/loadavg 2> /dev/null || echo n/a), $(nproc 2> /dev/null || echo '?') CPUs)"
# shellcheck disable=SC2086 # `sudo -E` or nothing
MOCK_SERVER_REPLAY_TARGET=$urls MOCK_SERVER_REPLAY_UPSTREAM_TARGET=$upstream_urls MOCK_SERVER_REPLAY_IMAGE=$image MOCK_SERVER_REPLAY_WORKERS=$WORKERS \
	MOCK_SERVER_ORACLE_NAME=$prefix ${CLUSTERED_IMAGE:+MOCK_SERVER_REPLAY_CLUSTERED_IMAGE=$CLUSTERED_IMAGE} \
	$as_root "$bin" --nocapture scenarios_match_the_oracle
say "passed (load average now $(cut -d' ' -f1-3 /proc/loadavg 2> /dev/null || echo n/a))"
