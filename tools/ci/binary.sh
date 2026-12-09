#!/bin/sh
# The release's standalone executables (.github/workflows/release.yml): `mock-server` for linux-amd64, linux-arm64,
# macos-arm64 and macos-x86_64, each built and smoke-tested on a runner of its own platform (never emulated), packed
# as mock-server-<version>-<target>.tar.gz, with a SHA-256 sum and SBOMs beside it. The GitHub release signs and
# attests each of those files as it does the image's SBOMs.
#
#   sh tools/ci/binary.sh extract <image> <directory>
#       Linux: copies /mock-server out of <image> (the image tools/ci/image-job.sh built and tested) into
#       <directory>. The image's binary is the one release build of Linux: static, musl, the `image` profile, built
#       with cargo-auditable and the dashboard embedded (Dockerfile); prints its path.
#   sh tools/ci/binary.sh build <directory>
#       macOS: builds the binary as the Dockerfile's build stage does: the dashboard bundle (scripts/build-dashboard.sh,
#       node from nodejs.org at dashboard-ui/.nvmrc's version), then `cargo auditable build --profile image --locked`
#       with cargo-auditable at the Dockerfile's version and the commit build.rs reports; copies it into <directory>
#       and prints its path. Needs rustup's cargo.
#   sh tools/ci/binary.sh smoke <binary>
#       Runs it as a user would: `--version` names MockServer's version; the server starts on a free port and answers
#       `PUT /mockserver/status` with 200, and the dashboard is embedded (`GET /mockserver/dashboard/index.html`). On
#       Linux it also has no program interpreter: it is static.
#   sh tools/ci/binary.sh package <binary> <version> <target> <directory>
#       Packs <directory>/mock-server-<version>-<target>.tar.gz: one directory of that name holding the binary,
#       LICENSE, NOTICE and DASHBOARD-THIRD-PARTY-NOTICES.txt (what the image carries in /licenses); prints its path.
#   sh tools/ci/binary.sh describe <archive>...
#       Linux, Docker: writes beside each archive <archive>.sha256 (`sha256sum -c` reads it) and its SBOMs,
#       mock-server-<version>-<target>.spdx.json and .cdx.json (syft, the image job's, on the unpacked binary), and
#       checks they list the crates the binary was built from (cargo-auditable's list, in an ELF or a Mach-O binary).
#
# Exit 0: done; 1: a step failed; 2: usage.
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)

# syft v1.42.0, by the digest of its multi-architecture index: tools/ci/image-job.sh's.
SYFT=$(sed -n 's/^SYFT=//p' "$ROOT/tools/ci/image-job.sh")

usage() {
	sed -n '7,29p' "$0" >&2
	exit 2
}

say() { echo "binary: $*" >&2; }

# sha256 <file>: its hex digest, with whichever tool this system has.
sha256() {
	if command -v sha256sum > /dev/null; then
		sha256sum "$1" | cut -d' ' -f1
	else
		shasum -a 256 "$1" | cut -d' ' -f1
	fi
}

[ $# -ge 1 ] || usage
cmd=$1
shift
case $cmd in
extract)
	[ $# -eq 2 ] || usage
	image=$1 out=$2
	mkdir -p "$out"
	name="mock-server-binary-extract-$$"
	docker create --name "$name" "$image" > /dev/null
	trap 'docker rm -f -v "$name" > /dev/null 2>&1 || true' EXIT
	docker cp "$name:/mock-server" "$out/mock-server" > /dev/null
	chmod 755 "$out/mock-server"
	echo "$out/mock-server"
	;;
build)
	[ $# -eq 1 ] || usage
	out=$1
	[ "$(uname -s)" = Darwin ] || {
		say "build is for macOS; Linux's binary is the image's (extract)"
		exit 2
	}
	cd "$ROOT"
	auditable=$(sed -n 's/.*cargo install cargo-auditable --version \([^ ]*\) .*/\1/p' Dockerfile)
	[ -n "$auditable" ] || {
		say "the Dockerfile installs no cargo-auditable version"
		exit 1
	}
	work=${CARGO_TARGET_DIR:-$ROOT/target}/binary
	mkdir -p "$work" "$out"
	say "the dashboard bundle"
	# The bundle's notices go to the working directory: the archive carries the tracked file
	# (dashboard-ui/THIRD-PARTY-NOTICES.txt), as the image does.
	DASHBOARD_NODE=download DASHBOARD_OUT="$work/dashboard" DASHBOARD_NOTICES="$work/notices.txt" \
		bash scripts/build-dashboard.sh >&2
	[ -f "$work/dashboard/index.html" ] || {
		say "no dashboard bundle in $work/dashboard"
		exit 1
	}
	say "cargo-auditable $auditable"
	cargo install cargo-auditable --version "$auditable" --locked >&2
	say "cargo auditable build --profile image"
	MOCK_SERVER_DASHBOARD_DIR="$work/dashboard" MOCK_SERVER_GIT_HASH=$(git rev-parse --short=8 HEAD) \
		cargo auditable build --profile image --locked >&2
	cp "${CARGO_TARGET_DIR:-$ROOT/target}/image/mock-server" "$out/mock-server"
	echo "$out/mock-server"
	;;
smoke)
	[ $# -eq 1 ] || usage
	bin=$1
	[ -x "$bin" ] || {
		say "no executable $bin"
		exit 1
	}
	if [ "$(uname -s)" = Linux ]; then
		if readelf -lW "$bin" | grep -q 'program interpreter'; then
			say "$bin is dynamically linked:"
			readelf -lW "$bin" | grep 'program interpreter' >&2
			exit 1
		fi
	fi
	version=$("$bin" --version)
	case $version in
	"MockServer "[0-9]*) say "--version: $version" ;;
	*)
		say "--version printed '$version'"
		exit 1
		;;
	esac
	port=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
	log=$(mktemp)
	"$bin" -serverPort "$port" > "$log" 2>&1 &
	pid=$!
	trap 'kill "$pid" 2> /dev/null || true; rm -f "$log"' EXIT
	i=0
	until status=$(curl -s -o /dev/null -w '%{http_code}' -X PUT "http://127.0.0.1:$port/mockserver/status") &&
		[ "$status" = 200 ]; do
		i=$((i + 1))
		if [ "$i" -ge 60 ] || ! kill -0 "$pid" 2> /dev/null; then
			cat "$log" >&2
			say "PUT /mockserver/status did not answer 200 within 60 s (last: ${status:-none})"
			exit 1
		fi
		sleep 1
	done
	say "PUT /mockserver/status: 200 on port $port"
	status=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/mockserver/dashboard/index.html")
	[ "$status" = 200 ] || {
		say "GET /mockserver/dashboard/index.html answered $status: no dashboard embedded"
		exit 1
	}
	say "GET /mockserver/dashboard/index.html: 200"
	kill "$pid"
	wait "$pid" 2> /dev/null || true
	;;
package)
	[ $# -eq 4 ] || usage
	bin=$1 version=$2 target=$3 out=$4
	name="mock-server-$version-$target"
	mkdir -p "$out"
	stage=$(mktemp -d)
	trap 'rm -rf "$stage"' EXIT
	mkdir "$stage/$name"
	cp "$bin" "$stage/$name/mock-server"
	chmod 755 "$stage/$name/mock-server"
	cp "$ROOT/LICENSE" "$ROOT/NOTICE" "$stage/$name/"
	cp "$ROOT/dashboard-ui/THIRD-PARTY-NOTICES.txt" "$stage/$name/DASHBOARD-THIRD-PARTY-NOTICES.txt"
	# COPYFILE_DISABLE: macOS's tar adds no AppleDouble (._*) files.
	(cd "$stage" && COPYFILE_DISABLE=1 tar -czf "$name.tar.gz" "$name")
	chmod 644 "$stage/$name.tar.gz"
	mv "$stage/$name.tar.gz" "$out/"
	echo "$out/$name.tar.gz"
	;;
describe)
	[ $# -ge 1 ] || usage
	for archive in "$@"; do
		case $archive in
		*.tar.gz) ;;
		*)
			say "not an archive: $archive"
			exit 1
			;;
		esac
		dir=$(cd "$(dirname "$archive")" && pwd)
		base=$(basename "$archive" .tar.gz)
		(cd "$dir" && printf '%s  %s\n' "$(sha256 "$base.tar.gz")" "$base.tar.gz" > "$base.tar.gz.sha256")
		unpacked=$(mktemp -d "$dir/.unpacked.XXXXXX")
		tar -xzf "$archive" -C "$unpacked"
		[ -x "$unpacked/$base/mock-server" ] || {
			say "$archive holds no $base/mock-server"
			exit 1
		}
		# syft runs as the caller, and its image leaves /tmp (its unpacking room) and $HOME (its cache) to root only.
		docker run --rm --name "mock-server-binary-syft-$$" --user "$(id -u):$(id -g)" --tmpfs /tmp:rw,mode=1777 \
			-e XDG_CACHE_HOME=/tmp/cache -v "$unpacked/$base:/in:ro" -v "$dir:/out" "$SYFT" \
			scan file:/in/mock-server --source-name "$base" -q \
			-o "spdx-json=/out/$base.spdx.json" -o "cyclonedx-json=/out/$base.cdx.json"
		rm -rf "$unpacked"
		# An SBOM is only worth shipping if it sees the binary's crates; without cargo-auditable's list it sees none.
		for f in "$dir/$base.spdx.json" "$dir/$base.cdx.json"; do
			for crate in tokio hyper; do
				grep -q "\"$crate\"" "$f" || {
					say "$f lists no $crate"
					exit 1
				}
			done
		done
		say "$base: sha256 $(cut -d' ' -f1 "$dir/$base.tar.gz.sha256"), SBOMs written"
	done
	;;
*) usage ;;
esac
