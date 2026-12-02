# Coverage checklist

Every topic of MockServer's website (<https://www.mock-server.com>; its source, `jekyll-www.mock-server.com/` in
MockServer's repository, is at `upstream/mockserver/` as of the release `oracle.env` pins) has a page of this
project's own documentation that covers it: every page of its `mock_server/`, `proxy/` and `where/` directories is a
row below, with the page or the section that covers its topic, or `—` and a note saying why the topic has none here.
The pages themselves are written for this project ([`WRITING.md`](WRITING.md)): the table records which topics they
owe a reader, never where their text comes from.

Each row is one page of that website. **Ours** is the page of `docs/guide/` that covers its topic, with a `#section`
when a section of a page does, or `—` when none does, and then **Note** says why. A row whose note starts with
*Upstream redirect* is a page that website itself replaced by a redirect to another: its topic is the other page's.
`python3 tools/docs/pages.py` checks the table against that website's directories and the guide against the table:
every page of the website in one row, every row's page there, every page of `docs/guide/` in a row. It holds every
page not on the list [Still to rewrite](#still-to-rewrite) to the rules a page written for this project keeps
([`WRITING.md`](WRITING.md), "What a page never carries"); `--strict` also fails while that list names a page.

The sidebar (`astro.config.mjs`) follows the groups below, in this order; within a group, the order of its rows.
A page that exists only here (no topic of that website) is listed under its group too, with `—` as the website's page.

## Getting started

| Upstream | Ours | Note |
| --- | --- | --- |
| — | `README.md` | The introduction (the site's home page). The topics of MockServer's home page, `index.html` (outside the three directories), are on `getting-started.md`. |
| — | `docs/guide/comparison.md` | *Compared with MockServer*: what moving gains, what stays the same, where MockServer's image is still the better choice; its figures are the Benchmarks page's. No upstream counterpart. |
| `mock_server/getting_started.html` | `docs/guide/getting-started.md` | The first mock: start the server, set up an expectation, point the code at it, verify, reset, and how the server picks an answer. Every matcher and every kind of verification are on `creating-expectations.md` and `verification.md`. |
| `mock_server/running_mock_server.html` | `docs/guide/running.md` | Every way to run it: the image, the binary, Docker Compose, Helm, the Java launcher (`ClientAndServer`, JUnit 4 rule, JUnit 5 extension, Spring listener), Testcontainers; for the launchers this server has no counterpart of (a Maven plugin, an npm module, a WAR, the client libraries' bundled server), what to use instead. |
| `mock_server/self_hosting_mockserver.html` | `docs/guide/running.md` | Upstream redirect to *Running MockServer*. |
| `mock_server/mockserver_clients.html` | `docs/guide/clients.md` | The client libraries, used against this server. |
| `mock_server/client_compatibility.html` | `docs/guide/client-compatibility.md` | The tested matrix of client versions. |
| `mock_server/mockserver_testcontainers.html` | `docs/guide/testcontainers.md` | The Testcontainers modules, in every language. |
| `mock_server/mockserver_ui.html` | `docs/guide/dashboard.md` | The dashboard. |
| `mock_server/ide_extensions.html` | `docs/guide/ide-extensions.md` | The VS Code and JetBrains extensions, pointed at this server. |
| `mock_server/examples.html` | `docs/guide/examples.md` | |
| — | `docs/guide/upgrading.md` | This server's upgrade guide, one section per release. |
| `mock_server/upgrading_to_9.html` | `docs/guide/migrating.md` | *Moving from MockServer*: swapping the image, the launcher for in-JVM tests, and what MockServer's 9.x changes mean here. |

## Creating mocks

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/creating_expectations.html` | `docs/guide/creating-expectations.md` | What an expectation is and how to create, limit (`times`, `timeToLive`), order (`priority`, `percentage`), update by id, namespace and label (metadata) one; its matchers and actions are on the six pages below. |
| — | `docs/guide/request-matchers.md` | Every request matcher but the body: method, path, path and query parameters, headers, cookies, value forms, date-times, protocol, TLS, client address, JWT claims, `anyOf`, if/then/else, OpenAPI operations. |
| — | `docs/guide/body-matchers.md` | Every body matcher (JSON, JSON Schema, JsonPath, text, regex, fuzzy, XML, XML Schema, XPath, form, multipart, binary, file, GraphQL, `ALL_OF`, `not`), and how bodies are decoded and decompressed. |
| — | `docs/guide/response-actions.md` | The response action (status, headers, cookies, bodies, file bodies, trailers, delays, `recoverAfter`, connection options), templates in brief, and the LLM, WebSocket, GraphQL-synthesis and CRUD actions. |
| — | `docs/guide/forward-actions.md` | Forward actions: as received, overridden, modified, templated, delayed, with a fallback. |
| — | `docs/guide/callbacks.md` | Closure callbacks over the clients' WebSocket, and class callbacks as callback plugins. |
| — | `docs/guide/error-actions.md` | Error actions: dropped and reset connections, raw bytes, HTTP/2 and HTTP/3 stream resets. |
| `mock_server/creating_expectations_java_request_matchers.html` | `docs/guide/request-matchers.md` | Upstream redirect to *Creating Expectations*; its topic, request matchers, is here and on `body-matchers.md`. |
| `mock_server/creating_expectations_javascript_callback_actions.html` | `docs/guide/callbacks.md` | Upstream redirect to *Creating Expectations*. Its topic, callbacks answered by the Node client over a WebSocket, is covered here; class callbacks are callback plugins (`docs/callback-plugins.md`). |
| `mock_server/stateful_scenarios.html` | `docs/guide/stateful-scenarios.md` | |
| `mock_server/response_templates.html` | `docs/guide/response-templates.md` | Velocity and Mustache templates; a JavaScript template needs a JavaScript engine, which this server does not ship, and the page says so. |
| `mock_server/before_and_after_actions.html` | `docs/guide/before-and-after-actions.md` | |
| `mock_server/using_openapi.html` | `docs/guide/openapi.md` | OpenAPI and WSDL. |
| `mock_server/importing_expectations.html` | `docs/guide/importing-expectations.md` | HAR, Postman, Pact, WireMock, Mountebank, Mockoon. |
| `mock_server/initializing_expectations.html` | `docs/guide/initializing-expectations.md` | JSON initializers; a Java class initializer is a callback plugin here. |
| `mock_server/llm_response_mocking.html` | `docs/guide/llm-response-mocking.md` | |

## Data and state

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/persisting_expectations.html` | `docs/guide/persisting-expectations.md` | With clustering. |
| `mock_server/crud_data_store.html` | `docs/guide/crud-data-store.md` | |
| `mock_server/file_storage.html` | `docs/guide/file-storage.md` | |
| `mock_server/clearing_and_resetting.html` | `docs/guide/clearing-and-resetting.md` | |
| `mock_server/clock_control.html` | `docs/guide/clock-control.md` | |

## Verifying and testing

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/verification.html` | `docs/guide/verification.md` | Every kind of verification, and the summary a failed one ends with. |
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
| `mock_server/extensions.html` | `docs/guide/extensions.md` | What this server loads to extend it: callback plugins and WASM modules; Java classes on a class path are not loaded. |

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
| `mock_server/load_injection.html` | `docs/guide/load-injection.md` | With load scenarios in every client. |
| `mock_server/load_injection_performance.html` | `docs/guide/load-injection-performance.md` | This server's own figures. |
| `mock_server/performance.html` | `docs/guide/performance.md` | This server's tuning and its measured figures; the numbers are the generated Benchmarks page's (`site/README.md`, "The Benchmarks page"), linked, never copied. |
| — | `benchmarks` | Generated by `site/scripts/benchmarks.mjs`; no source in `docs/guide/`. |
| `mock_server/startup_time.html` | `docs/guide/startup-time.md` | This server's own figures. |
| `mock_server/fast_tests.html` | `docs/guide/fast-tests.md` | |

## Security

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/HTTPS_TLS.html` | `docs/guide/tls.md` | With every TLS setting. |
| `mock_server/control_plane_authorisation.html` | `docs/guide/control-plane-auth.md` | mTLS, JWT, OIDC and basic authentication. |
| `mock_server/CORS_support.html` | `docs/guide/cors.md` | |

## Proxying

| Upstream | Ours | Note |
| --- | --- | --- |
| `proxy/getting_started.html` | `docs/guide/proxy.md` | |
| `proxy/running_mock_server_proxy.html` | `docs/guide/proxy.md` | Upstream redirect to *Getting Started Proxying*. |
| `proxy/configuring_sut.html` | `docs/guide/configuring-sut.md` | |
| `proxy/record_and_replay.html` | `docs/guide/record-and-replay.md` | With analysing the recorded behaviour. |
| `proxy/verification.html` | `docs/guide/proxy-verification.md` | |
| `proxy/debugging_proxied_traffic.html` | `docs/guide/debugging-proxied-traffic.md` | |
| `proxy/network_latency_debugging.html` | `docs/guide/network-latency.md` | |
| `mock_server/isolating_single_service.html` | `docs/guide/isolating-single-service.md` | |

## Operations

| Upstream | Ours | Note |
| --- | --- | --- |
| `mock_server/configuration_properties.html` | `docs/guide/configuration.md` | The full reference: every property, with its default, environment variable, system property and what it does. |
| `mock_server/debugging_issues.html` | `docs/guide/debugging.md` | Logging and debugging. |
| `mock_server/troubleshooting_index.html` | `docs/guide/troubleshooting.md` | With this server's own troubleshooting sections. |
| — | `docs/guide/operations.md` | Running it in production: the container, health checks, memory, logging, metrics, TLS, plugins, clustering. |
| `mock_server/centralized_deployment.html` | `docs/guide/centralised-deployment.md` | |
| `mock_server/observability.html` | `docs/guide/observability.md` | |
| `mock_server/dashboard_privacy.html` | `docs/guide/dashboard-privacy.md` | With the dashboard analytics setting, linked from `configuration.md`. |
| — | `docs/guide/api.md` | The REST API reference; the OpenAPI document it follows is under `spec/mockserver/`. |

## Where to get it

| Upstream | Ours | Note |
| --- | --- | --- |
| `where/downloads.html` | `docs/guide/installation.md` | This server's image and binaries. |
| `where/docker.html` | `docs/guide/installation.md#run-the-image` | The image on quay.io, mirrored to ghcr.io. |
| `where/github.html` | `docs/guide/installation.md#build-the-binary` | This repository, and building the binary from it. |
| `where/kubernetes.html` | `docs/guide/kubernetes.md` | This project's chart (`charts/mock-server`), other charts running this image, and the admission webhook. |
| `where/maven_central.html` | `docs/guide/clients.md#java` | The Java client and test modules from Maven Central; the Java launcher for a server started inside the JVM. |
| `where/npm.html` | `docs/guide/clients.md#javascript` | The Node client from npm; `mockserver-node`, which starts a Java server, has no use here, and the page says so. |
| `where/pypi.html` | `docs/guide/clients.md#python` | |
| `where/rubygems.html` | `docs/guide/clients.md#ruby` | |
| `where/go.html` | `docs/guide/clients.md#go` | |
| `where/nuget.html` | `docs/guide/clients.md#net` | |
| `where/crates.html` | `docs/guide/clients.md#rust` | |
| `where/packagist.html` | `docs/guide/clients.md#php` | |
| `where/postman.html` | `docs/guide/api-collections.md` | The Postman collection, pointed at this server. |
| `where/bruno.html` | `docs/guide/api-collections.md` | The Bruno collection, pointed at this server. |
| `where/homebrew.html` | — | No Homebrew formula of this server is published; `running.md` says so. |
| `where/slack.html` | — | MockServer's Slack is MockServer's community, not this project's: questions go to DeepWiki and GitHub Discussions, the README's help section. |
| `where/trello.html` | — | Upstream's page is a redirect to its own backlog; this project's roadmap is `ROADMAP.md` and its backlog its GitHub issues, linked from the README. |

## Still to rewrite

The pages that still carry text or images taken from MockServer's website, under its licence and with its
attribution notice, or that name MockServer where a page written for this project would not. Each is written anew in
turn ([`WRITING.md`](WRITING.md), "Rewriting a page"), and the change that does it takes its line out of this list;
from then on the check holds the page, and its translations, to the rules. When the list is empty, `NOTICE` and the
README's licence section stop describing derived documentation, the images under `site/src/assets/upstream/` are
gone, and `pages.py --strict` passes.

- `docs/guide/comparison.md`
- `docs/guide/running.md`
- `docs/guide/clients.md`
- `docs/guide/client-compatibility.md`
- `docs/guide/testcontainers.md`
- `docs/guide/dashboard.md`
- `docs/guide/ide-extensions.md`
- `docs/guide/examples.md`
- `docs/guide/upgrading.md`
- `docs/guide/migrating.md`
- `docs/guide/stateful-scenarios.md`
- `docs/guide/response-templates.md`
- `docs/guide/before-and-after-actions.md`
- `docs/guide/openapi.md`
- `docs/guide/importing-expectations.md`
- `docs/guide/initializing-expectations.md`
- `docs/guide/llm-response-mocking.md`
- `docs/guide/persisting-expectations.md`
- `docs/guide/crud-data-store.md`
- `docs/guide/file-storage.md`
- `docs/guide/clearing-and-resetting.md`
- `docs/guide/clock-control.md`
- `docs/guide/verification.md`
- `docs/guide/troubleshooting-matching.md`
- `docs/guide/running-tests-in-parallel.md`
- `docs/guide/pact.md`
- `docs/guide/contract-testing.md`
- `docs/guide/drift-detection.md`
- `docs/guide/interactive-breakpoints.md`
- `docs/guide/grpc.md`
- `docs/guide/asyncapi.md`
- `docs/guide/http3.md`
- `docs/guide/graphql.md`
- `docs/guide/dns.md`
- `docs/guide/oidc-provider.md`
- `docs/guide/oauth2.md`
- `docs/guide/saml.md`
- `docs/guide/scim.md`
- `docs/guide/wasm-rules.md`
- `docs/guide/extensions.md`
- `docs/guide/ai-overview.md`
- `docs/guide/mcp-setup.md`
- `docs/guide/mcp-tools.md`
- `docs/guide/ai-debugging.md`
- `docs/guide/ai-verification.md`
- `docs/guide/ai-openapi.md`
- `docs/guide/ai-protocol-mocking.md`
- `docs/guide/ai-traffic-inspection.md`
- `docs/guide/ai-optimisation.md`
- `docs/guide/tls.md`
- `docs/guide/control-plane-auth.md`
- `docs/guide/cors.md`
- `docs/guide/proxy.md`
- `docs/guide/configuring-sut.md`
- `docs/guide/record-and-replay.md`
- `docs/guide/proxy-verification.md`
- `docs/guide/debugging-proxied-traffic.md`
- `docs/guide/network-latency.md`
- `docs/guide/isolating-single-service.md`
- `docs/guide/configuration.md`
- `docs/guide/debugging.md`
- `docs/guide/troubleshooting.md`
- `docs/guide/operations.md`
- `docs/guide/centralised-deployment.md`
- `docs/guide/observability.md`
- `docs/guide/dashboard-privacy.md`
- `docs/guide/api.md`
- `docs/guide/installation.md`
- `docs/guide/kubernetes.md`
- `docs/guide/api-collections.md`
