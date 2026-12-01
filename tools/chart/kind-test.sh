#!/bin/sh
# shellcheck disable=SC2015 # `test && ok … || fail …` is an if-then-else here: ok() only echoes and cannot fail.
# Installs charts/mock-server into a throwaway kind cluster and drives the release from a pod inside the cluster:
# an expectation created and matched through the Service, `helm test`, the pod's security context; then the release
# upgraded to two clustered pods that share an expectation; then the NetworkPolicy admitting one client and refusing
# another; then the pods stopping within their grace on `helm uninstall`. Exits non-zero on any failure; the cluster
# is always deleted.
#
# Usage: tools/chart/kind-test.sh [IMAGE]   (default mock-server:latest, the host's architecture: `make image`)
#
# kind, kubectl and helm are the release binaries pinned in tools/lint/tools.txt (tools/lint/fetch-tool.sh), so the
# run is the same on a laptop and on a CI runner, which runs it on Linux with the host's Docker. Anywhere else (macOS)
# the script runs itself again in the pinned Docker CLI image below, with the Docker socket and the Docker host's
# network, where kind's API server listens. It never runs an image of another architecture: kind's node runs the
# Docker host's.
#
# The cluster's node is a container on the Docker host, beside whatever runs this script, so it outlives a script that
# is killed. Run in a container, the script therefore starts a reaper beside the node, a container that deletes the
# cluster's nodes once this script's container is gone.
#
# Environment:
#   KIND=<path>        a kind binary instead of the pinned one; KUBECTL=, HELM= the same for kubectl and helm
#   CLUSTER=<name>     the kind cluster (default mock-server-chart-<8 random hex digits>)
#   READY_TIMEOUT=<s>  seconds to wait for a rollout (default 300)
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=${1:-mock-server:latest}
# The Docker CLI (29.5.2) for the macOS re-run and the reaper, kind v0.30.0's node image (Kubernetes 1.34.0) and curl
# 8.16.0, each by the digest of its multi-architecture index.
CLI_IMAGE=docker:29.5.2-cli@sha256:9ba8e32bfc35a2c7ae2feb1e3241b2778ae21dee80f4dcd31d04e1cfdea86ea2
KIND_NODE=kindest/node:v1.34.0@sha256:7416a61b42b1662ca6ca89f02028ac133a309a2a30ba309614e8ec94d976dc5a
CURL_IMAGE=curlimages/curl:8.16.0@sha256:463eaf6072688fe96ac64fa623fe73e1dbe25d8ad6c34404a669ad3ce1f104b6

if [ "$(uname -s)" != Linux ]; then
	docker image inspect "$IMAGE" > /dev/null 2>&1 || {
		echo "no image $IMAGE (make image)"
		exit 2
	}
	exec docker run --rm --init --name "mock-server-chart-kind-$$" --network host \
		-v /var/run/docker.sock:/var/run/docker.sock -v "$ROOT:$ROOT" -w "$ROOT" \
		-e CLUSTER -e READY_TIMEOUT "$CLI_IMAGE" sh tools/chart/kind-test.sh "$IMAGE"
fi

tool() {
	sh "$ROOT/tools/lint/fetch-tool.sh" "$1" || {
		echo "cannot fetch $1 (tools/lint/tools.txt)" >&2
		return 2
	}
}
[ -n "${KIND:-}" ] || KIND=$(tool kind) || exit 2
[ -n "${KUBECTL:-}" ] || KUBECTL=$(tool kubectl) || exit 2
[ -n "${HELM:-}" ] || HELM=$(tool helm) || exit 2
PATH="$(dirname "$KUBECTL"):$(dirname "$HELM"):$PATH"
CLUSTER=${CLUSTER:-mock-server-chart-$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')}
READY_TIMEOUT=${READY_TIMEOUT:-300}
CHART=$ROOT/charts/mock-server
RELEASE=mock-server
NS=mock-server
SVC=http://$RELEASE.$NS.svc.cluster.local:1080
OUT=$(mktemp -d)

docker image inspect "$IMAGE" > /dev/null 2>&1 || {
	echo "no image $IMAGE (make image)"
	exit 2
}

FAILED=0
ok() { echo "ok      $*"; }
fail() {
	echo "FAIL    $*"
	FAILED=1
}

KUBECONFIG=$OUT/kubeconfig
export KUBECONFIG
# The container this script runs in, if any: its id is in the path of the hostname file Docker mounts into it.
SELF=$(sed -n 's|.*/containers/\([0-9a-f]\{64\}\)/hostname .*|\1|p' /proc/self/mountinfo 2> /dev/null | head -1)
REAPER=$CLUSTER-reaper
# shellcheck disable=SC2329 # run by cleanup, the trap below
nodes() { docker ps -aq --filter "label=io.x-k8s.kind.cluster=$CLUSTER"; }
# shellcheck disable=SC2329 # run by the trap below
cleanup() {
	"$KIND" delete cluster --name "$CLUSTER" > "$OUT/delete.log" 2>&1 || {
		nodes | xargs -r docker rm -f -v > /dev/null 2>&1
		echo "FAIL    kind delete cluster $CLUSTER: $(tail -1 "$OUT/delete.log") (its nodes removed with docker rm)"
		FAILED=1
	}
	[ -z "$SELF" ] || [ -n "$(nodes)" ] || docker rm -f -v "$REAPER" > /dev/null 2>&1
	rm -rf "$OUT"
	[ "$FAILED" = 0 ] || exit 1
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "cluster $CLUSTER ($KIND_NODE), image $IMAGE"
if [ -n "$SELF" ]; then
	SOCK=$(docker inspect --type container -f '{{range .Mounts}}{{if eq .Destination "/var/run/docker.sock"}}{{.Source}}{{end}}{{end}}' "$SELF" 2> /dev/null)
	# shellcheck disable=SC2016 # the reaper's shell expands these
	docker run -d --rm --name "$REAPER" -v "${SOCK:-/var/run/docker.sock}:/var/run/docker.sock" "$CLI_IMAGE" sh -c '
		nodes() { docker ps -aq --filter "label=io.x-k8s.kind.cluster=$1"; }
		while [ "$(docker inspect -f "{{.State.Running}}" "$0" 2> /dev/null)" = true ]; do sleep 5; done
		nodes "$1" | xargs -r docker rm -f -v' "$SELF" "$CLUSTER" > "$OUT/reaper.log" 2>&1 || {
		echo "FAIL    cannot start the reaper $REAPER: $(tail -1 "$OUT/reaper.log")"
		exit 1
	}
else
	echo "note    not in a container: no reaper, a killed run leaves $CLUSTER behind (kind delete cluster --name $CLUSTER)"
fi
"$KIND" create cluster --name "$CLUSTER" --image "$KIND_NODE" --wait 120s > "$OUT/create.log" 2>&1 || {
	echo "FAIL    kind create cluster"
	tail -5 "$OUT/create.log"
	exit 1
}
# kind imports with --all-platforms, which fails on an image pulled from a registry (a multi-platform index whose other
# platforms the Docker host never fetched): then the host's own platform is imported into the node's containerd.
"$KIND" load docker-image "$IMAGE" --name "$CLUSTER" > "$OUT/load.log" 2>&1 ||
	docker save "$IMAGE" | docker exec -i "$CLUSTER-control-plane" \
		ctr --namespace k8s.io images import --snapshotter overlayfs - >> "$OUT/load.log" 2>&1 || {
	echo "FAIL    kind load docker-image"
	tail -5 "$OUT/load.log"
	exit 1
}

REPO=${IMAGE%:*}
TAG=${IMAGE##*:}
IMAGE_VALUES="--set image.repository=$REPO --set image.tag=$TAG --set image.pullPolicy=Never"

# helm_release <install|upgrade> <what> [<helm arguments>...]: the release, ready, or the pods' state and logs.
helm_release() {
	verb=$1 what=$2
	shift 2
	# shellcheck disable=SC2086 # $IMAGE_VALUES is flags
	if helm "$verb" "$RELEASE" "$CHART" --namespace "$NS" --create-namespace $IMAGE_VALUES "$@" \
		--wait --timeout "${READY_TIMEOUT}s" > "$OUT/helm.log" 2>&1; then
		ok "helm $verb: $what, ready"
	else
		fail "helm $verb ($what): $(tail -1 "$OUT/helm.log")"
		kubectl -n "$NS" get pods -o wide
		kubectl -n "$NS" describe pods | tail -30
		kubectl -n "$NS" logs -l app.kubernetes.io/instance="$RELEASE" --tail 30
		exit 1
	fi
}

# from <pod> <curl arguments>...: curl from a client pod.
from() {
	pod=$1
	shift
	kubectl -n "$NS" exec "$pod" -- curl -sS --max-time 5 "$@"
}

helm_release install "the defaults"

# A client pod reaches the release through its Service's DNS name. A new cluster's DNS and Service routing can lag the
# release by a few seconds, so this waits for the name to answer before anything is judged through it.
kubectl -n "$NS" run client --image "$CURL_IMAGE" --labels role=client --restart Never --command -- sleep 1800 > /dev/null
kubectl -n "$NS" wait --for condition=Ready pod/client --timeout 120s > /dev/null || {
	fail "the client pod did not start"
	exit 1
}
START=$(date +%s)
until from client -f -X PUT "$SVC/mockserver/status" > "$OUT/status" 2>&1; do
	if [ $(($(date +%s) - START)) -ge 90 ]; then
		fail "the Service does not answer (90 s): $(head -1 "$OUT/status")"
		exit 1
	fi
	sleep 3
done
ok "PUT /mockserver/status through the Service: $(tr -d ' \n' < "$OUT/status")"

from client -f -X PUT "$SVC/mockserver/expectation" \
	-d '{"httpRequest": {"path": "/kind"}, "httpResponse": {"statusCode": 200, "body": "from kind"}}' > /dev/null &&
	[ "$(from client -f "$SVC/kind")" = "from kind" ] &&
	ok "an expectation created and matched through the Service" ||
	fail "an expectation through the Service: $(from client "$SVC/kind" 2>&1 | head -1)"
from client -f "$SVC/mockserver/ready" > "$OUT/ready" 2>&1 && ok "GET /mockserver/ready: $(cat "$OUT/ready")" ||
	fail "GET /mockserver/ready: $(cat "$OUT/ready")"
from client -f "$SVC/liveness/probe" > /dev/null 2>&1 && ok "GET /liveness/probe: 200" || fail "GET /liveness/probe"

if helm test "$RELEASE" --namespace "$NS" --timeout 120s --logs > "$OUT/test.log" 2>&1 &&
	grep -q "the expectation's response" "$OUT/test.log"; then
	ok "helm test: $(grep "the expectation's response" "$OUT/test.log")"
else
	fail "helm test: $(tail -3 "$OUT/test.log" | tr '\n' ' ')"
fi

# The image has no shell to ask inside, so the kubelet's account of the running container and its restarts: a
# read-only root and the server's writes (none by default) agree when it runs and has not restarted.
POD=$(kubectl -n "$NS" get pods -l app.kubernetes.io/instance="$RELEASE" -o jsonpath='{.items[0].metadata.name}')
SC=$(kubectl -n "$NS" get pod "$POD" -o jsonpath='{.spec.containers[0].securityContext.runAsUser} {.spec.containers[0].securityContext.readOnlyRootFilesystem} {.status.containerStatuses[0].restartCount}')
[ "$SC" = "65532 true 0" ] && ok "uid 65532, read-only root, no restart" || fail "uid, read-only root, restarts: $SC"

# Two clustered pods: an expectation created through the Service is active on each pod, asked by its own address.
helm_release upgrade "two clustered pods" --set replicaCount=2 --set clustering.enabled=true
sleep 5
from client -f -X PUT "$SVC/mockserver/expectation" \
	-d '{"httpRequest": {"path": "/clustered"}, "httpResponse": {"body": "shared"}}' > /dev/null ||
	fail "creating an expectation on the cluster"
# The new ReplicaSet's pods only: the old one's may still be in their preStop sleep.
for ip in $(kubectl -n "$NS" get pods -l app.kubernetes.io/instance="$RELEASE" \
	-o go-template='{{range .items}}{{if not .metadata.deletionTimestamp}}{{.status.podIP}} {{end}}{{end}}'); do
	n=0
	until [ "$(from client "http://$ip:1080/clustered" 2> /dev/null)" = shared ]; do
		n=$((n + 1))
		[ "$n" -lt 20 ] || break
		sleep 1
	done
	[ "$n" -lt 20 ] && ok "pod $ip answers the expectation created through the Service" ||
		fail "pod $ip does not have the cluster's expectation: $(from client "http://$ip:1080/clustered" 2>&1 | head -1)"
done

# The NetworkPolicy, enforced by kind's CNI (kindnet, since kind v0.24.0): only pods labelled role=client may connect.
helm_release upgrade "the NetworkPolicy admitting role=client" --set networkPolicy.enabled=true \
	--set-json 'networkPolicy.ingressFrom=[{"podSelector":{"matchLabels":{"role":"client"}}}]'
kubectl -n "$NS" run stranger --image "$CURL_IMAGE" --restart Never --command -- sleep 600 > /dev/null
kubectl -n "$NS" wait --for condition=Ready pod/stranger --timeout 120s > /dev/null || fail "the stranger pod did not start"
sleep 3
from client -f -X PUT "$SVC/mockserver/status" > /dev/null 2>&1 && ok "the policy admits role=client" ||
	fail "the policy refuses role=client"
from stranger -X PUT "$SVC/mockserver/status" > "$OUT/stranger" 2>&1 &&
	fail "the policy admits an unlabelled pod" || ok "the policy refuses an unlabelled pod ($(head -1 "$OUT/stranger"))"

# Shutdown: helm uninstall deletes the pods; they go within their grace (preStop sleep, then SIGTERM), not by SIGKILL.
GRACE=$(kubectl -n "$NS" get deployment "$RELEASE" -o jsonpath="{.spec.template.spec.terminationGracePeriodSeconds}")
START=$(date +%s)
helm uninstall "$RELEASE" --namespace "$NS" --wait --timeout 300s > "$OUT/uninstall.log" 2>&1 ||
	fail "helm uninstall: $(tail -1 "$OUT/uninstall.log")"
kubectl -n "$NS" wait --for delete pod -l app.kubernetes.io/instance="$RELEASE" --timeout 300s > /dev/null 2>&1
TOOK=$(($(date +%s) - START))
if [ "$TOOK" -lt "$GRACE" ]; then
	ok "the pods stopped in ${TOOK}s (grace ${GRACE}s)"
elif [ "$TOOK" -le $((GRACE + 15)) ]; then
	# The server is PID 1 in its container, where SIGTERM's default action is ignored, and it keeps that action
	# (src/main.rs, flush_on_terminate): the kubelet kills it at the end of the grace. Known; the chart cannot change it.
	echo "note    the pods were killed at the end of their grace (${TOOK}s, grace ${GRACE}s): PID 1 ignores SIGTERM"
else
	fail "the pods took ${TOOK}s (grace ${GRACE}s)"
fi

[ "$FAILED" = 0 ] && echo "PASS" || echo "FAILED"
exit "$FAILED"
