# Observabilidad

<!-- languages:begin -->
[English](../../../guide/observability.md) · [Русский](../../ru/guide/observability.md) · [中文](../../zh/guide/observability.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/observability.md: 0b953ca667b9 -->

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

Cómo observar el servidor desde fuera: las métricas de Prometheus que sirve o envía, las métricas de OpenTelemetry y los
spans GenAI que exporta, y el contexto de traza W3C que puede propagar. Todo lo de aquí está desactivado hasta que lo
activa, y no cuesta nada mientras lo está.

```mermaid
flowchart LR
    accTitle: Las tres vías por las que salen del servidor las métricas y las trazas
    M["mock-server"] -- "GET /mockserver/metrics (scrape)" --> P["Prometheus"]
    M -- "remote write (push)" --> R["Prometheus, Mimir, VictoriaMetrics"]
    M -- "OTLP /v1/metrics and /v1/traces" --> O["OpenTelemetry Collector"]
```

## Recoger las métricas

Inicie el servidor con [`metricsEnabled`](configuration.md) y consulte `/mockserver/metrics`, que responde en formato de
texto de Prometheus (y con `404` mientras las métricas están desactivadas):

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_METRICS_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

Tras una petición al artículo 42 del servicio de inventario, los contadores de peticiones lo reflejan:

<!-- example-setup
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_requests_received_total'
```

Cada recuento de peticiones tiene dos nombres: un gauge sin prefijo, como `requests_received_count`, que leen el panel
y los tableros de Grafana existentes, y un counter, como `mock_server_requests_received_total`, que es el que se debe
usar con `rate()` y `increase()`:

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

Los demás counters, histogramas y gauges operativos empiezan por `mock_server_`, y los counters ganan `_total` en la
salida: `mock_server_http_chaos_injected` se recoge y se consulta como `mock_server_http_chaos_injected_total`.
[Prometheus remote write](configuration.md) envía las mismas series en lugar de esperar a que las recojan. El directorio
`grafana/` contiene dos paneles de Grafana construidos sobre ellas.

## Las series

### Acciones

Un counter por cada tipo de acción ejecutada: `response_actions_count`, `forward_actions_count`,
`sse_response_actions_count`, `llm_response_actions_count`, `error_actions_count`, `grpc_stream_response_actions_count`
y más para plantillas, callbacks y las demás acciones; la recogida las lista todas.

### Coincidencias por expectativa

Con [`perExpectationMetricsEnabled`](configuration.md) activado también,
`mock_server_expectation_matched_total{expectation_id="..."}` cuenta las peticiones que respondió cada expectativa. Cada
expectativa añade un valor de etiqueta, por lo que está desactivado por defecto.

### Latencia

| Histograma | Mide | Cubos |
| --- | --- | --- |
| `mock_server_request_duration_seconds` | desde que se recibe una petición hasta que se entrega su respuesta para escribirla | de 0,5 ms a 10 s |
| `mock_server_request_transport_duration_seconds` | desde que se leen las cabeceras de una petición hasta que se escribe el último byte de su respuesta, HTTP/1.1 y cada flujo HTTP/2 (no HTTP/3) | de 0,5 ms a 10 s, fino entre 1 y 100 ms |
| `mock_server_request_read_to_decode_duration_seconds` | desde que se leen los primeros bytes de una petición hasta que se decodifican sus cabeceras, solo HTTP/1.1 | desde 0,1 ms, incluido 5 ms |

El primero excluye la escritura de la respuesta, de modo que un cliente lento, `chunkDelay` o un hilo de red ocupado no
aparecen en él. El segundo los incluye y cuenta todas las peticiones, también las del plano de control; una respuesta en
streaming se mide hasta su último byte. Si un cliente ve peticiones lentas que el segundo no refleja, el tiempo se fue
en otra parte: el cliente, la red o antes de que el servidor leyera la petición. El tercero suele quedar muy por debajo
de un milisegundo, y crece cuando un cliente envía sus cabeceras por trozos o encadena peticiones. Ninguno incluye el
tiempo que una petición espera en el sistema operativo antes de ser leída.

```text
histogram_quantile(0.95, sum by (le) (rate(mock_server_request_duration_seconds_bucket[1m])))
```

La proporción de peticiones de más de 5 ms, dentro del servidor:

```text
1 - sum(rate(mock_server_request_transport_duration_seconds_bucket{le="0.005"}[1m]))
  / sum(rate(mock_server_request_transport_duration_seconds_count[1m]))
```

[`metricsRequestDurationRouteLabels`](configuration.md) añade `mock_server_request_duration_by_method_seconds`, con
etiqueta del método HTTP; [Latencia de red](network-latency.md) tiene más consultas.

### Compilación

`mock_server_build_info` tiene las etiquetas `version`, `major_minor_version`, `group_id`, `artifact_id` y `git_hash`,
fijadas a la versión cuya API responde el servidor, de modo que los paneles que las leen siguen funcionando.
`mock_server_native_build_info` nombra la compilación propia de este ejecutable:

```text
mock_server_build_info{artifact_id="mockserver-core",git_hash="789142c1",group_id="org.mock-server",major_minor_version="9.2",version="9.2.0"} 1.0
mock_server_native_build_info{git_hash="unknown",mockserver_version="9.2.0",rustc="1.100.0",target="aarch64-apple-darwin",version="9.2.0"} 1.0
```

### Proceso y entorno de ejecución

| Serie | Etiquetas | Valor |
| --- | --- | --- |
| `process_cpu_seconds_total` | | tiempo de CPU de usuario y de sistema, en segundos |
| `process_resident_memory_bytes` | | memoria residente ahora |
| `process_max_resident_memory_bytes` | | la mayor memoria residente desde el inicio |
| `process_virtual_memory_bytes` | | memoria virtual |
| `process_virtual_memory_max_bytes` | | el límite del espacio de direcciones (`ulimit -v`) |
| `process_open_fds` | | descriptores de archivo abiertos |
| `process_max_fds` | | el límite de descriptores de archivo |
| `process_start_time_seconds` | | hora de inicio, en segundos desde la época Unix |
| `process_threads` | | hilos del sistema operativo |
| `tokio_workers_count` | | hilos de trabajo del entorno asíncrono |
| `tokio_live_tasks_count` | | tareas vivas en el entorno |
| `tokio_global_queue_depth` | | tareas en espera en la cola global del entorno |
| `tokio_worker_park_total` | `worker` | veces que cada hilo de trabajo quedó inactivo |
| `tokio_worker_busy_seconds_total` | `worker` | tiempo que cada hilo de trabajo estuvo ocupado, en segundos |

Una cifra que la plataforma no puede dar se omite, no se informa como cero (Linux lee `/proc/self`, macOS sus llamadas
de información de procesos).

### Capacidad

Señales de que al servidor se le acaba el espacio; todas se leen al recoger, por lo que no cuestan nada a las
peticiones:

| Serie | Qué muestra |
| --- | --- |
| `mock_server_expectations_bytes` | memoria estimada de las expectativas almacenadas |
| `mock_server_max_expectations_bytes` | el presupuesto en bytes de las expectativas, [`maxExpectationsSizeInBytes`](configuration.md) (`0`: desactivado) |
| `mock_server_expectations_byte_evicted_total` | expectativas expulsadas para mantenerse dentro de él |
| `mock_server_accept_queue_backlog_configured` | [`soBacklog`](configuration.md) |
| `mock_server_accept_queue_backlog_effective` | el menor entre ese valor y el `somaxconn` del kernel, leído al inicio; solo Linux |
| `mock_server_inbound_connections_open` | conexiones de cliente abiertas ahora (no HTTP/3): dimensione [`maxInboundConnections`](configuration.md) a partir de ella |
| `mock_server_inbound_connections_rejected_total` | conexiones cerradas al llegar por ese límite |
| `mock_server_inbound_connections_idle_closed_total` | conexiones cerradas por el [tiempo de inactividad](configuration.md) |
| `mock_server_http1_pipelining_wedged_connections_total` | conexiones HTTP/1.1 cuyas peticiones encadenadas quedaron detrás de una respuesta que no avanzó durante el tiempo de inactividad (y se cerraron), o durante 5 minutos con el tiempo desactivado (se dejaron abiertas) |
| `mock_server_response_write_stalls_total` | respuestas cortadas por el [tiempo de bloqueo de escritura](configuration.md); `protocol` es `http1_1`, `http2`, `http3`, `tunnel`, `websocket` u `other`, y `scope` es `connection` o `stream` |
| `mock_server_websocket_read_pauses_total` | veces que un WebSocket simulado dejó de leer porque esperaban más de 128 respuestas retrasadas |
| `mock_server_scheduler_queued_tasks` | trabajo en cola del planificador (retrasos, continuaciones de reenvío, análisis de deriva); un valor que se mantiene por encima de cero significa que se está acumulando |
| `mock_server_evicted_log_entries_total` | entradas del registro de eventos expulsadas por [`maxLogEntries`](configuration.md) o [`maxEventLogSizeInBytes`](configuration.md), una por entrada |

### Registro de eventos

Una entrada espera brevemente en una cola antes de registrarse y después se conserva hasta que se expulsa. Estos
gauges, leídos al recoger, muestran cuál de las dos fases retiene memoria cuando el registro crece:

| Serie | Qué muestra |
| --- | --- |
| `mock_server_event_log_ring_occupancy` | entradas en espera en la cola |
| `mock_server_event_log_ring_capacity` | el tamaño de la cola, [`ringBufferSize`](configuration.md) |
| `mock_server_event_log_in_flight_bytes` | bytes de cuerpo de las entradas en espera |
| `mock_server_event_log_max_in_flight_bytes` | el presupuesto para ellos (`0`: desactivado) |
| `mock_server_event_log_retained_entries` | entradas conservadas |
| `mock_server_event_log_retained_bytes` | bytes de cuerpo de las entradas conservadas |
| `mock_server_event_log_max_retained_bytes` | el presupuesto para ellos, `maxEventLogSizeInBytes` (`0`: desactivado) |
| `mock_server_event_log_max_retained_entries` | `maxLogEntries` |

`mock_server_dropped_log_events` cuenta las entradas descartadas antes de registrarse, por `reason` (`ring_full`,
`in_flight_bytes`).

### Reenvío

`mock_server_forward_request_duration_seconds` (un histograma) y `mock_server_forward_requests_total` (por
`status_class`) llevan la etiqueta `upstream_host`, solo el host, nunca la ruta; `mock_server_forward_upstream_protocol_total`
añade el protocolo negociado, `http2` o `http1_1`. Como máximo 500 hosts reciben un valor de etiqueta propio; el resto
comparte `_other`, y un host vacío es `unknown`. `mock_server_upstream_circuit_open` cuenta los upstreams cuyo
[interruptor](configuration.md) está abierto, y `mock_server_slow_requests_total` los reenvíos que superan
[`slowRequestThresholdMillis`](configuration.md).

### Caos

Mientras se ejecutan las [pruebas de caos](chaos-testing.md):

- `mock_server_http_chaos_injected_total`, por `fault_type` (`drop`, `error`, `latency`, `truncate`, `malformed`,
  `slow`, `quota`, `rateLimit`, `graphql`);
- `mock_server_active_service_chaos`, los perfiles activos por `fault_type`;
- `mock_server_chaos_auto_halt_total`, cada vez que se dispara la [parada automática](configuration.md).

### Clúster

`mock_server_cluster_members` es el número de servidores del clúster, `1` sin
[clustering](centralised-deployment.md). `GET /mockserver/cluster` da la pertenencia como JSON.

### Uso de LLM

Con [`llmMetricsEnabled`](configuration.md) activado también, las completions de LLM que el servidor simula
(`httpLlmResponse`) o reenvía a un proveedor real se cuentan por `provider` y `model`:

| Serie | Cuenta |
| --- | --- |
| `mock_server_llm_input_tokens_total` | tokens de entrada |
| `mock_server_llm_output_tokens_total` | tokens de salida |
| `mock_server_llm_cost_usd_total` | coste estimado en dólares estadounidenses, a partir de una tabla de precios incorporada |

Un reenvío en streaming se cuenta cuando termina su flujo, a partir del uso que el proveedor informa en él; un flujo sin
ese dato no suma nada ([Simulación de respuestas LLM](llm-response-mocking.md) dice qué necesita cada proveedor, y trata
el presupuesto de coste y `mock_server_llm_cost_budget_tripped_total`).

```text
sum(rate(mock_server_llm_cost_usd_total[1h]))
```

Tres gauges sin etiquetas llevan lo esencial del último informe de optimización de LLM:
`mock_server_llm_estimated_waste_usd` (gasto recuperable), `mock_server_llm_cache_hit_ratio` y
`mock_server_llm_one_shot_rate` (proporción de llamadas que no son reintentos). Valen `0` hasta que se genera un informe,
y de nuevo tras un reinicio: genere uno con regularidad (en el panel, por REST o con la herramienta MCP
`export_optimisation_report`) para mantenerlos al día ([Optimización de IA](ai-optimisation.md)).

## Exportar a OpenTelemetry

El servidor envía a un OpenTelemetry Collector, o a cualquier backend OTLP, por OTLP HTTP y protobuf:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 \
  -e MOCKSERVER_OTEL_METRICS_ENABLED=true \
  -e MOCKSERVER_OTEL_TRACES_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- [`otelEndpoint`](configuration.md) es la URL base del collector; se añaden `/v1/metrics` y `/v1/traces`. Si no se
  define, se usa el estándar `OTEL_EXPORTER_OTLP_ENDPOINT`.
- Las métricas se envían cada `otelMetricsExportIntervalSeconds` (60 por defecto, al menos 1), como los mismos
  instrumentos que tiene la recogida, con las métricas de proceso de OpenTelemetry (`process.cpu.time`,
  `process.memory.usage`, …) y sin métricas propias del SDK; el recurso indica `telemetry.sdk.language=rust`.
  `otelMetricsTemporality` elige entre acumulativa o delta.

### Spans GenAI

Con `otelTracesEnabled`, cada llamada a un LLM que el servidor simula o reenvía obtiene un span que sigue las
convenciones semánticas GenAI de OpenTelemetry, con nombre `<operation> <model>`, con `gen_ai.system` (el proveedor,
como `openai` o `anthropic`), `gen_ai.request.model`, los tokens de entrada y salida y el motivo de finalización.

- **Simulada:** una completion obtiene un span con el nombre de la API a la que responde; una respuesta de embeddings o
  rerank, un span `embeddings` o `rerank`, con los tokens de entrada que informa el campo de uso de su proveedor. Un
  proveedor que no informa ninguno ahí (un rerank de Cohere, facturado en unidades de búsqueda; el `/api/embeddings`
  antiguo de Ollama) da un span sin recuentos; un embedding de Bedrock Cohere se cuenta a partir de su cabecera
  `X-Amzn-Bedrock-Input-Token-Count`.
- **Reenviada:** el proveedor se deduce del host de destino (`api.openai.com`, `api.anthropic.com`, …), y solo las
  llamadas a un modelo obtienen un span: completions, embeddings, rerank. Listar modelos u obtener una respuesta
  almacenada no genera ninguno.

`gen_ai.operation.name` es la operación más específica que definen las convenciones:

| `gen_ai.operation.name` | Para |
| --- | --- |
| `generate_content` | `generateContent` y `streamGenerateContent` de Gemini, en Google AI y Vertex AI, y toda completion `GEMINI` simulada |
| `text_completion` | completions de texto heredadas (`/v1/completions`, también los despliegues de Azure OpenAI), relleno intermedio (Mistral `/v1/fim/completions`, DeepSeek `/beta/completions`), Ollama `/api/generate` y llamadas Bedrock InvokeModel a modelos que toman una cadena de prompt: Titan Text, AI21 Jurassic-2, Cohere Command y Command Light, Meta Llama, Mistral 7B, Mixtral 8x7B, Mistral Small (24.02), DeepSeek-R1 |
| `chat` | todas las demás completions: chat completions, la Responses API, Anthropic Messages, Bedrock Converse y las otras llamadas InvokeModel, Cohere chat, Ollama `/api/chat`, los endpoints de chat compatibles con OpenAI de Gemini y Vertex AI |
| `embeddings`, `rerank` | llamadas de embeddings y rerank |

Una consulta que busque completions por `gen_ai.operation.name == "chat"` debe coincidir también con `generate_content`
y `text_completion`.

## Propagar el contexto de traza

Cuando el servidor está en una malla de servicios o en un entorno de pruebas, puede mantener junta la traza de una
petición y su respuesta simulada:

- [`otelPropagateTraceContext`](configuration.md) copia el `traceparent` de la petición (y `tracestate`) en la respuesta
  simulada;
- `otelGenerateTraceId` da a una petición sin `traceparent` un nuevo id de traza aleatorio.

## Referencia

| Propiedad | Variable de entorno | Valor por defecto | Activa |
| --- | --- | --- | --- |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | `false` | las series de Prometheus y `/mockserver/metrics` |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | `false` | los counters de tokens y coste de LLM (con `metricsEnabled`) |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | `false` | el counter de coincidencias por expectativa |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | vacío | la URL base del collector OTLP |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | `false` | el envío de métricas por OTLP |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | `false` | los spans GenAI |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | `60` | el intervalo de envío, en segundos |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | `false` | copiar el contexto de traza en las respuestas |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | `false` | ids de traza para peticiones sin traza |

[Configuración](configuration.md) tiene todas las propiedades de observabilidad, incluidos remote write y la
temporalidad; [Rendimiento](performance.md) usa estas series para ajustar el servidor.
