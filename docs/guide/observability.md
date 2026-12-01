# Observability

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

mock-server provides two observability channels: **Prometheus metrics** for counters, gauges, and histograms; and
**OpenTelemetry (OTLP)** for trace and metric export. Both are opt-in and have zero overhead when disabled.

## Prometheus metrics

Enable Prometheus metrics by setting `metricsEnabled` to `true`. The server then exposes a scrape endpoint at
`/mockserver/metrics` in Prometheus text exposition format. When metrics are disabled, this endpoint returns `404`.

```bash
# Start the server with metrics enabled
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

```bash
# Scrape metrics
curl http://localhost:1080/mockserver/metrics
```

### Available metrics

**Naming convention:** the core request-tracking gauges are exposed with unprefixed names (e.g.
`requests_received_count`, `expectations_not_matched_count`). Counter and histogram metrics, and the operational gauges
(`mock_server_active_service_chaos`, `mock_server_expectations_by_type`, `mock_server_build_info`), all use a
`mock_server_` prefix (e.g. `mock_server_request_duration_seconds`). Note that the `_total` suffix is appended to
counter names in the exposition output, so `mock_server_http_chaos_injected` appears as
`mock_server_http_chaos_injected_total` on the `/mockserver/metrics` endpoint and in PromQL queries and Grafana.

#### Request and expectation matching

| Metric | Type | Description |
| --- | --- | --- |
| `requests_received_count` | Gauge | Total requests received |
| `expectations_not_matched_count` | Gauge | Requests that did not match any expectation |
| `response_expectations_matched_count` | Gauge | Requests matched to a response expectation |
| `forward_expectations_matched_count` | Gauge | Requests matched to a forward expectation |

Each of these four gauges (plus `llm_chaos_injected_count`) is genuinely **monotonic** (only ever increases). Because
the four gauge names above are read by the dashboard UI and existing Grafana dashboards, they are kept unchanged;
alongside each one mock-server **additionally** publishes a proper Prometheus `Counter` with a `_total` suffix. Use the
`_total` counters in PromQL `rate()`/`increase()` queries — they are true monotonic counters, which those functions
model correctly:

| Legacy gauge (unchanged) | Counter for `rate()`/`increase()` |
| --- | --- |
| `requests_received_count` | `mock_server_requests_received_total` |
| `expectations_not_matched_count` | `mock_server_expectations_not_matched_total` |
| `response_expectations_matched_count` | `mock_server_response_expectations_matched_total` |
| `forward_expectations_matched_count` | `mock_server_forward_expectations_matched_total` |
| `llm_chaos_injected_count` | `mock_server_llm_chaos_injected_total` |

```text
# requests-per-second over the last 5 minutes
rate(mock_server_requests_received_total[5m])
```

#### Per-expectation match counter (opt-in)

When `perExpectationMetricsEnabled` is `true` (alongside `metricsEnabled`), mock-server registers an additional counter:

| Metric | Type | Labels | Description |
| --- | --- | --- | --- |
| `mock_server_expectation_matched` | Counter | `expectation_id` | Total matches (and served responses) for each expectation, labelled by the stable expectation id. Appears in scrape output as `mock_server_expectation_matched_total{expectation_id="..."}`. |

This counter is **off by default**: each active expectation adds one Prometheus label value, so cardinality grows with
the number of registered expectations. Enable it only when you need per-expectation visibility. See [Per-Expectation
Match Counters](configuration.md#per-expectation-match-counters)
configuration.

#### Action execution (one per action type)

| Metric | Description |
| --- | --- |
| `response_actions_count` | Response actions executed |
| `forward_actions_count` | Forward actions executed |
| `sse_response_actions_count` | SSE response actions executed |
| `llm_response_actions_count` | LLM response actions executed |
| `error_actions_count` | Error actions executed |
| `grpc_stream_response_actions_count` | gRPC stream response actions executed |

Additional action counters exist for template, callback, and other action types. See the full list by scraping the
endpoint.

#### Request latency histogram

`mock_server_request_duration_seconds` is a Prometheus histogram of request handling duration (receipt to response),
with buckets from 0.5 ms to 10 s. Use it to derive latency percentiles:

```text
histogram_quantile(0.95, sum by (le) (rate(mock_server_request_duration_seconds_bucket[1m])))
```

This histogram times the server's request handling only: it stops when the response is handed over to be written. It
does not include writing the response to the network, so a slow client, a response sent in delayed chunks
(`chunkDelay`), or time waiting for a busy network thread does not show up in it.

#### Request latency including the network write

`mock_server_request_transport_duration_seconds` is a Prometheus histogram of the time from mock-server reading a
request's headers to the last byte of its response being written to the network. It covers HTTP/1.1 and HTTP/2 (each
HTTP/2 stream is timed separately; HTTP/3 is not timed). Buckets run from 0.5 ms to 10 s, with fine buckets between 1 ms
and 100 ms.

Use it to tell whether slow requests seen by a client were slow inside mock-server. If your client sees slow requests
but this histogram does not, the time was spent outside mock-server: in the client, the network, or before mock-server
read the request. Compare the share of requests over 5 ms, for example:

```text
1 - sum(rate(mock_server_request_transport_duration_seconds_bucket{le="0.005"}[1m]))
  / sum(rate(mock_server_request_transport_duration_seconds_count[1m]))
```

It counts every request, including calls to the server's own API such as creating expectations and scraping metrics. A
streamed response (for example server-sent events) is timed until its last byte, so long-lived streams show up as long
requests.

#### Time from reading a request to decoding its headers

`mock_server_request_read_to_decode_duration_seconds` is a Prometheus histogram of the time just before the one above:
from mock-server reading the first bytes of a request from the network to it having decoded the request's headers. It
covers HTTP/1.1 only. It is usually well under a millisecond; it grows when a client sends its headers in pieces with
pauses between them, or sends several requests at once without waiting for responses (each waits for the ones before it
to be handled). Its buckets start at 0.1 ms and include 5 ms, so the same share-over-5-ms query works with its name in
place of the one above.

Neither histogram includes time a request spends waiting in the operating system before mock-server reads it.

#### Build info

`mock_server_build_info` is a gauge with labels `version`, `major_minor_version`, `group_id`, `artifact_id`, and
`git_hash`. They name the MockServer release this server answers as (`version="9.2.0"`, `git_hash="789142c1"`,
`artifact_id="mockserver-core"`), so a dashboard that reads them works unchanged.

> [!NOTE]
> **Only in this server.** `mock_server_native_build_info` is a second gauge, with labels `version` (this server's
> own), `mockserver_version`, `git_hash`, `rustc` and `target`, naming the build of this executable.

#### JVM runtime

> [!WARNING]
> **Differs from MockServer.** There is no JVM in this server, so there are no `jvm_*` or `netty_*` series. In their
> place it exposes the Prometheus standard process set and its async runtime's figures, below. See
> [`docs/divergences.md`](../divergences.md) ("`GET /mockserver/metrics` JVM series").

| Metric | Labels | Description |
| --- | --- | --- |
| `process_cpu_seconds_total` | — | User and system CPU time spent, in seconds |
| `process_resident_memory_bytes` | — | Resident memory size: what the process holds in RAM now |
| `process_max_resident_memory_bytes` | — | The largest resident memory size since the process started |
| `process_virtual_memory_bytes` | — | Virtual memory size |
| `process_virtual_memory_max_bytes` | — | The address-space limit (`ulimit -v`) |
| `process_open_fds` | — | Open file descriptors |
| `process_max_fds` | — | The open file descriptor limit |
| `process_start_time_seconds` | — | Start time of the process since the Unix epoch, in seconds |
| `process_threads` | — | Operating-system threads in the process |
| `tokio_workers_count` | — | Worker threads of the async runtime |
| `tokio_live_tasks_count` | — | Tasks alive in the async runtime |
| `tokio_global_queue_depth` | — | Tasks waiting in the runtime's global queue |
| `tokio_worker_park_total` | `worker` | Times each worker thread has parked (gone idle) |
| `tokio_worker_busy_seconds_total` | `worker` | Time each worker thread has spent busy, in seconds |

A figure the platform cannot give is left out rather than reported as zero (Linux reads `/proc/self`, macOS the
process information calls).

#### Memory and capacity

When metrics are enabled, mock-server exposes how much room the expectation store and the TCP accept queue have left —
the "is the server running out of room?" signals. All are read live at scrape time, so they add nothing to the request
path.

| Metric | Type | Description |
| --- | --- | --- |
| `mock_server_expectations_bytes` | Gauge | Estimated memory the stored expectations hold. Reported whether or not a byte budget is set. |
| `mock_server_max_expectations_bytes` | Gauge | The expectation byte budget in force ([maxExpectationsSizeInBytes](configuration.md#maximum-expectations-size-in-bytes)); `0` means the byte bound is off (the default). |
| `mock_server_expectations_byte_evicted_total` | Counter | Expectations evicted to stay within the byte budget. |
| `mock_server_accept_queue_backlog_configured` | Gauge | Configured accept-queue depth ([soBacklog](configuration.md#tcp-accept-queue-depth-so_backlog)). |
| `mock_server_accept_queue_backlog_effective` | Gauge | The smaller of the configured depth and the kernel ceiling (`/proc/sys/net/core/somaxconn`), read at startup. Emitted only on Linux, where that ceiling is readable; omitted on macOS and restricted containers rather than reported as the configured value. |
| `mock_server_inbound_connections_open` | Gauge | Client connections currently open (HTTP/1.1, HTTP/2, TLS, SOCKS and tunnels; HTTP/3 is not counted). Use it to size [maxInboundConnections](configuration.md#maximum-open-connections). |
| `mock_server_inbound_connections_rejected_total` | Counter | Connections closed on arrival because [maxInboundConnections](configuration.md#maximum-open-connections) connections were already open. |
| `mock_server_inbound_connections_idle_closed_total` | Counter | Connections closed by [inboundConnectionIdleTimeoutMillis](configuration.md#idle-connection-timeout) after being idle with nothing in progress. |
| `mock_server_http1_pipelining_wedged_connections_total` | Counter | HTTP/1.1 connections whose pipelined requests were held behind a response that made no progress for the idle connection timeout ([inboundConnectionIdleTimeoutMillis](configuration.md#idle-connection-timeout)) (the connection is then closed), or for 5 minutes when that timeout is disabled (the connection is left open). |
| `mock_server_response_write_stalls_total` | Counter | Responses cut off because their client stopped reading them for [responseWriteStallTimeoutMillis](configuration.md#response-write-stall-timeout). The `protocol` label is `http1_1`, `http2`, `http3`, `tunnel` (a CONNECT or SOCKS tunnel), `websocket` or `other`; the `scope` label is `connection` when the whole connection was closed and `stream` when one HTTP/2 or HTTP/3 stream was reset. A rising count means clients are stopping part-way through responses, or the timeout is too short for your slowest readers. |
| `mock_server_websocket_read_pauses_total` | Counter | Times a mocked WebSocket connection stopped reading because more than 128 delayed replies were still waiting to be sent on it. mock-server resumes reading once they drain, so the client is slowed down rather than failed; a rising count means clients send faster than their delayed replies are sent. |
| `mock_server_scheduler_queued_tasks` | Gauge | Tasks currently queued on the shared action scheduler pool (response delays, forward continuations, drift analysis). A sustained non-zero value means scheduled work is backing up behind the pool. |
| `mock_server_evicted_log_entries_total` | Counter | Number of event-log **entries** evicted because the event log reached its maximum size, either the entry limit ([maxLogEntries](configuration.md#maximum-log-entries-to-hold-in-memory)) or the byte limit ([maxEventLogSizeInBytes](configuration.md#maximum-event-log-size-in-bytes), on by default). Each increment is one evicted entry, not one eviction event. |

#### Event log ring buffer

Before a log entry is available to retrieve, mock-server briefly holds it in an in-memory queue while it finishes being
processed. These gauges are read live at scrape time and cover two separate places an entry's memory is held — the
short-lived processing queue, and the longer-lived store entries are kept in once processed — so a scrape can tell which
one is holding the heap if event-log memory use grows:

| Metric | Type | Description |
| --- | --- | --- |
| `mock_server_event_log_ring_occupancy` | Gauge | Log entries currently waiting in the processing queue (received, but not yet fully recorded). |
| `mock_server_event_log_ring_capacity` | Gauge | How many entries the processing queue can hold at once (`ringBufferSize` in force) before new entries are dropped. |
| `mock_server_event_log_in_flight_bytes` | Gauge | Request/response body bytes held by entries still waiting in the processing queue. |
| `mock_server_event_log_max_in_flight_bytes` | Gauge | The body-byte budget for entries waiting in the processing queue (the larger of [maxEventLogSizeInBytes](configuration.md#maximum-event-log-size-in-bytes) and a heap-derived cap); `0` means this budget is disabled. |
| `mock_server_event_log_retained_entries` | Gauge | Log entries currently kept available to retrieve, once processing has finished. |
| `mock_server_event_log_retained_bytes` | Gauge | Total request/response body bytes held by all log entries currently kept available to retrieve. |
| `mock_server_event_log_max_retained_bytes` | Gauge | The body-byte budget for entries kept available to retrieve ([maxEventLogSizeInBytes](configuration.md#maximum-event-log-size-in-bytes)); `0` means this budget is disabled. |
| `mock_server_event_log_max_retained_entries` | Gauge | How many log entries can be kept available to retrieve at once ([maxLogEntries](configuration.md#maximum-log-entries-to-hold-in-memory)). |

#### Forward/proxy metrics

Forwarded and proxied requests are tracked per upstream host: `mock_server_forward_request_duration_seconds` (a
histogram of forward latency) and `mock_server_forward_requests_total` (a counter by `status_class`) are both labelled
with `upstream_host` (host only, never the full URL or path); `mock_server_forward_upstream_protocol_total` additionally
labels the protocol actually negotiated upstream (`http2` via ALPN, or `http1_1`). To bound cardinality, at most 500
distinct upstream hosts get their own label value; any further hosts are grouped under `_other`. A null or empty host is
recorded as `unknown`.

#### Chaos metrics

When chaos testing ([Chaos testing](chaos-testing.md)) is active, additional metrics track fault injection:

- `mock_server_http_chaos_injected_total` — counter with a `fault_type` label (drop, error, latency, truncate,
  malformed, slow, quota, rateLimit, graphql)
- `mock_server_active_service_chaos` — gauge per `fault_type` of currently active chaos profiles
- `mock_server_chaos_auto_halt_total` — counter that increments each time the chaos auto-halt
  circuit-breaker ([Chaos testing](chaos-testing.md)) triggers

#### Cluster metrics

mock-server also exposes the size of the cluster it belongs to:

- `mock_server_cluster_members` — gauge of the number of members in the cluster, read live at scrape time. It reads
  `1` for a single-node deployment (clustering off, the default) and the real fleet size when
  [clustering](centralised-deployment.md#option-2-clustered-ha-fleet) is enabled. The same membership detail is
  available as JSON from the `GET /mockserver/cluster` control-plane endpoint.

## LLM token and cost metrics

When both `metricsEnabled` and `llmMetricsEnabled` are `true`, three additional Prometheus counters track LLM usage:

| Metric | Labels | Description |
| --- | --- | --- |
| `mock_server_llm_input_tokens_total` | `provider`, `model` | Cumulative input tokens |
| `mock_server_llm_output_tokens_total` | `provider`, `model` | Cumulative output tokens |
| `mock_server_llm_cost_usd_total` | `provider`, `model` | Cumulative estimated cost in USD |

These counters are incremented on both the mock path (when mock-server serves an `httpLlmResponse`) and the
forward/proxy path (when mock-server forwards requests to a real LLM provider). Cost estimation uses an internal pricing
table and is approximate. A forwarded call whose response is streamed is counted when the stream ends, from the usage
the provider reports in it; a stream that reports no usage adds nothing to these counters (see
([LLM response mocking](llm-response-mocking.md)) for what each provider needs).

The cost-budget circuit-breaker (`mock_server_llm_cost_budget_tripped_total` counter) is documented in
[LLM response mocking](llm-response-mocking.md).

```text
# Example: total LLM cost rate per hour
sum(rate(mock_server_llm_cost_usd_total[1h]))
```

Three further gauges expose the headline verdict of the latest LLM optimisation
report (*Agent optimisation*). They have no labels (single global gauges) and report the figures from
the most recently built optimisation report — `0` until a report has been built (and again after a server reset), so
build the report periodically (via the dashboard, the REST endpoint, or the `export_optimisation_report` MCP tool) to
keep them fresh.

| Metric | Description |
| --- | --- |
| `mock_server_llm_estimated_waste_usd` | Estimated recoverable LLM spend (USD) from the latest optimisation report |
| `mock_server_llm_cache_hit_ratio` | Cache-hit ratio (0–1) from the latest optimisation report |
| `mock_server_llm_one_shot_rate` | One-shot rate (0–1, fraction of non-retry calls) from the latest optimisation report |

## OpenTelemetry (OTLP) export

mock-server can push metrics and traces to an OpenTelemetry Collector (or any OTLP-compatible backend) via OTLP
HTTP/protobuf. Set the collector endpoint and enable the signals you want:

```bash
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 \
  -e MOCKSERVER_OTEL_METRICS_ENABLED=true \
  -e MOCKSERVER_OTEL_TRACES_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

`otelEndpoint` is the base URL of the OTLP HTTP collector. mock-server appends `/v1/metrics` and `/v1/traces`
automatically. If `MOCKSERVER_OTEL_ENDPOINT` is not set, mock-server falls back to the standard OpenTelemetry
`OTEL_EXPORTER_OTLP_ENDPOINT` environment variable, so existing OTel deployments work without extra configuration. See
[otelEndpoint](configuration.md#opentelemetry-metrics-genai-spans-and-trace-context) in the configuration reference
for details.

**Metrics export interval:** `otelMetricsExportIntervalSeconds` controls how often metrics are pushed (default 60
seconds, minimum 1 second).

> [!WARNING]
> **Differs from MockServer.** The OTLP metrics carry the same instruments as the scrape, with the OpenTelemetry
> process conventions (`process.cpu.time`, `process.memory.usage`, ...) in place of MockServer's JVM gauges, and no
> OpenTelemetry SDK self-metric; the resource names this server (`telemetry.sdk.language=rust`). See
> [`docs/divergences.md`](../divergences.md) ("OTLP metric export (`otelMetricsEnabled`)").

## GenAI spans

When `otelTracesEnabled` is `true`, mock-server emits OpenTelemetry GenAI semantic-convention spans for LLM completions.
Each span includes:

- `gen_ai.system` — the provider (e.g. `openai`, `anthropic`)
- `gen_ai.request.model` — the model identifier
- Token usage attributes (input and output tokens)
- Finish reason

GenAI spans fire on two paths:

- **Mock path** — when mock-server serves an `httpLlmResponse`. A mocked completion gets a span named for the API it
  answers (see the table below), and a mocked embeddings or rerank response an `embeddings` or `rerank` span. An
  embeddings or rerank span, and the token metrics, carry the input tokens the mocked response reports in the provider's
  own usage field. A response whose provider reports no tokens there, such as a Cohere rerank (billed in search units)
  or Ollama's older `/api/embeddings` endpoint, gets a span with no token counts; a Bedrock Cohere embedding is counted
  from its `X-Amzn-Bedrock-Input-Token-Count` header.
- **Forward/proxy path** — when mock-server forwards requests to a real LLM provider. The provider is detected from the
  target host (e.g. `api.openai.com` maps to OpenAI, `api.anthropic.com` maps to Anthropic). Only calls to a model get a
  span: a completion, an embeddings call (`embeddings`) or a rerank call (`rerank`). Other requests to the provider,
  such as listing models or fetching a stored response, get none.

Each span is named `<operation> <model>`, and its `gen_ai.operation.name` follows the [OpenTelemetry GenAI semantic
conventions](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md), which
require the specific operation name when one applies:

| `gen_ai.operation.name` | Used for |
| --- | --- |
| `generate_content` | Gemini `generateContent` and `streamGenerateContent`, on Google AI and on Vertex AI, and every mocked `GEMINI` completion |
| `text_completion` | legacy text completions (`/v1/completions`, including Azure OpenAI deployments), fill-in-the-middle completions (Mistral `/v1/fim/completions`, DeepSeek `/beta/completions`), Ollama `/api/generate`, and AWS Bedrock InvokeModel calls to models that take a prompt string rather than chat messages: Titan Text, AI21 Jurassic-2, Cohere Command and Command Light, Meta Llama, Mistral 7B, Mixtral 8x7B, Mistral Small (24.02) and DeepSeek-R1 |
| `chat` | every other completion: chat completions, the Responses API, Anthropic Messages, Bedrock Converse and every other Bedrock InvokeModel call, Cohere chat, Ollama `/api/chat` and the OpenAI-compatible chat endpoints of Gemini and Vertex AI |
| `embeddings`, `rerank` | embeddings and rerank calls |

In MockServer 8.0.0 and earlier every completion was named `chat`. A trace query or dashboard that filters on
`gen_ai.operation.name == "chat"` to find all completions must also match `generate_content` and `text_completion`.

## W3C trace context propagation

mock-server can extract and propagate W3C `traceparent` and `tracestate` headers across requests and responses. This
enables distributed tracing correlation when mock-server sits in a service mesh or test harness.

- **`otelPropagateTraceContext`** (default `false`) — when enabled, mock-server copies the incoming trace context
  headers to the response, so downstream tracing tooling can correlate the mock response with the original request
  trace.
- **`otelGenerateTraceId`** (default `false`) — when enabled, mock-server generates a new random W3C trace ID for
  requests that arrive without a `traceparent` header.

## Configuration reference

### Prometheus

| Property | Env var | Default | Description |
| --- | --- | --- | --- |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | `false` | Enable Prometheus metrics and the `/mockserver/metrics` endpoint |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | `false` | Enable LLM token/cost counters (requires `metricsEnabled`) |

### OpenTelemetry

| Property | Env var | Default | Description |
| --- | --- | --- | --- |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | (empty) | OTLP collector base URL (e.g. `http://collector:4318`) |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | `false` | Push metrics to OTLP |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | `false` | Export GenAI spans via OTLP |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | `60` | OTLP metrics push interval in seconds (minimum 1) |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | `false` | Copy W3C trace context headers to responses |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | `false` | Generate trace IDs for requests without `traceparent` |

## Related pages

- [Configuration](configuration.md) — full reference for all observability properties
- [LLM response mocking](llm-response-mocking.md) — LLM mocking and cost budget
- [Chaos testing](chaos-testing.md) — chaos metrics and auto-halt
- [Performance](performance.md) — performance benchmarks and tuning

---

*Derived from MockServer's documentation, [Observability](https://www.mock-server.com/mock_server/observability.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
