#!/bin/sh
# The chart's gates, run in place inside chart-testing's image (quay.io/helmpack/chart-testing, pinned by digest in
# mk/chart.mk and in the `chart` job of .github/workflows/ci.yml), which has helm 3, ct, yamllint and git; the other
# tools are the release binaries pinned in tools/lint/tools.txt (tools/lint/fetch-tool.sh).
#
#   sh tools/chart/lint.sh [<gate>...]     each gate (default: all), every one run even after one fails
#   make chart-lint [GATES=...]            the same in the pinned image, on any Docker host (mk/chart.mk)
#
# Gates:
#   lint         helm lint --strict with the defaults and with every option on (tests/values/all-options.yaml), then
#                chart-testing's lint (tools/chart/ct.yaml). values.schema.json makes both refuse a misspelt value.
#   kubeconform  the rendered manifests against the API schemas of the oldest Kubernetes the chart supports (Chart.yaml's
#                kubeVersion) and the newest released one, strict, so an unknown field fails too. The schemas come from
#                both catalogues at a pinned commit (the ServiceMonitor is a CRD), cached in target/chart/.
#   kube-linter  security and reliability practice on the rendered manifests: every built-in check, exceptions in
#                tools/chart/kube-linter.yaml.
#   unittest     the templates' logic: charts/mock-server/tests/*_test.yaml (helm-unittest).
#   docs         the chart's README.md is helm-docs' output from README.md.gotmpl and values.yaml's `# --` comments; a
#                stale one fails, and `make chart-docs` writes it.
#   compat       MockServer's own chart's values.yaml (upstream/mockserver/helm/mockserver) installs this chart: it
#                renders. Needs the submodule; without it the gate says so and fails unless CHART_COMPAT_OPTIONAL=1.
#
# Exit 0: every gate passed; 1: one or more failed; 2: a usage error.
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT" || exit 2

CHART=charts/mock-server
ALL_OPTIONS=$CHART/tests/values/all-options.yaml
UPSTREAM_VALUES=upstream/mockserver/helm/mockserver/values.yaml
OUT=target/chart
GATES="lint kubeconform kube-linter unittest docs compat"
# Chart.yaml's kubeVersion floor, and the newest Kubernetes released (a bump moves it).
KUBE_VERSIONS="1.30.0 1.37.1"
K8S_SCHEMAS='https://raw.githubusercontent.com/yannh/kubernetes-json-schema/f7d855e49c34b039c9ef2196444910275e31e09e/{{.NormalizedKubernetesVersion}}-standalone{{.StrictSuffix}}/{{.ResourceKind}}{{.KindSuffix}}.json'
CRD_SCHEMAS='https://raw.githubusercontent.com/datreeio/CRDs-catalog/3eb90d47aba8d61919d4419dd38301536e32a94b/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'

tool() { sh tools/lint/fetch-tool.sh "$1"; }

# render <defaults|all-options|upstream> <kubernetes version>: the chart's manifests, to stdout.
render() {
	case "$1" in
	defaults) set -- "$2" ;;
	all-options) set -- "$2" --values "$ALL_OPTIONS" ;;
	upstream) set -- "$2" --values "$UPSTREAM_VALUES" ;;
	esac
	k8s=$1
	shift
	helm template mock-server "$CHART" --namespace mock-server --kube-version "$k8s" "$@"
}

gate() {
	case "$1" in
	lint)
		rc=0
		helm lint --strict "$CHART" || rc=1
		helm lint --strict "$CHART" --values "$ALL_OPTIONS" || rc=1
		# The mounted tree belongs to another user in a container; git is told it is safe through the environment.
		GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$ROOT" \
			ct lint --config tools/chart/ct.yaml || rc=1
		return $rc
		;;
	kubeconform)
		kubeconform=$(tool kubeconform) || return 1
		mkdir -p "$OUT/kubeconform-cache"
		rc=0
		for k8s in $KUBE_VERSIONS; do
			for set in defaults all-options; do
				echo "kubeconform: Kubernetes $k8s, $set"
				render "$set" "$k8s" > "$OUT/$set-$k8s.yaml" || {
					rc=1
					continue
				}
				"$kubeconform" -strict -summary -kubernetes-version "$k8s" -cache "$OUT/kubeconform-cache" \
					-schema-location "$K8S_SCHEMAS" -schema-location "$CRD_SCHEMAS" "$OUT/$set-$k8s.yaml" || rc=1
			done
		done
		return $rc
		;;
	kube-linter)
		kube_linter=$(tool kube-linter) || return 1
		newest=${KUBE_VERSIONS##* }
		render defaults "$newest" > "$OUT/defaults.yaml" || return 1
		render all-options "$newest" > "$OUT/all-options.yaml" || return 1
		"$kube_linter" lint --config tools/chart/kube-linter.yaml "$OUT/defaults.yaml" "$OUT/all-options.yaml"
		;;
	unittest)
		"$(tool helm-unittest)" --strict "$CHART"
		;;
	docs)
		"$(tool helm-docs)" --chart-search-root charts --dry-run --log-level warning > "$OUT/README.md" || return 1
		diff -u "$CHART/README.md" "$OUT/README.md" || {
			echo "docs: $CHART/README.md is stale: make chart-docs" >&2
			return 1
		}
		;;
	compat)
		if [ ! -f "$UPSTREAM_VALUES" ]; then
			echo "compat: no $UPSTREAM_VALUES (git submodule update --init --depth 1 upstream/mockserver)" >&2
			[ "${CHART_COMPAT_OPTIONAL:-}" = 1 ]
			return
		fi
		render upstream "${KUBE_VERSIONS##* }" > "$OUT/upstream.yaml" &&
			echo "compat: MockServer's chart's values.yaml renders this chart"
		;;
	*)
		echo "chart-lint: no gate '$1' ($GATES)" >&2
		return 2
		;;
	esac
}

mkdir -p "$OUT"
# shellcheck disable=SC2086 # the default gates are words
[ $# -gt 0 ] || set -- $GATES
failed=""
for g in "$@"; do
	echo "--- chart: $g"
	gate "$g"
	code=$?
	[ "$code" -ne 2 ] || exit 2
	if [ "$code" -eq 0 ]; then
		echo "--- chart: $g passed"
	else
		echo "--- chart: $g FAILED"
		failed="$failed $g"
	fi
done
if [ -n "$failed" ]; then
	echo "chart: failed:$failed"
	exit 1
fi
echo "chart: passed: $*"
