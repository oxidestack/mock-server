#!/usr/bin/env bash
# Two revisions of ours under the same load, over HTTP/3 by default: builds the image of each revision
# bench/ab-revisions.env names from a `git worktree` of it, runs bench/run.sh with both in alternating order, and
# writes the comparison (bench/ab.py) to $RUN_DIR/ab.md. bench/README.md, "Comparing two revisions".
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
# shellcheck source=ab-revisions.env
. "$here/ab-revisions.env"

PREFIX=${BENCH_PREFIX:-mock-server-bench-h3}
BASE_IMAGE=${BASE_IMAGE:-$PREFIX:base}
IMAGE=${IMAGE:-$PREFIX:head}
LTO=${LTO:-}                                     # a smoke test's `thin`; empty builds as the image is published
SKIP_BUILD=${SKIP_BUILD:-}                       # 1: both images are there already
RUN_DIR=${RUN_DIR:-$here/runs/$(date -u +%Y%m%dT%H%M%SZ)}
WORK=$(mktemp -d "${AB_TMP:-${TMPDIR:-/tmp}}/ab.XXXXXX")

cleanup() {
  local tree
  for tree in "$WORK"/base "$WORK"/head; do
    [ ! -d "$tree" ] || git -C "$root" worktree remove --force "$tree"
  done
  rm -rf "$WORK"
}
trap cleanup EXIT

build() {  # side revision image
  local side=$1 rev=$2 image=$3
  git -C "$root" worktree add -q --detach "$WORK/$side" "$rev"
  # The Dockerfile's target cache mount would be shared by the two builds, and cargo, which goes by modification times,
  # could take the first revision's artefacts for the second's: each side compiles from nothing.
  awk -v lto="$LTO" '
    /--mount=type=cache,target=\/src\/target/ { dropped = 1; next }
    { print }
    lto != "" && /^ARG CARGO_FEATURES=/ { print "ENV CARGO_PROFILE_IMAGE_LTO=" lto }
    END { exit !dropped }
  ' "$WORK/$side/Dockerfile" >"$WORK/Dockerfile.$side" ||
    { echo "the Dockerfile of $rev has no target cache mount: review how bench/ab.sh builds it" >&2; exit 1; }
  docker build -f "$WORK/Dockerfile.$side" --build-arg "MOCK_SERVER_GIT_HASH=${rev:0:8}" \
    --label "org.opencontainers.image.revision=$rev" -t "$image" "$WORK/$side"
}
if [ -z "$SKIP_BUILD" ]; then
  build base "$BASE_REV" "$BASE_IMAGE"
  build head "$HEAD_REV" "$IMAGE"
fi

# One CPU for the server, so that it and not the load generator is what limits the rate (ab.py prints how busy it was).
BENCH_PREFIX=$PREFIX BASE_IMAGE=$BASE_IMAGE IMAGE=$IMAGE RUN_DIR=$RUN_DIR \
  HTTP=${HTTP:-3} SERVERS="base ours" OURS_CONFIGS=default CPUS=${CPUS:-1} ROUNDS=${ROUNDS:-10} \
  LEVELS="${LEVELS:-WARN INFO}" EXPECTATIONS="${EXPECTATIONS:-1}" REQUESTS="${REQUESTS:-matched json}" \
  WARMUP=${WARMUP:-5} DURATION=${DURATION:-20} \
  NOTE="${NOTE:+$NOTE }base is ${BASE_REV:0:9}, head is ${HEAD_REV:0:9}${LTO:+, both built with $LTO LTO}." \
  bash "$here/run.sh"
python3 "$here/ab.py" "$RUN_DIR" | tee "$RUN_DIR/ab.md"
