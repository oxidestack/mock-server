# Наблюдаемость

<!-- languages:begin -->
[English](../../../guide/observability.md) · **Русский** · [中文](../../zh/guide/observability.md) · [Español](../../es/guide/observability.md)
<!-- languages:end -->
<!-- translation of docs/guide/observability.md: 0b953ca667b9 -->

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

Как наблюдать за сервером снаружи: метрики Prometheus, которые он отдаёт или отправляет сам, метрики OpenTelemetry и
спаны GenAI, которые он экспортирует, и контекст трассировки W3C, который он умеет передавать дальше. Всё это выключено,
пока вы не включите, и ничего не стоит, пока выключено.

```mermaid
flowchart LR
    accTitle: Три пути, которыми метрики и трассы покидают сервер
    M["mock-server"] -- "GET /mockserver/metrics (scrape)" --> P["Prometheus"]
    M -- "remote write (push)" --> R["Prometheus, Mimir, VictoriaMetrics"]
    M -- "OTLP /v1/metrics and /v1/traces" --> O["OpenTelemetry Collector"]
```

## Сбор метрик

Запустите сервер с [`metricsEnabled`](configuration.md) и снимайте `/mockserver/metrics`: он отвечает в текстовом формате
Prometheus (а пока метрики выключены, возвращает `404`):

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_METRICS_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

После запроса к позиции 42 сервиса склада это видно в счётчиках запросов:

<!-- example-setup
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_requests_received_total'
```

У каждого счётчика запросов два имени: gauge без префикса, например `requests_received_count`, который читают дашборд и
существующие панели Grafana, и counter, например `mock_server_requests_received_total`, который и нужно использовать с
`rate()` и `increase()`:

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

Все остальные счётчики, гистограммы и операционные gauge начинаются с `mock_server_`, а у счётчиков в выводе появляется
`_total`: `mock_server_http_chaos_injected` снимается и запрашивается как `mock_server_http_chaos_injected_total`.
[Prometheus remote write](configuration.md) отправляет те же ряды сам, не дожидаясь сбора. В каталоге `grafana/` лежат два
дашборда Grafana, построенные на них.

## Ряды

### Действия

По одному счётчику на каждый вид выполненных действий: `response_actions_count`, `forward_actions_count`,
`sse_response_actions_count`, `llm_response_actions_count`, `error_actions_count`, `grpc_stream_response_actions_count`
и другие для шаблонов, обратных вызовов и остальных действий; полный список есть в выводе.

### Совпадения по ожиданиям

Если включён ещё и [`perExpectationMetricsEnabled`](configuration.md),
`mock_server_expectation_matched_total{expectation_id="..."}` считает запросы, на которые ответило каждое ожидание.
Каждое ожидание добавляет значение метки, поэтому по умолчанию это выключено.

### Задержка

| Гистограмма | Что измеряет | Корзины |
| --- | --- | --- |
| `mock_server_request_duration_seconds` | от получения запроса до передачи ответа на запись | от 0,5 мс до 10 с |
| `mock_server_request_transport_duration_seconds` | от чтения заголовков запроса до записи последнего байта ответа, HTTP/1.1 и каждый поток HTTP/2 (не HTTP/3) | от 0,5 мс до 10 с, мелко между 1 и 100 мс |
| `mock_server_request_read_to_decode_duration_seconds` | от чтения первых байтов запроса до разбора его заголовков, только HTTP/1.1 | от 0,1 мс, включая 5 мс |

Первая не включает запись ответа, поэтому медленный клиент, `chunkDelay` или занятый сетевой поток в ней не видны. Вторая
их включает и считает каждый запрос, в том числе запросы control plane; потоковый ответ измеряется до последнего байта.
Если клиент видит медленные запросы, которых нет во второй, время ушло в другом месте: у клиента, в сети или до того, как
сервер прочитал запрос. Третья обычно далеко меньше миллисекунды и растёт, когда клиент присылает заголовки по частям или
конвейеризует запросы. Ни одна не включает время, которое запрос ждёт в операционной системе до чтения.

```text
histogram_quantile(0.95, sum by (le) (rate(mock_server_request_duration_seconds_bucket[1m])))
```

Доля запросов дольше 5 мс внутри сервера:

```text
1 - sum(rate(mock_server_request_transport_duration_seconds_bucket{le="0.005"}[1m]))
  / sum(rate(mock_server_request_transport_duration_seconds_count[1m]))
```

[`metricsRequestDurationRouteLabels`](configuration.md) добавляет `mock_server_request_duration_by_method_seconds` с меткой
по HTTP-методу; больше запросов в разделе [Сетевая задержка](network-latency.md).

### Сборка

У `mock_server_build_info` метки `version`, `major_minor_version`, `group_id`, `artifact_id` и `git_hash`; они указывают
выпуск, API которого отвечает сервер, поэтому дашборды, читающие их, продолжают работать.
`mock_server_native_build_info` называет собственную сборку этого исполняемого файла:

```text
mock_server_build_info{artifact_id="mockserver-core",git_hash="789142c1",group_id="org.mock-server",major_minor_version="9.2",version="9.2.0"} 1.0
mock_server_native_build_info{git_hash="unknown",mockserver_version="9.2.0",rustc="1.100.0",target="aarch64-apple-darwin",version="9.2.0"} 1.0
```

### Процесс и среда выполнения

| Ряд | Метки | Значение |
| --- | --- | --- |
| `process_cpu_seconds_total` | | время ЦП, пользовательское и системное, секунды |
| `process_resident_memory_bytes` | | резидентная память сейчас |
| `process_max_resident_memory_bytes` | | максимум резидентной памяти с запуска |
| `process_virtual_memory_bytes` | | виртуальная память |
| `process_virtual_memory_max_bytes` | | предел адресного пространства (`ulimit -v`) |
| `process_open_fds` | | открытые файловые дескрипторы |
| `process_max_fds` | | предел файловых дескрипторов |
| `process_start_time_seconds` | | время запуска, секунды с эпохи Unix |
| `process_threads` | | потоки операционной системы |
| `tokio_workers_count` | | рабочие потоки асинхронной среды выполнения |
| `tokio_live_tasks_count` | | живые задачи в среде выполнения |
| `tokio_global_queue_depth` | | задачи, ожидающие в глобальной очереди среды выполнения |
| `tokio_worker_park_total` | `worker` | сколько раз каждый рабочий поток простаивал |
| `tokio_worker_busy_seconds_total` | `worker` | время занятости каждого рабочего потока, секунды |

Значение, которое платформа дать не может, пропускается, а не сообщается нулём (Linux читает `/proc/self`, macOS — свои
вызовы информации о процессе).

### Ёмкость

Признаки того, что у сервера кончается место; все читаются при сборе, поэтому запросам ничего не стоят:

| Ряд | Что показывает |
| --- | --- |
| `mock_server_expectations_bytes` | оценка памяти сохранённых ожиданий |
| `mock_server_max_expectations_bytes` | бюджет ожиданий в байтах, [`maxExpectationsSizeInBytes`](configuration.md) (`0`: выключено) |
| `mock_server_expectations_byte_evicted_total` | ожидания, вытесненные ради соблюдения бюджета |
| `mock_server_accept_queue_backlog_configured` | [`soBacklog`](configuration.md) |
| `mock_server_accept_queue_backlog_effective` | меньшее из него и `somaxconn` ядра, читается при запуске; только Linux |
| `mock_server_inbound_connections_open` | открытые сейчас клиентские соединения (не HTTP/3): по нему подбирают [`maxInboundConnections`](configuration.md) |
| `mock_server_inbound_connections_rejected_total` | соединения, закрытые сразу при приёме из-за этого предела |
| `mock_server_inbound_connections_idle_closed_total` | соединения, закрытые по [тайм-ауту простоя](configuration.md) |
| `mock_server_http1_pipelining_wedged_connections_total` | соединения HTTP/1.1, у которых конвейеризованные запросы стояли за ответом, не продвигавшимся в течение тайм-аута простоя (затем соединение закрыто) или 5 минут при выключенном тайм-ауте (оставлено открытым) |
| `mock_server_response_write_stalls_total` | ответы, оборванные [тайм-аутом зависшей записи](configuration.md); `protocol` — `http1_1`, `http2`, `http3`, `tunnel`, `websocket` или `other`, `scope` — `connection` или `stream` |
| `mock_server_websocket_read_pauses_total` | сколько раз имитируемый WebSocket прекращал чтение, потому что ждали более 128 отложенных ответов |
| `mock_server_scheduler_queued_tasks` | работа в очереди планировщика (задержки, продолжения пересылки, анализ дрейфа); значение, не опускающееся до нуля, значит, что очередь копится |
| `mock_server_evicted_log_entries_total` | записи журнала событий, вытесненные при [`maxLogEntries`](configuration.md) или [`maxEventLogSizeInBytes`](configuration.md), по одной на запись |

### Журнал событий

Запись недолго ждёт в очереди, прежде чем будет сохранена, и хранится до вытеснения. Эти gauge, читаемые при сборе,
показывают, что из двух удерживает память, когда журнал растёт:

| Ряд | Что показывает |
| --- | --- |
| `mock_server_event_log_ring_occupancy` | записи, ожидающие в очереди |
| `mock_server_event_log_ring_capacity` | размер очереди, [`ringBufferSize`](configuration.md) |
| `mock_server_event_log_in_flight_bytes` | байты тел ожидающих записей |
| `mock_server_event_log_max_in_flight_bytes` | бюджет для них (`0`: выключено) |
| `mock_server_event_log_retained_entries` | сохранённые записи |
| `mock_server_event_log_retained_bytes` | байты тел сохранённых записей |
| `mock_server_event_log_max_retained_bytes` | бюджет для них, `maxEventLogSizeInBytes` (`0`: выключено) |
| `mock_server_event_log_max_retained_entries` | `maxLogEntries` |

`mock_server_dropped_log_events` считает записи, отброшенные до сохранения, по `reason` (`ring_full`, `in_flight_bytes`).

### Пересылка

`mock_server_forward_request_duration_seconds` (гистограмма) и `mock_server_forward_requests_total` (по `status_class`)
помечены `upstream_host`: только хост, никогда не путь; `mock_server_forward_upstream_protocol_total` добавляет
согласованный протокол, `http2` или `http1_1`. Собственное значение метки получают не более 500 хостов; остальные делят
`_other`, а пустой хост называется `unknown`. `mock_server_upstream_circuit_open` считает вышестоящие серверы, у которых
[предохранитель](configuration.md) разомкнут, а `mock_server_slow_requests_total` — пересылки дольше
[`slowRequestThresholdMillis`](configuration.md).

### Хаос

Пока работает [хаос-тестирование](chaos-testing.md):

- `mock_server_http_chaos_injected_total`, по `fault_type` (`drop`, `error`, `latency`, `truncate`, `malformed`,
  `slow`, `quota`, `rateLimit`, `graphql`);
- `mock_server_active_service_chaos`, активные профили по `fault_type`;
- `mock_server_chaos_auto_halt_total`, при каждом срабатывании [автоостановки](configuration.md).

### Кластер

`mock_server_cluster_members` — число серверов в кластере, `1` без
[кластеризации](centralised-deployment.md). `GET /mockserver/cluster` возвращает состав в виде JSON.

### Использование LLM

Если включён ещё и [`llmMetricsEnabled`](configuration.md), завершения LLM, которые сервер имитирует (`httpLlmResponse`)
или пересылает настоящему провайдеру, считаются по `provider` и `model`:

| Ряд | Считает |
| --- | --- |
| `mock_server_llm_input_tokens_total` | входные токены |
| `mock_server_llm_output_tokens_total` | выходные токены |
| `mock_server_llm_cost_usd_total` | оценку стоимости в долларах США по встроенной таблице цен |

Потоковая пересылка учитывается, когда поток заканчивается, по использованию, которое провайдер сообщает в нём; поток без
таких данных ничего не добавляет ([Имитация ответов LLM](llm-response-mocking.md) говорит, что нужно каждому провайдеру,
и описывает бюджет стоимости и `mock_server_llm_cost_budget_tripped_total`).

```text
sum(rate(mock_server_llm_cost_usd_total[1h]))
```

Три gauge без меток несут главное из последнего отчёта по оптимизации LLM: `mock_server_llm_estimated_waste_usd`
(возвращаемые расходы), `mock_server_llm_cache_hit_ratio` и `mock_server_llm_one_shot_rate` (доля вызовов, не
являющихся повторами). Пока отчёт не построен и после сброса они равны `0`: стройте отчёт регулярно (в дашборде, через
REST или инструментом MCP `export_optimisation_report`), чтобы значения были актуальными ([Оптимизация ИИ](ai-optimisation.md)).

## Экспорт в OpenTelemetry

Сервер отправляет данные в OpenTelemetry Collector или любой бэкенд OTLP по OTLP HTTP и protobuf:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 \
  -e MOCKSERVER_OTEL_METRICS_ENABLED=true \
  -e MOCKSERVER_OTEL_TRACES_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- [`otelEndpoint`](configuration.md) — базовый URL коллектора; `/v1/metrics` и `/v1/traces` добавляются к нему. Если не
  задан, используется стандартный `OTEL_EXPORTER_OTLP_ENDPOINT`.
- Метрики отправляются каждые `otelMetricsExportIntervalSeconds` (по умолчанию 60, не менее 1) теми же инструментами,
  что и при сборе, вместе с метриками процесса OpenTelemetry (`process.cpu.time`, `process.memory.usage`, …) и без
  собственных метрик SDK; ресурс содержит `telemetry.sdk.language=rust`. `otelMetricsTemporality` выбирает накопительную
  или дельта-темпоральность.

### Спаны GenAI

При `otelTracesEnabled` каждый вызов LLM, который сервер имитирует или пересылает, получает спан по семантическим
соглашениям OpenTelemetry GenAI с именем `<operation> <model>` и атрибутами `gen_ai.system` (провайдер, например `openai`
или `anthropic`), `gen_ai.request.model`, входные и выходные токены и причина завершения.

- **Имитация:** завершение получает спан с именем API, на который отвечает; ответ embeddings или rerank — спан
  `embeddings` или `rerank` со входными токенами из поля использования его провайдера. Провайдер, который там ничего не
  сообщает (rerank у Cohere, тарифицируемый в поисковых единицах; более старый `/api/embeddings` у Ollama), даёт спан без
  счётчиков; embedding Bedrock Cohere считается по заголовку `X-Amzn-Bedrock-Input-Token-Count`.
- **Пересылка:** провайдер определяется по целевому хосту (`api.openai.com`, `api.anthropic.com`, …), а спан получают
  только вызовы модели: завершения, embeddings, rerank. Список моделей или получение сохранённого ответа спана не дают.

`gen_ai.operation.name` — наиболее конкретная операция из определённых соглашениями:

| `gen_ai.operation.name` | Для чего |
| --- | --- |
| `generate_content` | Gemini `generateContent` и `streamGenerateContent` в Google AI и Vertex AI и каждое имитируемое завершение `GEMINI` |
| `text_completion` | устаревшие текстовые завершения (`/v1/completions`, в том числе развёртывания Azure OpenAI), заполнение середины (Mistral `/v1/fim/completions`, DeepSeek `/beta/completions`), Ollama `/api/generate` и вызовы Bedrock InvokeModel к моделям, принимающим строку-запрос: Titan Text, AI21 Jurassic-2, Cohere Command и Command Light, Meta Llama, Mistral 7B, Mixtral 8x7B, Mistral Small (24.02), DeepSeek-R1 |
| `chat` | все остальные завершения: chat completions, Responses API, Anthropic Messages, Bedrock Converse и прочие вызовы InvokeModel, Cohere chat, Ollama `/api/chat`, совместимые с OpenAI чат-точки Gemini и Vertex AI |
| `embeddings`, `rerank` | вызовы embeddings и rerank |

Запрос, который ищет завершения по `gen_ai.operation.name == "chat"`, должен также охватывать `generate_content` и
`text_completion`.

## Перенос контекста трассировки

Когда сервер стоит в сервисной сетке или тестовом стенде, он может сохранить трассу запроса вместе с имитированным
ответом:

- [`otelPropagateTraceContext`](configuration.md) копирует `traceparent` запроса (и `tracestate`) в имитированный ответ;
- `otelGenerateTraceId` выдаёт запросу без `traceparent` новый случайный идентификатор трассы.

## Справочник

| Свойство | Переменная окружения | По умолчанию | Что включает |
| --- | --- | --- | --- |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | `false` | ряды Prometheus и `/mockserver/metrics` |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | `false` | счётчики токенов и стоимости LLM (вместе с `metricsEnabled`) |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | `false` | счётчик совпадений по ожиданиям |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | пусто | базовый URL коллектора OTLP |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | `false` | отправку метрик по OTLP |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | `false` | спаны GenAI |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | `60` | интервал отправки, секунды |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | `false` | копирование контекста трассировки в ответы |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | `false` | идентификаторы трасс для запросов без трассы |

В [Конфигурации](configuration.md) перечислены все свойства наблюдаемости, включая remote write и темпоральность;
[Производительность](performance.md) использует эти ряды для настройки сервера.
