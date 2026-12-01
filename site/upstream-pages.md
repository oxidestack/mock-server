# MockServer's pages and ours

MockServer's website (<https://www.mock-server.com>, its source `jekyll-www.mock-server.com/` in MockServer's
repository, here at `upstream/mockserver/` as of the release `oracle.env` pins) is written out in full on this site,
for this server: every page of its `mock_server/`, `proxy/` and `where/` directories has a page or a section here,
or a row below saying why not. [`WRITING.md`](WRITING.md) says how such a page is written.

Each row is one upstream page. **Ours** is the page of `docs/guide/` it becomes, with a `#section` when it becomes
part of another page, or `—` when it has none, and then **Note** says why. A row whose note starts with
*Upstream redirect* is a page upstream itself replaced by a redirect to another: it has no text of its own to port,
and the page it redirects to carries what it had. `python3 tools/docs/pages.py` checks this map against upstream's
directories and the pages against this map: every upstream page in one row, every page of `docs/guide/` in a row,
and a page counted as ported once it ends in the attribution notice, which must then name exactly the upstream pages
whose rows lead to it ([`WRITING.md`](WRITING.md), "Attribution"). `--strict` also fails on a page not ported yet:
the documentation is complete when it passes.

The sidebar (`astro.config.mjs`) follows the groups below, in this order; within a group, the order of its rows.
A page that exists only here (no upstream counterpart) is listed under its group too, with `—` as its upstream page.

## Getting started

| Upstream | Ours | Note |
| --- | --- | --- |
| — | `README.md` | The introduction (the site's home page). Upstream's own home page, `index.html`, is outside the three directories; what it says that applies here is on `getting-started.md`. |
| — | `docs/guide/comparison.md` | *Compared with MockServer*: what moving gains, what stays the same, where MockServer's image is still the better choice; its figures are the Benchmarks page's. No upstream counterpart. |
| `mock_server/getting_started.html` | `docs/guide/getting-started.md` | Upstream includes all of *Creating Expectations*' examples and the verification summary into this page; ours shows the first of each and links the full catalogues on `creating-expectations.md` and `verification.md`, which carry them. |
| `mock_server/running_mock_server.html` | `docs/guide/running.md` | Every way to run it: the image, the binary, Docker Compose, Helm, the Java launcher (`ClientAndServer`, JUnit 4 rule, JUnit 5 extension, Spring listener), Testcontainers. Upstream's Maven plugin, npm module, WAR and client-library bundle launchers start Java MockServer: each says so in place and what to use instead. |
| `mock_server/self_hosting_mockserver.html` | `docs/guide/running.md` | Upstream redirect to *Running MockServer*. |
| `mock_server/mockserver_clients.html` | `docs/guide/clients.md` | Upstream's clients, unchanged, against this server. |
| `mock_server/client_compatibility.html` | `docs/guide/client-compatibility.md` | With this server's tested matrix of client versions. |
| `mock_server/mockserver_testcontainers.html` | `docs/guide/testcontainers.md` | `asCompatibleSubstituteFor("mockserver/mockserver")` in every language. |
| `mock_server/mockserver_ui.html` | `docs/guide/dashboard.md` | The dashboard is MockServer's UI, embedded. |
| `mock_server/ide_extensions.html` | `docs/guide/ide-extensions.md` | Upstream's VS Code and JetBrains extensions, pointed at this server. |
| `mock_server/examples.html` | `docs/guide/examples.md` | |
| — | `docs/guide/upgrading.md` | This server's upgrade guide, one section per release. |
| `mock_server/upgrading_to_9.html` | `docs/guide/migrating.md` | *Moving from MockServer*: swapping the image, the launcher for in-JVM tests, then upstream's 9.x changes as they apply here. |

## Creating mocks

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/creating_expectations.html` | `docs/guide/creating-expectations.md` | With all of `_includes/creating_expectations.html` and its code-example includes (request matchers, OpenAPI matchers, response, forward and error actions). |
| `mock_server/creating_expectations_java_request_matchers.html` | `docs/guide/creating-expectations.md` | Upstream redirect to *Creating Expectations*. |
| `mock_server/creating_expectations_javascript_callback_actions.html` | `docs/guide/creating-expectations.md` | Upstream redirect to *Creating Expectations*. Its JavaScript callback actions are the WebSocket object callbacks of the Node client, which this server serves; class callbacks run as callback plugins (`docs/callback-plugins.md`). |
| `mock_server/stateful_scenarios.html` | `docs/guide/stateful-scenarios.md` | |
| `mock_server/response_templates.html` | `docs/guide/response-templates.md` | Velocity and Mustache templates; a JavaScript template fails here as on MockServer's own image, which has no JavaScript engine, said in place. |
| `mock_server/before_and_after_actions.html` | `docs/guide/before-and-after-actions.md` | |
| `mock_server/using_openapi.html` | `docs/guide/openapi.md` | OpenAPI and WSDL. |
| `mock_server/importing_expectations.html` | `docs/guide/importing-expectations.md` | HAR, Postman, Pact, WireMock, Mountebank, Mockoon. |
| `mock_server/initializing_expectations.html` | `docs/guide/initializing-expectations.md` | JSON initializers; a Java class initializer is a callback plugin here, said in place. |
| `mock_server/llm_response_mocking.html` | `docs/guide/llm-response-mocking.md` | |

## Data and state

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/persisting_expectations.html` | `docs/guide/persisting-expectations.md` | With clustering (`_includes/clustering.html`). |
| `mock_server/crud_data_store.html` | `docs/guide/crud-data-store.md` | |
| `mock_server/file_storage.html` | `docs/guide/file-storage.md` | |
| `mock_server/clearing_and_resetting.html` | `docs/guide/clearing-and-resetting.md` | |
| `mock_server/clock_control.html` | `docs/guide/clock-control.md` | |

## Verifying and testing

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/verification.html` | `docs/guide/verification.md` | With all of `_includes/verification_summary.html`. |
| `mock_server/troubleshooting_matching.html` | `docs/guide/troubleshooting-matching.md` | |
| `mock_server/running_tests_in_parallel.html` | `docs/guide/running-tests-in-parallel.md` | |
| `mock_server/pact_export.html` | `docs/guide/pact.md` | Pact import, export and verification. |
| `mock_server/contract_testing.html` | `docs/guide/contract-testing.md` | |
| `mock_server/drift_detection.html` | `docs/guide/drift-detection.md` | |
| `mock_server/interactive_breakpoints.html` | `docs/guide/interactive-breakpoints.md` | |

## Protocols

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/grpc_mocking.html` | `docs/guide/grpc.md` | |
| `mock_server/asyncapi_messaging.html` | `docs/guide/asyncapi.md` | |
| `mock_server/http3.html` | `docs/guide/http3.md` | |
| `mock_server/graphql_mocking.html` | `docs/guide/graphql.md` | |
| `mock_server/dns_mocking.html` | `docs/guide/dns.md` | |
| `mock_server/mock_openid_connect_provider.html` | `docs/guide/oidc-provider.md` | |
| `mock_server/mocking_oauth2.html` | `docs/guide/oauth2.md` | |
| `mock_server/mocking_saml.html` | `docs/guide/saml.md` | |
| `mock_server/mocking_scim.html` | `docs/guide/scim.md` | |
| `mock_server/wasm_rules.html` | `docs/guide/wasm-rules.md` | |
| `mock_server/extensions.html` | `docs/guide/extensions.md` | Upstream's Java class-path extensions do not load here; what this server loads instead (callback plugins, WASM) said in place. |

## AI and MCP

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/ai_overview.html` | `docs/guide/ai-overview.md` | |
| `mock_server/ai_mcp_setup.html` | `docs/guide/mcp-setup.md` | |
| `mock_server/ai_mcp_tools.html` | `docs/guide/mcp-tools.md` | |
| `mock_server/ai_debugging.html` | `docs/guide/ai-debugging.md` | |
| `mock_server/ai_verification.html` | `docs/guide/ai-verification.md` | |
| `mock_server/ai_openapi.html` | `docs/guide/ai-openapi.md` | |
| `mock_server/ai_protocol_mocking.html` | `docs/guide/ai-protocol-mocking.md` | MCP and A2A. |
| `mock_server/ai_traffic_inspection.html` | `docs/guide/ai-traffic-inspection.md` | |
| `mock_server/ai_agent_frameworks.html` | `docs/guide/ai-traffic-inspection.md#3-configure-your-ai-tool-sdk-or-framework` | Upstream redirect to *Inspect AI Agent Traffic*, section *Configure your AI tool, SDK, or framework*. |
| `mock_server/ai_optimisation.html` | `docs/guide/ai-optimisation.md` | |

## Chaos testing

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/chaos_testing.html` | `docs/guide/chaos-testing.md` | |
| `mock_server/chaos_testing_kubernetes.html` | `docs/guide/chaos-kubernetes.md` | |
| `mock_server/service_mesh.html` | `docs/guide/transparent-proxy.md` | Sidecar and host-level interception. |
| `mock_server/transparent_interception_recipes.html` | `docs/guide/transparent-interception.md` | |
| `mock_server/chaos_testing_orchestrators.html` | `docs/guide/chaos-orchestrators.md` | |

## Performance testing

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/load_injection.html` | `docs/guide/load-injection.md` | With `_includes/load_scenario_code_examples.html`. |
| `mock_server/load_injection_performance.html` | `docs/guide/load-injection-performance.md` | This server's own figures, never upstream's. |
| `mock_server/performance.html` | `docs/guide/performance.md` | This server's tuning and its measured figures; the numbers are the generated Benchmarks page's (`site/README.md`, "The Benchmarks page"), linked, never copied. |
| — | `benchmarks` | Generated by `site/scripts/benchmarks.mjs`; no source in `docs/guide/`. |
| `mock_server/startup_time.html` | `docs/guide/startup-time.md` | This server's own figures. |
| `mock_server/fast_tests.html` | `docs/guide/fast-tests.md` | |

## Security

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/HTTPS_TLS.html` | `docs/guide/tls.md` | With `_includes/tls_configuration.html`. |
| `mock_server/control_plane_authorisation.html` | `docs/guide/control-plane-auth.md` | mTLS, JWT, OIDC and basic authentication. |
| `mock_server/CORS_support.html` | `docs/guide/cors.md` | |

## Proxying

| Upstream | Ours | Note |
| --- | --- | --- |
| `proxy/getting_started.html` | `docs/guide/proxy.md` | |
| `proxy/running_mock_server_proxy.html` | `docs/guide/proxy.md` | Upstream redirect to *Getting Started Proxying*. |
| `proxy/configuring_sut.html` | `docs/guide/configuring-sut.md` | |
| `proxy/record_and_replay.html` | `docs/guide/record-and-replay.md` | With `proxy/_includes/analysing_behaviour.html`. |
| `proxy/verification.html` | `docs/guide/proxy-verification.md` | |
| `proxy/debugging_proxied_traffic.html` | `docs/guide/debugging-proxied-traffic.md` | |
| `proxy/network_latency_debugging.html` | `docs/guide/network-latency.md` | |
| `mock_server/isolating_single_service.html` | `docs/guide/isolating-single-service.md` | |

## Operations

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/configuration_properties.html` | `docs/guide/configuration.md` | The existing page (how a value is read, the command line, the properties file, the settings only this server has) becomes the full reference: every property, with its default, environment variable, system property and what this server does with it. |
| `mock_server/debugging_issues.html` | `docs/guide/debugging.md` | Logging and debugging. |
| `mock_server/troubleshooting_index.html` | `docs/guide/troubleshooting.md` | Merged into the existing page, whose own sections stay. |
| — | `docs/guide/operations.md` | Running it in production: the container, health checks, memory, logging, metrics, TLS, plugins, clustering. |
| `mock_server/centralized_deployment.html` | `docs/guide/centralised-deployment.md` | |
| `mock_server/observability.html` | `docs/guide/observability.md` | |
| `mock_server/dashboard_privacy.html` | `docs/guide/dashboard-privacy.md` | The configuration page's *Dashboard analytics* moves here and links it. |
| — | `docs/guide/api.md` | The REST API reference. Upstream links its OpenAPI document on SwaggerHub; this repository carries it under `spec/mockserver/`. |

## Where to get it

| Upstream | Ours | Note |
| --- | --- | --- |
| `where/downloads.html` | `docs/guide/installation.md` | This server's image and binaries, not upstream's jars. |
| `where/docker.html` | `docs/guide/installation.md#run-the-image` | quay.io, mirrored to ghcr.io. |
| `where/github.html` | `docs/guide/installation.md#build-the-binary` | This repository, and building from it. |
| `where/kubernetes.html` | `docs/guide/kubernetes.md` | This project's chart (`charts/mock-server`, its values named as MockServer's; `_includes/helm_chart.html` ported against it), MockServer's chart with this image, and the admission webhook. |
| `where/maven_central.html` | `docs/guide/clients.md#java` | Upstream's Java client and modules, from Maven Central; the launcher in their place for in-JVM servers. |
| `where/npm.html` | `docs/guide/clients.md#javascript` | Upstream's Node client from npm; `mockserver-node` starts Java MockServer, said in place. |
| `where/pypi.html` | `docs/guide/clients.md#python` | |
| `where/rubygems.html` | `docs/guide/clients.md#ruby` | |
| `where/go.html` | `docs/guide/clients.md#go` | |
| `where/nuget.html` | `docs/guide/clients.md#net` | |
| `where/crates.html` | `docs/guide/clients.md#rust` | |
| `where/packagist.html` | `docs/guide/clients.md#php` | |
| `where/postman.html` | `docs/guide/api-collections.md` | Upstream's Postman collection, pointed at this server. |
| `where/bruno.html` | `docs/guide/api-collections.md` | Upstream's Bruno collection, pointed at this server. |
| `where/homebrew.html` | — | No Homebrew formula of this server is published; `brew install mockserver` installs Java MockServer. `running.md` says so where upstream's page shows `brew`. |
| `where/slack.html` | — | MockServer's Slack is MockServer's community, not this project's: questions go to DeepWiki and GitHub Discussions, the README's help section. |
| `where/trello.html` | — | Upstream's page is a redirect to its own backlog; this project's roadmap is `ROADMAP.md` and its backlog its GitHub issues, linked from the README. |
