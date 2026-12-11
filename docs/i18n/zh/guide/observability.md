# 可观测性

<!-- languages:begin -->
[English](../../../guide/observability.md) · [Русский](../../ru/guide/observability.md) · **中文** · [Español](../../es/guide/observability.md)
<!-- languages:end -->
<!-- translation of docs/guide/observability.md: 0b953ca667b9 -->

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

如何从外部观察服务器：它提供或推送的 Prometheus 指标、它导出的 OpenTelemetry 指标和 GenAI span，以及它可以传递的 W3C 追踪上下文。这里的一切在你开启之前都是关闭的，关闭时不产生任何开销。

```mermaid
flowchart LR
    accTitle: 指标和追踪离开服务器的三种方式
    M["mock-server"] -- "GET /mockserver/metrics (scrape)" --> P["Prometheus"]
    M -- "remote write (push)" --> R["Prometheus, Mimir, VictoriaMetrics"]
    M -- "OTLP /v1/metrics and /v1/traces" --> O["OpenTelemetry Collector"]
```

## 抓取指标

启动服务器时开启 [`metricsEnabled`](configuration.md)，然后抓取 `/mockserver/metrics`，它以 Prometheus 文本格式响应（指标关闭时返回 `404`）：

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_METRICS_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

对库存服务的 42 号商品发出请求后，请求计数器会显示它：

<!-- example-setup
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_requests_received_total'
```

每个请求计数都有两个名称：一个不带前缀的 gauge，例如 `requests_received_count`，仪表板和现有的 Grafana 面板读取的是它；以及一个 counter，例如 `mock_server_requests_received_total`，它才是配合 `rate()` 和 `increase()` 使用的那个：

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

其他所有计数器、直方图和运行状态 gauge 都以 `mock_server_` 开头，计数器在输出中会加上 `_total`：`mock_server_http_chaos_injected` 的抓取和查询名称是 `mock_server_http_chaos_injected_total`。[Prometheus remote write](configuration.md) 会主动推送同样的时间序列，而不必等待抓取。`grafana/` 目录里有基于这些序列构建的两个 Grafana 仪表板。

## 时间序列

### 动作

每种被执行的动作一个计数器：`response_actions_count`、`forward_actions_count`、`sse_response_actions_count`、`llm_response_actions_count`、`error_actions_count`、`grpc_stream_response_actions_count`，以及模板、回调和其他动作的更多计数器；抓取结果会全部列出。

### 每个期望的匹配数

同时开启 [`perExpectationMetricsEnabled`](configuration.md) 时，`mock_server_expectation_matched_total{expectation_id="..."}` 统计每个期望应答的请求数。每个期望都会增加一个标签值，因此默认关闭。

### 延迟

| 直方图 | 计时范围 | 桶 |
| --- | --- | --- |
| `mock_server_request_duration_seconds` | 从收到请求到把响应交出去写入 | 0.5 ms 到 10 s |
| `mock_server_request_transport_duration_seconds` | 从读取请求头到写出响应的最后一个字节，HTTP/1.1 和每个 HTTP/2 流（不含 HTTP/3） | 0.5 ms 到 10 s，1 到 100 ms 之间较细 |
| `mock_server_request_read_to_decode_duration_seconds` | 从读取请求的第一批字节到解码完其请求头，仅 HTTP/1.1 | 从 0.1 ms 起，包括 5 ms |

第一个不包含写出响应的时间，所以慢客户端、`chunkDelay` 或繁忙的网络线程不会体现在其中。第二个包含这些，并统计每个请求，包括控制平面的请求；流式响应计时到最后一个字节。如果客户端看到了慢请求而第二个直方图没有体现，说明时间花在了别处：客户端、网络，或服务器读取请求之前。第三个通常远低于一毫秒，当客户端分片发送请求头或使用请求管线化时会增大。三者都不包含请求在被读取之前在操作系统中等待的时间。

```text
histogram_quantile(0.95, sum by (le) (rate(mock_server_request_duration_seconds_bucket[1m])))
```

服务器内部耗时超过 5 ms 的请求占比：

```text
1 - sum(rate(mock_server_request_transport_duration_seconds_bucket{le="0.005"}[1m]))
  / sum(rate(mock_server_request_transport_duration_seconds_count[1m]))
```

[`metricsRequestDurationRouteLabels`](configuration.md) 会添加按 HTTP 方法打标签的 `mock_server_request_duration_by_method_seconds`；[网络延迟](network-latency.md)中有更多查询。

### 构建

`mock_server_build_info` 带有标签 `version`、`major_minor_version`、`group_id`、`artifact_id` 和 `git_hash`，它们设为服务器所应答 API 对应的发行版，因此读取它们的仪表板可以继续工作。`mock_server_native_build_info` 给出这个可执行文件自身的构建：

```text
mock_server_build_info{artifact_id="mockserver-core",git_hash="789142c1",group_id="org.mock-server",major_minor_version="9.2",version="9.2.0"} 1.0
mock_server_native_build_info{git_hash="unknown",mockserver_version="9.2.0",rustc="1.100.0",target="aarch64-apple-darwin",version="9.2.0"} 1.0
```

### 进程与运行时

| 序列 | 标签 | 值 |
| --- | --- | --- |
| `process_cpu_seconds_total` | | 用户态与内核态 CPU 时间，单位秒 |
| `process_resident_memory_bytes` | | 当前常驻内存 |
| `process_max_resident_memory_bytes` | | 启动以来的最大常驻内存 |
| `process_virtual_memory_bytes` | | 虚拟内存 |
| `process_virtual_memory_max_bytes` | | 地址空间上限（`ulimit -v`） |
| `process_open_fds` | | 打开的文件描述符 |
| `process_max_fds` | | 文件描述符上限 |
| `process_start_time_seconds` | | 启动时间，自 Unix 纪元起的秒数 |
| `process_threads` | | 操作系统线程 |
| `tokio_workers_count` | | 异步运行时的工作线程 |
| `tokio_live_tasks_count` | | 运行时中存活的任务 |
| `tokio_global_queue_depth` | | 在运行时全局队列中等待的任务 |
| `tokio_worker_park_total` | `worker` | 每个工作线程进入空闲的次数 |
| `tokio_worker_busy_seconds_total` | `worker` | 每个工作线程的忙碌时间，单位秒 |

平台无法提供的数值会被省略，而不是报告为零（Linux 读取 `/proc/self`，macOS 调用其进程信息接口）。

### 容量

服务器空间即将耗尽的信号，全部在抓取时读取，因此不占用请求的任何开销：

| 序列 | 含义 |
| --- | --- |
| `mock_server_expectations_bytes` | 已存储期望的估算内存 |
| `mock_server_max_expectations_bytes` | 期望的字节预算，即 [`maxExpectationsSizeInBytes`](configuration.md)（`0`：关闭） |
| `mock_server_expectations_byte_evicted_total` | 为保持在预算内而被淘汰的期望 |
| `mock_server_accept_queue_backlog_configured` | [`soBacklog`](configuration.md) |
| `mock_server_accept_queue_backlog_effective` | 它与内核 `somaxconn` 中较小的一个，启动时读取；仅 Linux |
| `mock_server_inbound_connections_open` | 当前打开的客户端连接（不含 HTTP/3）：据此确定 [`maxInboundConnections`](configuration.md) 的大小 |
| `mock_server_inbound_connections_rejected_total` | 因达到该上限而在到达时被关闭的连接 |
| `mock_server_inbound_connections_idle_closed_total` | 被[空闲超时](configuration.md)关闭的连接 |
| `mock_server_http1_pipelining_wedged_connections_total` | HTTP/1.1 连接，其管线化请求排在一个无进展的响应之后，无进展时间达到空闲超时（随后连接被关闭），或在超时关闭时达到 5 分钟（连接保持打开） |
| `mock_server_response_write_stalls_total` | 被[写停滞超时](configuration.md)截断的响应；`protocol` 为 `http1_1`、`http2`、`http3`、`tunnel`、`websocket` 或 `other`，`scope` 为 `connection` 或 `stream` |
| `mock_server_websocket_read_pauses_total` | 被模拟的 WebSocket 因等待的延迟回复超过 128 条而停止读取的次数 |
| `mock_server_scheduler_queued_tasks` | 在调度器中排队的工作（延迟、转发后续处理、漂移分析）；持续高于零说明正在积压 |
| `mock_server_evicted_log_entries_total` | 在 [`maxLogEntries`](configuration.md) 或 [`maxEventLogSizeInBytes`](configuration.md) 处被淘汰的事件日志条目，每条计一次 |

### 事件日志

一条记录在被记入之前会在队列中短暂等待，之后保留到被淘汰。这些在抓取时读取的 gauge 能显示日志增长时是哪一部分占用了内存：

| 序列 | 含义 |
| --- | --- |
| `mock_server_event_log_ring_occupancy` | 在队列中等待的条目 |
| `mock_server_event_log_ring_capacity` | 队列的大小，即 [`ringBufferSize`](configuration.md) |
| `mock_server_event_log_in_flight_bytes` | 等待中条目的正文字节数 |
| `mock_server_event_log_max_in_flight_bytes` | 其预算（`0`：关闭） |
| `mock_server_event_log_retained_entries` | 已保留的条目 |
| `mock_server_event_log_retained_bytes` | 已保留条目的正文字节数 |
| `mock_server_event_log_max_retained_bytes` | 其预算，即 `maxEventLogSizeInBytes`（`0`：关闭） |
| `mock_server_event_log_max_retained_entries` | `maxLogEntries` |

`mock_server_dropped_log_events` 按 `reason`（`ring_full`、`in_flight_bytes`）统计在记录之前被丢弃的条目。

### 转发

`mock_server_forward_request_duration_seconds`（直方图）和 `mock_server_forward_requests_total`（按 `status_class`）带有 `upstream_host` 标签，只含主机，绝不含路径；`mock_server_forward_upstream_protocol_total` 增加协商得到的协议，`http2` 或 `http1_1`。最多 500 个主机拥有各自的标签值；其余共用 `_other`，空主机记为 `unknown`。`mock_server_upstream_circuit_open` 统计[熔断器](configuration.md)处于打开状态的上游数量，`mock_server_slow_requests_total` 统计超过 [`slowRequestThresholdMillis`](configuration.md) 的转发。

### 混沌

[混沌测试](chaos-testing.md)运行期间：

- `mock_server_http_chaos_injected_total`，按 `fault_type`（`drop`、`error`、`latency`、`truncate`、`malformed`、`slow`、`quota`、`rateLimit`、`graphql`）；
- `mock_server_active_service_chaos`，按 `fault_type` 的活动配置；
- `mock_server_chaos_auto_halt_total`，每次[自动停止](configuration.md)触发时计一次。

### 集群

`mock_server_cluster_members` 是集群中的服务器数量，没有[集群化](centralised-deployment.md)时为 `1`。`GET /mockserver/cluster` 以 JSON 返回成员列表。

### LLM 用量

同时开启 [`llmMetricsEnabled`](configuration.md) 时，服务器模拟（`httpLlmResponse`）或转发给真实提供方的 LLM 补全，会按 `provider` 和 `model` 计数：

| 序列 | 统计 |
| --- | --- |
| `mock_server_llm_input_tokens_total` | 输入 token |
| `mock_server_llm_output_tokens_total` | 输出 token |
| `mock_server_llm_cost_usd_total` | 按内置价格表估算的美元成本 |

流式转发在流结束时计数，依据提供方在流中报告的用量；没有用量的流不增加任何计数（每个提供方需要什么见 [LLM 响应模拟](llm-response-mocking.md)，该页还介绍成本预算和 `mock_server_llm_cost_budget_tripped_total`）。

```text
sum(rate(mock_server_llm_cost_usd_total[1h]))
```

三个无标签的 gauge 给出最近一份 LLM 优化报告的要点：`mock_server_llm_estimated_waste_usd`（可挽回的支出）、`mock_server_llm_cache_hit_ratio` 和 `mock_server_llm_one_shot_rate`（不是重试的调用占比）。在生成报告之前以及重置之后，它们读数为 `0`：请定期生成报告（在仪表板中、通过 REST，或使用 `export_optimisation_report` MCP 工具）以保持其最新（见 [AI 优化](ai-optimisation.md)）。

## 导出到 OpenTelemetry

服务器通过 OTLP HTTP 和 protobuf 推送到 OpenTelemetry Collector 或任何 OTLP 后端：

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 \
  -e MOCKSERVER_OTEL_METRICS_ENABLED=true \
  -e MOCKSERVER_OTEL_TRACES_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- [`otelEndpoint`](configuration.md) 是 collector 的基础 URL，服务器会追加 `/v1/metrics` 和 `/v1/traces`。未设置时使用标准的 `OTEL_EXPORTER_OTLP_ENDPOINT`。
- 指标每隔 `otelMetricsExportIntervalSeconds` 推送一次（默认 60，至少 1），使用与抓取相同的指标项，另加 OpenTelemetry 的进程指标（`process.cpu.time`、`process.memory.usage` 等），不含 SDK 自身指标；资源中带有 `telemetry.sdk.language=rust`。`otelMetricsTemporality` 选择累积或增量。

### GenAI span

开启 `otelTracesEnabled` 后，服务器模拟或转发的每次 LLM 调用都会得到一个遵循 OpenTelemetry GenAI 语义约定的 span，名为 `<operation> <model>`，带有 `gen_ai.system`（提供方，例如 `openai` 或 `anthropic`）、`gen_ai.request.model`、输入和输出 token 数以及结束原因。

- **模拟：**补全得到以其所应答 API 命名的 span；embeddings 或 rerank 响应得到 `embeddings` 或 `rerank` span，输入 token 数取自其提供方的用量字段。若提供方在那里不报告用量（按搜索单元计费的 Cohere rerank；Ollama 较旧的 `/api/embeddings`），则 span 不带计数；Bedrock Cohere 的 embedding 根据 `X-Amzn-Bedrock-Input-Token-Count` 头计数。
- **转发：**提供方由目标主机判定（`api.openai.com`、`api.anthropic.com` 等），只有对模型的调用才有 span：补全、embeddings、rerank。列出模型或获取已存储的响应没有 span。

`gen_ai.operation.name` 取约定中定义的最具体的操作：

| `gen_ai.operation.name` | 适用于 |
| --- | --- |
| `generate_content` | Google AI 和 Vertex AI 上的 Gemini `generateContent` 与 `streamGenerateContent`，以及每个被模拟的 `GEMINI` 补全 |
| `text_completion` | 旧式文本补全（`/v1/completions`，也包括 Azure OpenAI 部署）、中间填充（Mistral `/v1/fim/completions`、DeepSeek `/beta/completions`）、Ollama `/api/generate`，以及对接受提示字符串的模型的 Bedrock InvokeModel 调用：Titan Text、AI21 Jurassic-2、Cohere Command 和 Command Light、Meta Llama、Mistral 7B、Mixtral 8x7B、Mistral Small (24.02)、DeepSeek-R1 |
| `chat` | 其他所有补全：chat completions、Responses API、Anthropic Messages、Bedrock Converse 和其他 InvokeModel 调用、Cohere chat、Ollama `/api/chat`、Gemini 和 Vertex AI 的 OpenAI 兼容聊天端点 |
| `embeddings`, `rerank` | embeddings 和 rerank 调用 |

按 `gen_ai.operation.name == "chat"` 查找补全的查询，还必须同时匹配 `generate_content` 和 `text_completion`。

## 传递追踪上下文

当服务器位于服务网格或测试框架中时，它可以让请求的追踪与其模拟的应答保持关联：

- [`otelPropagateTraceContext`](configuration.md) 把请求的 `traceparent`（以及 `tracestate`）复制到模拟的响应上；
- `otelGenerateTraceId` 为没有 `traceparent` 的请求生成新的随机追踪 ID。

## 参考

| 属性 | 环境变量 | 默认值 | 开启 |
| --- | --- | --- | --- |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | `false` | Prometheus 序列和 `/mockserver/metrics` |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | `false` | LLM token 和成本计数器（需同时开启 `metricsEnabled`） |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | `false` | 每个期望的匹配计数器 |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | 空 | OTLP collector 的基础 URL |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | `false` | 通过 OTLP 推送指标 |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | `false` | GenAI span |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | `60` | 推送间隔，单位秒 |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | `false` | 把追踪上下文复制到响应上 |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | `false` | 为无追踪的请求生成追踪 ID |

[配置](configuration.md)列出了所有可观测性属性，包括 remote write 和 temporality；[性能](performance.md)使用这些序列来调优服务器。
