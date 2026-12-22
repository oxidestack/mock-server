# Эксплуатация

<!-- languages:begin -->
[English](../../../guide/operations.md) · **Русский** · [中文](../../zh/guide/operations.md) · [Español](../../es/guide/operations.md)
<!-- languages:end -->
<!-- translation of docs/guide/operations.md: dfa621844dae -->

Что нужно знать, когда сервер работает не на ноутбуке, а для команды или в конвейере: контейнер, его проверки,
память, журналы, метрики, сертификаты, плагины, кластеры и остановка. Каждый раздел ссылается на настройки, которые
он использует, на странице [Конфигурация](configuration.md).

## Контейнер

Образ `quay.io/oxidestack/mock-server:9.4.0` ([Установка](installation.md)) собран `FROM scratch`: один статический
бинарный файл, без оболочки и без менеджера пакетов. `docker exec <name> sh` не работает, а
`docker exec <name> /mock-server healthcheck` работает. Сервер запускается от пользователя `65532:65532`, слушает порт
1080 (`SERVER_PORT=1080`) и читает `mockserver.properties` из `/config` — каталога, в который этот пользователь
может писать.

Смонтируйте конфигурацию и ожидания только для чтения и укажите серверу, где они лежат:

```bash nocheck
docker run -d --rm --name inventory-mock -p 1080:1080 --memory=1g \
  -v "$PWD/mocks:/mocks:ro" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/inventory.json \
  quay.io/oxidestack/mock-server:9.4.0
```

## Работоспособность и готовность

```mermaid
sequenceDiagram
    accTitle: Как оркестратор проверяет сервер
    participant O as Оркестратор
    participant M as mock-server
    O->>M: PUT /mockserver/status (liveness)
    M-->>O: 200 и занятые порты
    O->>M: GET /mockserver/ready (readiness)
    M-->>O: 503, пока инициализаторы не закончат, затем 200
```

- **Liveness:** `PUT /mockserver/status` отвечает `200` с версией и портами, которые сервер слушает. `HEALTHCHECK`
  образа запускает `mock-server healthcheck`, который отправляет этот запрос на `localhost` на первый порт из
  `MOCKSERVER_SERVER_PORT`, иначе из `SERVER_PORT`, иначе 1080, и завершается с кодом `0` при ответе `200`. Для проверки,
  которая умеет отправлять только `GET`, задайте [`livenessHttpGetPath`](configuration.md).
- **Readiness:** `GET /mockserver/ready` отвечает `503`, пока не отработали
  [инициализаторы](configuration.md), затем `200`.
- **Ожидание по журналу:** строка `started on port: 1080` выводится, когда сервер начинает слушать порт; именно её
  ищет стратегия ожидания по журналу в Testcontainers.

```bash
curl -s http://localhost:1080/mockserver/ready
```

```text
{"status":"READY"}
```

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.4.0"
}
```

## Память

Резидентная память растёт примерно на 4,6 КиБ на каждую запись, которую хранит журнал событий, поэтому её
ограничивает настройка [`maxLogEntries`](configuration.md). Значение по умолчанию вычисляется из лимита памяти
контейнера и не превышает 250 000 записей: всегда задавайте контейнеру лимит и указывайте в
`MOCKSERVER_MAX_LOG_ENTRIES` то, что этот лимит позволяет.
[`maxEventLogSizeInBytes`](configuration.md)
вытесняет записи по оценке размера тела и заголовков каждой записи, а не по памяти, которую занимает процесс.
[Руководство по настройке памяти](configuration.md) даёт значения, с которых можно начать; на странице
[Бенчмарки](https://oxidestack.github.io/mock-server/benchmarks/) — измерения с указанием машины и нагрузки.
Бинарный файл выделяет память через mimalloc, так как собственный аллокатор статической сборки musl берёт одну
глобальную блокировку.

## Журналирование

Какие события попадают в журнал, задают [`logLevel`](configuration.md) (`MOCKSERVER_LOG_LEVEL`, `-l`) и
[`logLevelOverrides`](configuration.md). Каждая строка консоли содержит временну́ю метку UTC, уровень, цель (target) и
порт:

```text
2026-12-01T22:19:45.889312Z  INFO mock_server::server: port=1080 started on port: 1080
```

`RUST_LOG` фильтрует по target, например `RUST_LOG=mock_server=info,mock_server::matching=off`; файлы конфигурации
журналирования не читаются. Консоль отделена от журнала событий, который возвращает
`PUT /mockserver/retrieve?type=LOGS` и который читает верификация ([Отладка](debugging.md)). Строка консоли цитирует
не более первых 64 КиБ тела запроса и 128 КиБ ожидания, а следом указывает полную длину; журнал событий хранит их
целиком.

## Метрики

Включите [`metricsEnabled`](configuration.md) и снимайте `GET /mockserver/metrics`, либо отправляйте те же ряды по
[OTLP](configuration.md) или через
[Prometheus remote write](configuration.md). Ряды охватывают процесс, сборку, асинхронную среду выполнения,
HTTP-сервер, соединения, пул перенаправления и собственные счётчики сервера. В `grafana/` лежат два дашборда Grafana
на их основе: один для сервера, другой для нагрузки; `scripts/verify-otlp-metrics.sh` декодирует экспорт OTLP для
проверки. Перечень рядов — на странице [Наблюдаемость](observability.md).

## Сертификаты

Сертификаты, которые сервер предъявляет для HTTPS, подписаны его встроенным центром сертификации, ключ которого
публичен: на ноутбуке это допустимо, для чего-либо общего — нет. `mock-server run --proxy-setup` (или
`MOCKSERVER_PROXY_SETUP=true`) создаёт собственный центр сертификации и выводит строки, с помощью которых клиенты
начнут ему доверять; свойства для собственных сертификатов перечислены в разделе [Конфигурация TLS](configuration.md),
а пошаговое описание — на странице [HTTPS и TLS](tls.md).

## Плагины callback

Class callback берутся из плагинов callback, перечисленных в
[`callbackPlugins`](configuration.md) (`MOCKSERVER_CALLBACK_PLUGINS`, в образе — `/libs:/extensions`): смонтируйте
их в `/libs` или `/extensions`. Статический образ загружает плагины WASM (`.wasm`) и не может загружать нативные
(`.so`, `.dylib`, `.dll`). Каждый плагин называется в stderr при загрузке; плагин, который не загрузился, сообщается
и пропускается ([плагины callback](../../../callback-plugins.md)).

## Кластеры

Любой образ может работать в кластере ([Конфигурация кластеризации](configuration.md)): серверы с общим именем
кластера реплицируют свои ожидания по протоколам JGroups и Infinispan. `make container-tests` прогоняет против образа
кластерные случаи для Docker Compose и Helm.

## Остановка

`PUT /mockserver/stop` закрывает слушатели и даёт запросам в обработке завершиться в течение
[`stopDrainMillis`](configuration.md) (по умолчанию 15 секунд). `SIGTERM`, который отправляет
`docker stop`, и `SIGINT` завершают процесс с кодом выхода 143 или 130 — в том числе как PID 1 контейнера. Если при
запуске задано `persistExpectations`, `persistRecordedExpectations`, `persistRecordedRequestsToDisk` или
`recordOpenStreamsOnStop`, сигнал останавливает сервер так же, как `PUT /mockserver/stop`: он ждёт до `stopDrainMillis`
запросы в обработке, затем дописывает файлы и выходит. Если ничего из этого не задано, процесс завершается сразу, после
того как будут записаны уже стоящие в очереди строки консоли, и не дожидается запросов; чтобы дождаться, сначала
отправьте `PUT /mockserver/stop`.

Ожидание требует периода остановки не короче `stopDrainMillis`, иначе среда убьёт процесс раньше, чем файлы будут
записаны полностью. `docker stop` по умолчанию ждёт 10 секунд: увеличьте это время через `docker stop -t <секунды>`
или `stop_grace_period` у сервиса Docker Compose. В Kubernetes задайте `terminationGracePeriodSeconds`
([`app.terminationGracePeriodSeconds`](kubernetes.md) в Helm-чарте, по умолчанию 45 секунд — хватает на сон перед
остановкой и 15 секунд ожидания по умолчанию) больше, чем сон перед остановкой плюс `stopDrainMillis`.

## Обновление

Шаги для каждого выпуска приведены на странице [Обновление](upgrading.md).
