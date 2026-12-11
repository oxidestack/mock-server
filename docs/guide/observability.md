# Observability

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/observability.md) · [中文](../i18n/zh/guide/observability.md) · [Español](../i18n/es/guide/observability.md)
<!-- languages:end -->
<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

How to watch the server from outside: Prometheus metrics it serves or pushes, OpenTelemetry metrics and GenAI spans it
exports, and the W3C trace context it can carry. Everything here is off until you turn it on, and costs nothing while
off.

```mermaid
flowchart LR
    accTitle: The three ways metrics and traces leave the server
    M["mock-server"] -- "GET /mockserver/metrics (scrape)" --> P["Prometheus"]
    M -- "remote write (push)" --> R["Prometheus, Mimir, VictoriaMetrics"]
    M -- "OTLP /v1/metrics and /v1/traces" --> O["OpenTelemetry Collector"]
```

## Scrape the metrics

Start the server with [`metricsEnabled`](configuration.md#enable-metrics) and scrape `/mockserver/metrics`, which
answers in Prometheus text format (and `404` while metrics are off):

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_METRICS_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

After a request for the inventory service's item 42, the request counters show it:

<!-- example-setup
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_requests_received_total'
```

Two names exist for each of the request counts: a gauge without prefix, such as `requests_received_count`, which the
dashboard and existing Grafana boards read, and a counter, such as `mock_server_requests_received_total`, which is the
one
to use with `rate()` and `increase()`:

| Gauge | Counter |
| --- | --- |
| `requests_received_count` | `mock_server_requests_received_total` |
| `expectations_not_matched_count` | `mock_server_expectations_not_matched_total` |
| `response_expectations_matched_count` | `mock_server_response_expectations_matched_total` |
| `forward_expectations_matched_count` | `mock_server_forward_expectations_matched_total` |
| `llm_chaos_injected_count` | `mock_server_llm_chaos_injected_total` |

```text
rate(mock_server_requests_received_total[5m])
```

Every other counter, histogram and operational gauge starts with `mock_server_`, and counters gain `_total` in the
output: `mock_server_http_chaos_injected` is scraped and queried as `mock_server_http_chaos_injected_total`.
[Prometheus remote write](configuration.md#prometheus-remote-write-push-metrics) pushes the same series instead of
waiting to be scraped. `grafana/` holds two Grafana dashboards built on them.

## The series

### Actions

One counter per kind of action run: `response_actions_count`, `forward_actions_count`, `sse_response_actions_count`,
`llm_response_actions_count`, `error_actions_count`, `grpc_stream_response_actions_count`, and more for templates,
callbacks and the other actions; the scrape lists them all.

### Matches per expectation

With [`perExpectationMetricsEnabled`](configuration.md#per-expectation-match-counters) on too,
`mock_server_expectation_matched_total{expectation_id="..."}` counts the requests each expectation answered. Each
expectation adds a label value, so it is off by default.

### Latency

| Histogram | Times | Buckets |
| --- | --- | --- |
| `mock_server_request_duration_seconds` | from receiving a request to handing its response over to be written | 0.5 ms to 10 s |
| `mock_server_request_transport_duration_seconds` | from reading a request's headers to writing the last byte of its response, HTTP/1.1 and each HTTP/2 stream (not HTTP/3) | 0.5 ms to 10 s, fine between 1 and 100 ms |
| `mock_server_request_read_to_decode_duration_seconds` | from reading a request's first bytes to having decoded its headers, HTTP/1.1 only | from 0.1 ms, including 5 ms |

The first leaves out writing the response, so a slow client, `chunkDelay` or a busy network thread does not show in
it. The second includes them, and counts every request, the control plane's too; a streamed response is timed to its
last byte. If a client sees slow requests that the second does not, the time went elsewhere: the client, the network,
or before the server read the request. The third is usually well under a millisecond, and grows when a client sends its
headers in pieces or pipelines requests. None includes time a request waits in the operating system before it is read.

```text
histogram_quantile(0.95, sum by (le) (rate(mock_server_request_duration_seconds_bucket[1m])))
```

The share of requests over 5 ms, inside the server:

```text
1 - sum(rate(mock_server_request_transport_duration_seconds_bucket{le="0.005"}[1m]))
  / sum(rate(mock_server_request_transport_duration_seconds_count[1m]))
```

[`metricsRequestDurationRouteLabels`](configuration.md#per-method-request-duration-histogram-labels) adds
`mock_server_request_duration_by_method_seconds`, labelled by HTTP method; [Network latency](network-latency.md) has
more
queries.

### Build

`mock_server_build_info` has the labels `version`, `major_minor_version`, `group_id`, `artifact_id` and `git_hash`, set
to
the release whose API the server answers, so dashboards that read them keep working.
`mock_server_native_build_info` names this executable's own build:

```text
mock_server_build_info{artifact_id="mockserver-core",git_hash="789142c1",group_id="org.mock-server",major_minor_version="9.2",version="9.2.0"} 1.0
mock_server_native_build_info{git_hash="unknown",mockserver_version="9.2.0",rustc="1.100.0",target="aarch64-apple-darwin",version="9.2.0"} 1.0
```

### Process and runtime

| Series | Labels | Value |
| --- | --- | --- |
| `process_cpu_seconds_total` | | user and system CPU time, seconds |
| `process_resident_memory_bytes` | | resident memory now |
| `process_max_resident_memory_bytes` | | the most resident memory since start |
| `process_virtual_memory_bytes` | | virtual memory |
| `process_virtual_memory_max_bytes` | | the address-space limit (`ulimit -v`) |
| `process_open_fds` | | open file descriptors |
| `process_max_fds` | | the file descriptor limit |
| `process_start_time_seconds` | | start time, seconds since the Unix epoch |
| `process_threads` | | operating-system threads |
| `tokio_workers_count` | | worker threads of the async runtime |
| `tokio_live_tasks_count` | | tasks alive in the runtime |
| `tokio_global_queue_depth` | | tasks waiting in the runtime's global queue |
| `tokio_worker_park_total` | `worker` | times each worker went idle |
| `tokio_worker_busy_seconds_total` | `worker` | time each worker was busy, seconds |

A figure the platform cannot give is left out, not reported as zero (Linux reads `/proc/self`, macOS its process
information calls).

### Capacity

Signals that the server is running out of room, all read when scraped, so they cost the requests nothing:

| Series | What it shows |
| --- | --- |
| `mock_server_expectations_bytes` | estimated memory of the stored expectations |
| `mock_server_max_expectations_bytes` | the expectation byte budget, [`maxExpectationsSizeInBytes`](configuration.md#maximum-expectations-size-in-bytes) (`0`: off) |
| `mock_server_expectations_byte_evicted_total` | expectations evicted to stay within it |
| `mock_server_accept_queue_backlog_configured` | [`soBacklog`](configuration.md#tcp-accept-queue-depth-so_backlog) |
| `mock_server_accept_queue_backlog_effective` | the smaller of that and the kernel's `somaxconn`, read at start; Linux only |
| `mock_server_inbound_connections_open` | client connections open now (not HTTP/3): size [`maxInboundConnections`](configuration.md#maximum-open-connections) from it |
| `mock_server_inbound_connections_rejected_total` | connections closed on arrival at that limit |
| `mock_server_inbound_connections_idle_closed_total` | connections closed by the [idle timeout](configuration.md#idle-connection-timeout) |
| `mock_server_http1_pipelining_wedged_connections_total` | HTTP/1.1 connections whose pipelined requests sat behind a response that made no progress for the idle timeout (then closed), or for 5 minutes with the timeout off (left open) |
| `mock_server_response_write_stalls_total` | responses cut off by the [write stall timeout](configuration.md#response-write-stall-timeout); `protocol` is `http1_1`, `http2`, `http3`, `tunnel`, `websocket` or `other`, `scope` is `connection` or `stream` |
| `mock_server_websocket_read_pauses_total` | times a mocked WebSocket stopped reading because more than 128 delayed replies waited |
| `mock_server_scheduler_queued_tasks` | work queued for the scheduler (delays, forward continuations, drift analysis); a value that stays above zero means it is backing up |
| `mock_server_evicted_log_entries_total` | event log entries evicted at [`maxLogEntries`](configuration.md#maximum-log-entries-to-hold-in-memory) or [`maxEventLogSizeInBytes`](configuration.md#maximum-event-log-size-in-bytes), one per entry |

### Event log

An entry waits briefly in a queue before it is recorded, then is kept until evicted. These gauges, read when scraped,
show which of the two holds memory when the log grows:

| Series | What it shows |
| --- | --- |
| `mock_server_event_log_ring_occupancy` | entries waiting in the queue |
| `mock_server_event_log_ring_capacity` | the queue's size, [`ringBufferSize`](configuration.md#log-event-ring-buffer-size) |
| `mock_server_event_log_in_flight_bytes` | body bytes of waiting entries |
| `mock_server_event_log_max_in_flight_bytes` | the budget for those (`0`: off) |
| `mock_server_event_log_retained_entries` | entries kept |
| `mock_server_event_log_retained_bytes` | body bytes of kept entries |
| `mock_server_event_log_max_retained_bytes` | the budget for those, `maxEventLogSizeInBytes` (`0`: off) |
| `mock_server_event_log_max_retained_entries` | `maxLogEntries` |

`mock_server_dropped_log_events` counts entries dropped before they were recorded, by `reason` (`ring_full`,
`in_flight_bytes`).

### Forwarding

`mock_server_forward_request_duration_seconds` (a histogram) and `mock_server_forward_requests_total` (by
`status_class`) are labelled with the `upstream_host`, the host only, never the path;
`mock_server_forward_upstream_protocol_total` adds the protocol negotiated, `http2` or `http1_1`. At most 500 hosts get
a
label value of their own; the rest share `_other`, and an empty host is `unknown`.
`mock_server_upstream_circuit_open` counts the upstreams whose [breaker](configuration.md#upstream-circuit-breaker) is
open, and `mock_server_slow_requests_total` the forwards over
[`slowRequestThresholdMillis`](configuration.md#slow-request-threshold).

### Chaos

While [chaos testing](chaos-testing.md) runs:

- `mock_server_http_chaos_injected_total`, by `fault_type` (`drop`, `error`, `latency`, `truncate`, `malformed`,
  `slow`, `quota`, `rateLimit`, `graphql`);
- `mock_server_active_service_chaos`, the active profiles per `fault_type`;
- `mock_server_chaos_auto_halt_total`, each time the [auto-halt](configuration.md#chaos-auto-halt-circuit-breaker)
  trips.

### Cluster

`mock_server_cluster_members` is the number of servers in the cluster, `1` without
[clustering](centralised-deployment.md#option-2-clustered-ha-fleet). `GET /mockserver/cluster` gives the membership as
JSON.

### LLM usage

With [`llmMetricsEnabled`](configuration.md#llm-token-and-cost-metrics) on as well, the LLM completions the server mocks
(`httpLlmResponse`) or forwards to a real provider are counted by `provider` and `model`:

| Series | Counts |
| --- | --- |
| `mock_server_llm_input_tokens_total` | input tokens |
| `mock_server_llm_output_tokens_total` | output tokens |
| `mock_server_llm_cost_usd_total` | estimated cost in US dollars, from a built-in price table |

A streamed forward is counted when its stream ends, from the usage the provider reports in it; a stream with none adds
nothing ([LLM response mocking](llm-response-mocking.md) says what each provider needs, and covers the cost budget and
`mock_server_llm_cost_budget_tripped_total`).

```text
sum(rate(mock_server_llm_cost_usd_total[1h]))
```

Three gauges without labels carry the headline of the latest LLM optimisation report:
`mock_server_llm_estimated_waste_usd`
(recoverable spend), `mock_server_llm_cache_hit_ratio` and `mock_server_llm_one_shot_rate` (share of calls that are not
retries). They read `0` until a report is built, and again after a reset: build one regularly (in the dashboard, over
REST, or with the `export_optimisation_report` MCP tool) to keep them current ([AI optimisation](ai-optimisation.md)).

## Export to OpenTelemetry

The server pushes to an OpenTelemetry Collector, or any OTLP backend, over OTLP HTTP and protobuf:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 \
  -e MOCKSERVER_OTEL_METRICS_ENABLED=true \
  -e MOCKSERVER_OTEL_TRACES_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- [`otelEndpoint`](configuration.md#opentelemetry-metrics-genai-spans-and-trace-context) is the collector's base URL;
  `/v1/metrics` and `/v1/traces` are added. Unset, the standard `OTEL_EXPORTER_OTLP_ENDPOINT` is used.
- Metrics are pushed every `otelMetricsExportIntervalSeconds` (60 by default, at least 1), as the same instruments the
  scrape has, with OpenTelemetry's process metrics (`process.cpu.time`, `process.memory.usage`, …) and no SDK
  self-metrics; the resource says `telemetry.sdk.language=rust`. `otelMetricsTemporality` chooses cumulative or delta.

### GenAI spans

With `otelTracesEnabled`, every LLM call the server mocks or forwards gets a span following the OpenTelemetry GenAI
semantic conventions, named `<operation> <model>`, with `gen_ai.system` (the provider, such as `openai` or `anthropic`),
`gen_ai.request.model`, the input and output tokens, and the finish reason.

- **Mocked:** a completion gets a span named for the API it answers; an embeddings or rerank response an `embeddings` or
  `rerank` span, with the input tokens its provider's usage field reports. A provider that reports none there (a Cohere
  rerank, billed in search units; Ollama's older `/api/embeddings`) gives a span without counts; a Bedrock Cohere
  embedding is counted from its `X-Amzn-Bedrock-Input-Token-Count` header.
- **Forwarded:** the provider comes from the target host (`api.openai.com`, `api.anthropic.com`, …), and only calls to a
  model get a span: completions, embeddings, rerank. Listing models or fetching a stored response gets none.

`gen_ai.operation.name` is the most specific operation the conventions define:

| `gen_ai.operation.name` | For |
| --- | --- |
| `generate_content` | Gemini `generateContent` and `streamGenerateContent`, on Google AI and Vertex AI, and every mocked `GEMINI` completion |
| `text_completion` | legacy text completions (`/v1/completions`, Azure OpenAI deployments too), fill-in-the-middle (Mistral `/v1/fim/completions`, DeepSeek `/beta/completions`), Ollama `/api/generate`, and Bedrock InvokeModel calls to models that take a prompt string: Titan Text, AI21 Jurassic-2, Cohere Command and Command Light, Meta Llama, Mistral 7B, Mixtral 8x7B, Mistral Small (24.02), DeepSeek-R1 |
| `chat` | every other completion: chat completions, the Responses API, Anthropic Messages, Bedrock Converse and the other InvokeModel calls, Cohere chat, Ollama `/api/chat`, the OpenAI-compatible chat endpoints of Gemini and Vertex AI |
| `embeddings`, `rerank` | embeddings and rerank calls |

A query that finds completions by `gen_ai.operation.name == "chat"` must also match `generate_content` and
`text_completion`.

## Carry the trace context

When the server sits in a service mesh or a test harness, it can keep a request's trace together with its mocked
answer:

- [`otelPropagateTraceContext`](configuration.md#opentelemetry-metrics-genai-spans-and-trace-context) copies the
  request's `traceparent` (and `tracestate`) onto the mocked response;
- `otelGenerateTraceId` gives a request that has no `traceparent` a new random trace id.

## Reference

| Property | Environment variable | Default | Turns on |
| --- | --- | --- | --- |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | `false` | the Prometheus series and `/mockserver/metrics` |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | `false` | the LLM token and cost counters (with `metricsEnabled`) |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | `false` | the per-expectation match counter |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | empty | the OTLP collector's base URL |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | `false` | pushing metrics over OTLP |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | `false` | GenAI spans |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | `60` | the push interval, seconds |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | `false` | copying trace context onto responses |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | `false` | trace ids for untraced requests |

[Configuration](configuration.md) has every observability property, remote write and temporality included;
[Performance](performance.md) uses these series to tune the server.
