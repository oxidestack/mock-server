# The Helm chart (charts/mock-server): its gates, its README and its install into a throwaway kind cluster.
#
# The gates run in chart-testing's image, pinned here by digest and the same in the `chart` job of
# .github/workflows/ci.yml, so a contributor needs Docker and nothing else; the image runs natively on amd64 and arm64.
CHART_TESTING_IMAGE ?= quay.io/helmpack/chart-testing:v3.15.0@sha256:54317f2d93730ea9ca1236e3d79cd95d74110b8d733b6ab124e5829209b5f4e4
GATES ?=

.PHONY: chart-lint chart-docs chart-kind

chart-lint: ## the chart's gates (tools/chart/lint.sh) in the pinned chart-testing image; GATES=<gate>... narrows them
	docker run --rm --name mock-server-chart-lint-$$$$ -v "$(CURDIR):/src" -w /src -e CHART_COMPAT_OPTIONAL \
		$(CHART_TESTING_IMAGE) sh tools/chart/lint.sh $(GATES)

chart-docs: ## regenerate charts/mock-server/README.md from README.md.gotmpl and values.yaml (helm-docs)
	docker run --rm --name mock-server-chart-docs-$$$$ --user "$$(id -u):$$(id -g)" -v "$(CURDIR):/src" -w /src \
		$(CHART_TESTING_IMAGE) sh -c '"$$(sh tools/lint/fetch-tool.sh helm-docs)" --chart-search-root charts --log-level warning'

chart-kind: ## install the chart into a throwaway kind cluster with IMAGE (default $(IMAGE):latest) and test it
	sh tools/chart/kind-test.sh $(if $(KIND_IMAGE),$(KIND_IMAGE),$(IMAGE):latest)
