# Сетевые задержки

<!-- languages:begin -->
[English](../../../guide/network-latency.md) · **Русский** · [中文](../../zh/guide/network-latency.md) · [Español](../../es/guide/network-latency.md)
<!-- languages:end -->
<!-- translation of docs/guide/network-latency.md: a4a3c183f858 -->

Когда сервис работает медленно или медленно время от времени, первый вопрос — куда уходит время: на соединение с
сервисом, на то, как сервис готовит ответ, или на передачу ответа. mock-server, стоя на пути как прокси, замеряет время
каждого пересылаемого запроса, умеет помечать медленные и считать их в своих метриках. На этой странице мы ищем медленные
вызовы сервиса заказов из [Начала работы с прокси](../../../guide/proxy.md): его сервис склада иногда отвечает почти секунду.

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true -->

```mermaid
sequenceDiagram
    accTitle: Три фазы, время которых mock-server замеряет для пересылаемого запроса
    participant M as mock-server
    participant I as Inventory service
    Note over M: запрос начат
    M->>I: TCP connect, TLS handshake
    Note over M: соединение установлено (время соединения)
    M->>I: GET /inventory/42
    Note over I: сервис готовит ответ
    I-->>M: первый байт ответа (время до первого байта)
    I-->>M: остальное тело
    Note over M: ответ получен (полное время)
```

## Запустите сервер с замером времени

Время каждого пересылаемого запроса замеряется всегда, включать для этого ничего не нужно. Пометка медленных запросов и
метрики задержек — это настройки. Запустите сервер с порогом 500 мс и включёнными метриками:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true \
  quay.io/oxidestack/mock-server:9.2.1
```

Чтобы воспроизвести медленный сервис с помощью заглушки из [Начала работы с прокси](../../../guide/proxy.md), задайте её ответу задержку
600 мс и отправьте запрос через прокси (в примере проверки на порту 8081 нет сервиса, поэтому этот блок там не
выполняется):

```bash nocheck
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 600 }
  }
}'
curl -s -x http://localhost:1080 http://localhost:8081/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}", "delay": {"timeUnit": "MILLISECONDS", "value": 600}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## Время каждого запроса

Сервер сохраняет `timing` вместе с каждым пересланным ответом, в записи журнала о пересылке. Получите записи журнала
трафика и выберите нужную:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=LOG_ENTRIES" \
  -d '{ "path": "/inventory/42" }' | jq '.[] | select(.type == "FORWARDED_REQUEST") | .httpResponse.timing'
```

```json
{
  "connectionEstablishedMillis": 1796178700561,
  "connectionTimeInMillis": 2,
  "requestStartedMillis": 1796178700559,
  "responseReceivedMillis": 1796178701164,
  "timeToFirstByteInMillis": 605,
  "totalTimeInMillis": 605
}
```

| Поле | Что измеряет |
| --- | --- |
| `requestStartedMillis` | момент, когда сервер начал пересылку, в миллисекундах от начала эпохи |
| `connectionEstablishedMillis` | момент, когда соединение с сервисом было готово |
| `responseReceivedMillis` | момент, когда пришёл весь ответ |
| `connectionTimeInMillis` | от начала до готового соединения: разрешение имени, TCP-соединение и, для HTTPS, TLS-рукопожатие |
| `timeToFirstByteInMillis` | от начала до первого байта ответа: время соединения плюс время, которое сервис готовил ответ |
| `totalTimeInMillis` | от начала до последнего байта ответа |

По этим полям можно получить каждую фазу запроса:

- **Соединение**, `connectionTimeInMillis`: большие значения указывают на сеть, разрешение имён или медленное
  TLS-рукопожатие.
- **Ожидание**, `timeToFirstByteInMillis − connectionTimeInMillis`: время, которое сервис потратил до ответа; здесь это
  603 мс, почти всё — задержка заглушки. Медлительность внутри сервиса видна именно здесь.
- **Получение**, `totalTimeInMillis − timeToFirstByteInMillis`: передача тела; большие значения указывают на крупный
  ответ или медленный канал.

Время есть в записях журнала (`format=LOG_ENTRIES`, а также `GET /mockserver/retrieve?type=LOGS`) и в журнале
дашборда. Обычный JSON из `REQUEST_RESPONSES` его опускает, а экспорт HAR оставляет `timings` каждой записи пустыми
(`wait`, `receive` и `send` равны `0`, остальные `-1`), поэтому берите цифры из записей журнала.

## Пометка медленных запросов

Просматривать все замеры в поисках медленных — долгая работа. Если `slowRequestThresholdMillis` больше `0`, сервер
помечает каждый пересланный запрос, чьё полное время превышает порог: пишет запись `WARN`, которую показывают дашборд и
получение журнала, а при включённых метриках считает его в метрике `mock_server_slow_requests_total`.

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" | grep -A10 'slow forwarded request'
```

В записи указаны запрос, его время и порог:

```text
slow forwarded request

  GET /inventory/42

 took

  605

 ms (threshold

  500

 ms)
```

По умолчанию порог равен `0`, то есть выключен. Задайте его переменной окружения
`MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS`, в командной строке — `-Dmockserver.slowRequestThresholdMillis=500` или в
файле свойств — `mockserver.slowRequestThresholdMillis=500` ([Конфигурация](configuration.md)). Он действует только для
пересылаемых и проксируемых запросов.

## Процентили задержек из метрик

При включённых метриках (`metricsEnabled`) `GET /mockserver/metrics` отдаёт метрики Prometheus, среди них гистограммы
длительности запросов:

| Метрика | Что измеряет |
| --- | --- |
| `mock_server_request_duration_seconds` | каждый запрос, который обрабатывает сервер, — подставной, пересылаемый или к control plane, — до передачи ответа на запись |
| `mock_server_request_transport_duration_seconds` | те же запросы, от чтения заголовков запроса до записи последнего байта ответа |
| `mock_server_request_duration_by_method_seconds` | как первая, с меткой `method`; только при включённом `metricsRequestDurationRouteLabels` |
| `mock_server_slow_requests_total` | пересылаемые запросы дольше `slowRequestThresholdMillis` |

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^mock_server_(slow_requests_total|request_duration_seconds_count)'
```

```text
mock_server_request_duration_seconds_count 7
mock_server_slow_requests_total 1.0
```

Метка `method` принимает только стандартные методы HTTP, поэтому число рядов не может разрастись. Запросы для
Prometheus:

```text
# 95th percentile over every request, in a 15-minute window
histogram_quantile(0.95, rate(mock_server_request_duration_seconds_bucket[15m]))

# 95th percentile of GET requests
histogram_quantile(0.95, rate(mock_server_request_duration_by_method_seconds_bucket{method="GET"}[15m]))

# slow forwarded requests per second, in a 5-minute window
rate(mock_server_slow_requests_total[5m])
```

[Наблюдаемость](../../../guide/observability.md) перечисляет все метрики и способы их сбора.

## В Kubernetes

Поставьте сервер на путь зависимости, время которой хотите замерить, любым из шаблонов из [Прокси хаоса в
Kubernetes](chaos-kubernetes.md): Service, который отправляет вызовы в mock-server, а тот пересылает их настоящему
бэкенду; `HTTP_PROXY` и `HTTPS_PROXY` в приложении; или sidecar в поде приложения. Затем задайте то же окружение
контейнеру mock-server:

```yaml
env:
  - name: MOCKSERVER_METRICS_ENABLED
    value: "true"
  - name: MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS
    value: "500"
  - name: MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS
    value: "true"
```

и настройте Prometheus на сбор `/mockserver/metrics`. Тот же сервер может внедрять сбои в часть пересылок, пока замеряет
время всех ([Хаос-тестирование](chaos-testing.md)).

## Чего замер времени не показывает

Сервер работает на уровне HTTP и замеряет время только собственного соединения с сервисом. Он не показывает:

- что происходит между клиентом и mock-server: замер начинается, когда сервер пересылает запрос;
- разрешение имён отдельно: оно входит во время соединения;
- пакеты: повторные передачи, потери пакетов и перегрузка требуют перехвата пакетов или инструмента анализа TCP, помимо
  этого представления;
- трафик, не отправленный через него: сервер замеряет только то, что проходит через него.
