#!/bin/sh
# Differential fuzz of src/matcher/java_pattern against java.util.regex on the oracle image's JVM.
# Usage: run.sh [SEED] [COUNT], or run.sh sweep SEED; the work files stay in $JAVA_REGEX_WORK. Needs docker and a javac of the image's JDK
# version or newer ($JAVAC).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
seed=${1:-1}
count=${2:-100000}
work=${JAVA_REGEX_WORK:-$HOME/.heavy/java-regex-fuzz}
image=${JAVA_REGEX_IMAGE:-mockserver/mockserver:mockserver-9.4.1}
mkdir -p "$work/classes"
"${JAVAC:-javac}" -d "$work/classes" "$here/RegexCases.java"
if [ "$seed" = sweep ]; then
    python3 "$here/gen.py" sweep "$count" >"$work/cases-$seed"
else
    python3 "$here/gen.py" "$seed" "$count" >"$work/cases-$seed"
fi
docker run --rm -i --name "${JAVA_REGEX_CONTAINER:-java-regex-fuzz}" -v "$work/classes:/classes:ro" \
    --entrypoint java "$image" -cp /classes RegexCases <"$work/cases-$seed" >"$work/jvm-$seed"
(cd "$here/../.." && JAVA_REGEX_CASES="$work/cases-$seed" JAVA_REGEX_RESULTS="$work/port-$seed" CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
    cargo test --release --lib -q matcher::java_pattern::diff::cases -- --ignored --exact)
python3 "$here/compare.py" "$work/cases-$seed" "$work/jvm-$seed" "$work/port-$seed" "${SHOW:-40}"
