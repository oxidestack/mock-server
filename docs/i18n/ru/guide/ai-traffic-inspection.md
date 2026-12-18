# Инспекция трафика агента

<!-- languages:begin -->
[English](../../../guide/ai-traffic-inspection.md) · **Русский** · [中文](../../zh/guide/ai-traffic-inspection.md) · [Español](../../es/guide/ai-traffic-inspection.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-traffic-inspection.md: 67d515eed888 -->

ИИ-агент для программирования или созданный вами агент общается со своим провайдером модели и MCP-серверами по HTTPS,
и вы ничего этого не видите: ни промпта, который он действительно отправил, ни инструментов, которые он предложил, ни
потраченных токенов. Поставьте сервер между агентом и провайдером как HTTPS-прокси, и каждый обмен будет записан, в
том числе потоковые ответы, без изменений в коде агента. После этого разговоры можно читать в дашборде, экспортировать
и превращать в фикстуры, которые воспроизводят провайдера в ваших тестах.

```mermaid
sequenceDiagram
    accTitle: Вызов агента к провайдеру через сервер
    participant A as Агент
    participant M as mock-server
    participant P as api.anthropic.com
    A->>M: CONNECT api.anthropic.com:443
    Note over A,M: TLS с сертификатом, подписанным CA сервера
    A->>M: POST /v1/messages
    M->>P: POST /v1/messages
    P-->>M: потоковый ответ
    M-->>A: каждое событие по мере поступления
    Note over M: обмен записывается
```

Сервер расшифровывает проксируемый трафик, предъявляя для каждого хоста сертификат, подписанный его собственным
удостоверяющим центром (CA). Агент должен доверять этому CA; остальное — настройка прокси.

## Запуск сервера

Любой сервер работает как прокси на том же порту, что и его моки. Запустите его с `--proxy-setup`, чтобы он создал
собственный CA для этой машины:

```sh
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.2.2 --proxy-setup
```

или с бинарным файлом, собранным из этого репозитория ([Установка](installation.md)):

```sh
target/release/mock-server run -p 1080 --proxy-setup
```

Он готов, когда отвечает на запрос статуса:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Другие способы запуска, в том числе в Kubernetes и из тестов, описаны в разделе [Запуск сервера](running.md).

## Доверие к его удостоверяющему центру

Запросите у сервера его CA и настройки, которые его используют. Простым текстом, готовым для вставки:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration -H 'Accept: text/plain'
```

```text
MockServer proxy setup
======================
CA certificate: /work/mockserver-ca.pem
HTTPS proxy:    http://localhost:1080

export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem

Note: containerised clients must replace "localhost" with a host reachable from the container (e.g. host.docker.internal).
```

Здесь сервер работает в `/work`: при запуске он записывает CA в `mockserver-ca.pem` в своём рабочем каталоге, пишет в
журнал, куда именно, и печатает тот же блок. В виде JSON конечная точка отдаёт `caCertificatePath`,
`caCertificatePem` (сам сертификат), `httpsProxy`, `environmentVariables` (для `unix` и `powershell`),
`usingDefaultCa` и `warning`, пока используется CA по умолчанию. Из контейнера берите сертификат из JSON, поскольку в
образе нет оболочки, чтобы скопировать файл:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

> [!CAUTION]
> Без `--proxy-setup` сервер использует CA по умолчанию, закрытый ключ которого общеизвестен. Тогда любой, кто может
> обратиться к прокси, сможет выдать себя за любой HTTPS-сайт перед клиентом, доверяющим этому CA. Используйте CA по
> умолчанию только на собственной машине, при закрытом для других порте; `usingDefaultCa` показывает, какой CA
> используется. О CA и о добавлении его в хранилища доверия подробно рассказывает страница [TLS](tls.md).

## Направление агента через сервер

Есть два пути:

- **Через прокси.** `HTTPS_PROXY` и CA, заданные в окружении агента. Работает с любым агентом без изменения кода, а
  вызовы по-прежнему доходят до настоящего провайдера, так что вы записываете настоящий трафик.
- **Через базовый URL.** Если SDK позволяет задать базовый URL, укажите `http://localhost:1080`. Обычный HTTP к
  серверу, CA не нужен. Сервер отвечает вместо провайдера: из моков ([Имитация ответов LLM](llm-response-mocking.md))
  или пересылая запрос провайдеру через ожидание пересылки.

### Claude Code и OpenCode

Оба — программы на Node.js: они следуют `HTTPS_PROXY`, а `NODE_EXTRA_CA_CERTS` добавляет CA к тем, которым Node.js уже
доверяет. С путём, который напечатал сервер:

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
claude        # or: opencode
```

Теперь каждый вызов `api.anthropic.com` (или провайдера, которого использует OpenCode) и MCP-серверов по HTTP идёт
через сервер. Потоковые ответы передаются дальше событие за событием, поэтому агент откликается так же быстро, как
прежде. Чтобы сохранить настройки, добавьте два экспорта в профиль оболочки.

### Python SDK, LangChain и LangGraph

Python SDK Anthropic и OpenAI используют `httpx`, который следует `HTTPS_PROXY` и `SSL_CERT_FILE`; `requests` читает
`REQUESTS_CA_BUNDLE`:

```sh
export HTTPS_PROXY=http://localhost:1080
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem
```

LangChain, LangGraph и другие Python-фреймворки используют эти SDK внутри, так что окружения достаточно. Клиент,
который вы создаёте сами, принимает прокси и CA напрямую:

```python
import anthropic
import httpx

client = anthropic.Anthropic(
    http_client=httpx.Client(proxy="http://localhost:1080", verify="/work/mockserver-ca.pem"),
)
```

`openai.OpenAI(http_client=httpx.Client(...))` принимает тот же клиент.

### LlamaIndex

LlamaIndex берёт модель из `Settings`. Задайте ей такую, у которой базовый URL — сервер:

```python
from llama_index.core import Settings
from llama_index.llms.openai import OpenAI

Settings.llm = OpenAI(model="gpt-4o", api_base="http://localhost:1080/v1", api_key="sk-test")
```

или задайте `OPENAI_BASE_URL=http://localhost:1080/v1` до запуска процесса. Для моделей Anthropic
(`llama_index.llms.anthropic`) базой служит `http://localhost:1080`. Подставной провайдер ключ не проверяет.

### OpenAI Agents SDK

`set_default_openai_client` заменяет клиент, которым пользуются все агенты:

```python
from openai import AsyncOpenAI
from agents import Agent, Runner, set_default_openai_client

set_default_openai_client(AsyncOpenAI(base_url="http://localhost:1080/v1", api_key="sk-test"))

agent = Agent(name="stock-assistant", instructions="Answer in one sentence.", model="gpt-4o")
result = await Runner.run(agent, "How many of item 42 are in stock?")
```

`OPENAI_BASE_URL` здесь тоже работает, через библиотеку `openai` внутри.

### MCP-серверы

MCP-сервер, к которому обращаются по HTTP или Streamable HTTP, записывается как любой другой вызов HTTPS. Сервер по
**stdio** записать нельзя: он общается с агентом через каналы локального процесса, и сетевого трафика для перехвата
нет. Чтобы видеть трафик MCP, используйте сервер, который говорит по HTTP.

## Чтение разговоров

Дашборд по адресу `http://localhost:1080/mockserver/dashboard` показывает записанное ([Дашборд](dashboard.md)):

- **Traffic** перечисляет каждый запрос с его ответом, подставным или пересланным. Выберите запрос, чтобы открыть
  подробности. Для вызова модели полоса над подробностями показывает провайдера, модель, входные и выходные токены,
  оценочную стоимость и причину остановки.
- Подробности зависят от того, чем был вызов:

  | Вызов | Вкладки |
  | --- | --- |
  | Anthropic, OpenAI (Chat Completions и Responses), Gemini или Ollama | **Messages** (системный промпт, сообщения, инструменты), **Conversation**, **SSE Timeline** для потокового ответа, **Scripted Turns**, пока активны ожидания разговоров, **Raw JSON** |
  | MCP (JSON с полем `jsonrpc`) | **MCP** (метод, id, параметры, результат или ошибка), **Raw JSON** |
  | всё остальное | **Raw JSON** |

- **Conversation** показывает обмен как чат: системный промпт баннером, ваши сообщения слева, сообщения модели справа,
  каждый вызов инструмента и его результат в отдельном подписанном пузыре.
- **SSE Timeline** перечисляет каждое событие потокового ответа со временем от первого, что показывает, где поток
  застрял, и сообщение, которое они в сумме образуют.
- **Sessions** группирует вызовы разговоров, изолированных по сессиям, в дорожки, по одной на сессию
  (`stock-agent / agent-A`), с чипом на каждый ход. Вызовы без сессии собираются под **Unscoped requests**. Для дорожек
  нужны ожидания разговоров с ключом изоляции ([`create_llm_conversation`](mcp-tools.md)).
- **Library**, затем **Export** скачивает записанные запросы или ожидания в виде JSON сервера, HAR, OpenAPI 3,
  коллекции Postman 2.1 или коллекции Bruno.

[Оптимизация агента](ai-optimisation.md) читает те же записи в поисках проблем стоимости и дизайна и экспортирует их
как наборы данных для оценки и дообучения.

## Экспорт трафика

Конечная точка получения отдаёт записанные обмены в тех же форматах, для инструментов и скриптов:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o traffic.har
```

| `format` | Что вы получите |
| --- | --- |
| `JSON` (по умолчанию) | обмены в том виде, в каком их хранит сервер, для повторной загрузки или обработки через `jq` |
| `HAR` | HTTP Archive, для инструментов разработчика в браузерах и просмотрщиков HAR |
| `OPENAPI` | документ OpenAPI 3, выведенный из трафика |
| `POSTMAN` | коллекция Postman 2.1, каждый запрос — элемент с ответом в качестве примера |
| `BRUNO` | zip-архив коллекции Bruno: файлы `.bru` и `bruno.json` |

Регистр `format` не важен, а `type=ACTIVE_EXPECTATIONS` экспортирует ожидания в тех же форматах. Потоковые ответы
во всех форматах выглядят как читаемый текст. Матчер запроса в теле сужает экспорт, здесь до вызовов одного хоста:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{"headers": {"Host": ["api.anthropic.com"]}}'
```

## Запуск без человека

В CI или на удалённой машине тот же захват выполняется скриптом: запустить сервер, дождаться его, один раз прогнать
агента через прокси, собрать трафик и остановить сервер, даже если какой-то шаг не удался. Этот запускает OpenCode без
интерфейса; на его месте может быть любой агент с неинтерактивным режимом.

```sh nocheck
#!/usr/bin/env bash
# capture.sh: запустить агента через mock-server и сохранить то, что он отправил.
# Usage: ./capture.sh "Which files in this repository define HTTP handlers?"
set -euo pipefail

PROMPT="${1:-Summarise the files in this directory.}"
OUT="${OUT:-./capture}"
PORT="${PORT:-1080}"
SERVER="${SERVER:-mock-server}"
mkdir -p "$OUT"

PID=""
stop() {
  if [ -n "$PID" ]; then
    curl -sf -X PUT "http://localhost:$PORT/mockserver/stop" >/dev/null 2>&1 || kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
}
trap stop EXIT

# Собственный CA этой машины; записи по мере появления также идут в файл NDJSON.
"$SERVER" run -p "$PORT" --proxy-setup -l WARN \
  -Dmockserver.persistRecordedRequestsToDisk=true \
  -Dmockserver.persistedRecordedRequestsPath="$OUT/recordedRequests.ndjson" \
  -Dmockserver.maxEventLogSizeInBytes=268435456 \
  -Dmockserver.maxSocketTimeoutInMillis=300000 \
  -Dmockserver.forwardProxyHttp2Upgrade=true \
  -Dmockserver.redactSecretsInLog=true \
  > "$OUT/server.log" 2>&1 &
PID=$!

until curl -sf -X PUT "http://localhost:$PORT/mockserver/status" >/dev/null; do sleep 1; done

curl -sf "http://localhost:$PORT/mockserver/proxyConfiguration" | jq -r .caCertificatePem > "$OUT/mock-server-ca.pem"

# Неудавшийся запуск тоже оставляет трафик, который можно собрать.
HTTPS_PROXY="http://localhost:$PORT" HTTP_PROXY="http://localhost:$PORT" NODE_USE_ENV_PROXY=1 \
NODE_EXTRA_CA_CERTS="$OUT/mock-server-ca.pem" SSL_CERT_FILE="$OUT/mock-server-ca.pem" \
  opencode run "$PROMPT" || echo "the agent failed; collecting what it sent"

curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON" -o "$OUT/capture.json"
curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o "$OUT/capture.har"
ls -l "$OUT"
```

Ему нужны агент, ключ его провайдера и сеть, которых в проверке примеров нет. Что он оставляет в `capture/`:

| Файл | Когда записывается | Для чего |
| --- | --- | --- |
| `recordedRequests.ndjson` | по завершении каждого обмена, один объект JSON на строку | запись, которая переживёт сбой, переполненный журнал или неудавшийся экспорт; обрабатывайте через `jq` |
| `capture.json` | в конце | повторная загрузка, `jq`, фикстуры |
| `capture.har` | в конце | инструменты разработчика в браузерах и просмотрщики HAR |
| `server.log` | всё время, предупреждения и ошибки | почему сервер или пересылка дали сбой |
| `mock-server-ca.pem` | в начале | CA, которому доверял запуск |

Настройки в скрипте сохраняют длинные запуски целыми: журнал в 256 МБ, пятиминутный тайм-аут сокета для медленных
ответов, HTTP/2 к провайдерам, которые его предлагают, и замаскированные в журнале учётные данные.

### Загрузка архива обратно

Архив NDJSON хранит каждый записанный обмен, подставной или пересланный, даже когда журнал в памяти уже вытеснил
старые (`maxLogEntries`, `maxEventLogSizeInBytes`) или сервер перезапускался
([сохранение записанных запросов](configuration.md)). Импортируйте его, и обмены можно снова получить так, словно их
только что записали:

```sh nocheck
# the archive this server writes to (persistedRecordedRequestsPath)
curl -X PUT "http://localhost:1080/mockserver/import?format=recording&source=disk"

# or an archive file of your own
curl -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @capture/recordedRequests.ndjson
```

Им нужен сервер, который пишет архив, а проверка примеров такой не запускает. Каждый импорт отвечает `201` и числом
загруженных обменов. Загруженные обмены в архив повторно не записываются, поэтому двукратный импорт файла его не
увеличивает. Секреты при импорте маскируются; `&redactSensitiveData=false` сохраняет значения.

### На удалённой машине

Запустите скрипт на удалённом хосте, по SSH или как шаг CI, а затем скопируйте `capture/` обратно. Чтобы смотреть во
время работы, обращайтесь к серверу через SSH-туннель, `ssh -L 1080:localhost:1080 user@build-host`, и пользуйтесь
дашбордом или вызовами получения со своей машины.

> [!CAUTION]
> Никогда не открывайте порт сервера в сеть, которую вы не контролируете: тот, кто до него дотянется, сможет читать
> записанный трафик, менять моки и проксировать через него. Держите его на `localhost` или в частном интерфейсе и
> всегда используйте `--proxy-setup` на общем хосте. Связанные настройки перечислены в разделе
> [Конфигурация проксирования](configuration.md).

## Потоковые ответы

API моделей отдают ответы потоком как server-sent events. Сервер передаёт каждое событие агенту в момент поступления и
хранит в записи до 256 КБ потока. Более длинный поток записывается обрезанным и помечается заголовком
`x-mockserver-stream-truncated: true`; агент при этом получает его целиком.

Запись также хранит, когда пришёл каждый фрагмент и сколько байт он нёс, в служебных заголовках
`x-mockserver-chunk-delays-ms` и `x-mockserver-chunk-sizes-bytes`; клиент их не получает, а в фикстуры они не попадают.
Фикстура воспроизводит каждое событие тогда, когда пришёл фрагмент, завершивший его: события, пришедшие вместе,
воспроизводятся вместе, а событие, пришедшее частями, ждёт последней части. Трейлеры, которыми заканчивается
chunked-поток или поток HTTP/2, передаются агенту и записываются как трейлеры ответа; они отправляются после служебных
заголовков. Поток без `charset` читается как UTF-8, а поток в кодировке содержимого, которую сервер не умеет
декодировать, записывается и воспроизводится как есть, байт в байт.

Ответ передаётся потоком, если его `Content-Type` — `text/event-stream`, `application/vnd.amazon.eventstream`
(Bedrock) или `application/x-ndjson` (Ollama). Если провайдер не присылает ничего из этого, решает запрос: заголовок
`Accept: text/event-stream`, `"stream": true` в его теле или вызов Gemini `:streamGenerateContent`. Это верно для
любого проксируемого ответа с любого хоста и независимо от того, говорит ли агент с сервером по HTTP/1.1 или HTTP/2, через
`HTTPS_PROXY` или SOCKS. Остальные ответы, чанкованные или нет, собираются целиком как обычно.

| Свойство | По умолчанию | Значение |
| --- | --- | --- |
| [`streamingResponsesEnabled`](configuration.md) | `true` | передавать потоки событие за событием |
| [`maxStreamingCaptureBytes`](configuration.md) | `262144` | какая часть потока записывается |
| [`streamIdleTimeoutSeconds`](configuration.md) | `60` | как долго поток может молчать между событиями |
| [`forwardProxyHttp2Upgrade`](configuration.md) | `false` | говорить по HTTP/2 с провайдерами, которые его предлагают |

## Записать один раз, воспроизводить в тестах

Записанный разговор становится тестовой фикстурой: ответы провайдера, воспроизводимые сервером, без ключа, без сети,
без затрат и с одним и тем же ответом каждый раз.

1. **Запись.** Запустите агента через сервер, как выше, против настоящего провайдера.
2. **Сохранение.** Попросите ассистента сохранить её или сами вызовите
   [`record_llm_fixtures`](mcp-tools.md). Фикстура — массив ожиданий в JSON. Потоковые ответы
   становятся потоковыми ответами, которые воспроизводятся событие за событием с интервалом 50 мс; поток, записанный
   обрезанным, становится обычным ответом с заголовком-предупреждением.

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "requestPath": "/v1/messages" }
   ```

   `host` сужает запись до одного провайдера, `redactBodyFields` маскирует дополнительные поля тела. Файл должен
   находиться внутри рабочего или временного каталога сервера.
3. **Проверка и коммит.** Просмотрите файл, прежде чем коммитить его (см. ниже).
4. **Воспроизведение.** Запустите сервер для тестов с загруженной фикстурой:

   ```sh
   target/release/mock-server run -p 1080 --init ./fixtures/stock-agent.json
   ```

   (`initializationJsonPath` — это свойство, `--init` — его флаг), или загрузите её в работающий сервер через
   [`load_expectations_from_file`](mcp-tools.md):

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "strict": true, "normalizeRequestBodyFields": ["metadata"] }
   ```

   При `strict` запрос, которому не соответствует ни один записанный обмен, получает `599` и сообщение с названием
   пути, а не проваливается к настоящему провайдеру или в `404`, так что тест, спрашивающий что-то новое, падает
   громко. `normalizeRequestBodyFields` убирает из записанных тел поля, меняющиеся при каждом запуске (временную метку,
   идентификатор запроса); остальная часть каждого тела тогда совпадает с чем угодно, что несёт запрос.

**Что маскируется.** Значения `Authorization`, `x-api-key`, `api-key`, `Cookie`, `Set-Cookie` и `Proxy-Authorization`
становятся `***REDACTED***` в запросах и ответах. Тела сохраняются как были, кроме полей, названных в
`redactBodyFields` или [`fixtureBodyRedactFields`](configuration.md).

> [!WARNING]
> Фикстура хранит всё, что было в телах. Если ваше приложение отправляет учётные данные в теле (данные входа, ответ с
> токеном OAuth), они окажутся в фикстуре, если вы не назвали это поле. Прочитайте файл, прежде чем коммитить его.

Каждый записанный запрос сопоставляется в том виде, в каком был записан, включая заголовки, с секретными значениями
`***REDACTED***`. Если тесты отправляют другие заголовки, чем запись (настоящий ключ, другой `Host`), удалите эти
заголовки из `httpRequest` фикстуры или оставьте только `method`, `path` и `body`.

Когда провайдер меняет форму ответов, фикстура устаревает. [`detect_llm_drift`](mcp-tools.md)
воспроизводит фикстуру против живого провайдера и сообщает о полях, которые появились, исчезли или сменили тип; он
обращается к провайдеру, поэтому запускайте его по расписанию, а не при каждом коммите.

## Генерация заглушки для запроса

Когда запрос не совпал ни с чем, `PUT /mockserver/generateExpectation` предлагает для него ожидание. Если LLM не
настроена, предложение строится по форме запроса: статус, подходящий методу, и небольшое тело JSON:

<!-- example-env: OPENAI_API_KEY= ANTHROPIC_API_KEY= GEMINI_API_KEY= OLLAMA_HOST= -->

```bash
curl -s -X PUT http://localhost:1080/mockserver/generateExpectation -d '{
  "request": { "method": "POST", "path": "/inventory/42/reservations" },
  "preview": true
}' | jq '{confidence, explanation, response: .suggestions[0].httpResponse}'
```

```json
{
  "confidence": 0.5,
  "explanation": "Generated from request pattern (no LLM backend configured)",
  "response": {
    "statusCode": 201,
    "body": {
      "type": "STRING",
      "string": "{\"status\":\"ok\"}",
      "rawBytes": "eyJzdGF0dXMiOiJvayJ9",
      "contentType": "application/json; charset=utf-8"
    }
  }
}
```

| Поле | Значение | По умолчанию |
| --- | --- | --- |
| `request` | запрос, для которого предлагается ожидание | обязательно |
| `preview` | только предложить; `false` добавляет предложение как ожидание | `true` |
| `limit` | сколько предложений, не более `5` | `1` |

Если LLM настроена через `llmProvider` и `llmApiKey` или ключом провайдера в окружении (`OPENAI_API_KEY`,
`ANTHROPIC_API_KEY`, `GEMINI_API_KEY` или `OLLAMA_HOST`), сервер спрашивает эту модель, передавая ей существующие
ожидания как образцы стиля API. Этот вызов уходит провайдеру и стоит денег. Отправляемый промпт сначала всегда
маскируется, что бы ни говорил `redactSecretsInLog`: секретные заголовки, параметры запроса и настроенные поля тела,
токены, похожие на JWT, учётные данные в URL и пары `key=value`. Сам запрос, журнал и само предложение остаются как
есть.

## Сравнение двух запросов

`PUT /mockserver/diff` сравнивает два запроса поле за полем: то, что тест отправил вчера и сегодня, или то, чего хотело
ожидание, и то, что пришло.

```bash
curl -s -X PUT http://localhost:1080/mockserver/diff -d '{
  "expected": { "method": "GET", "path": "/inventory/42", "headers": { "Accept": ["application/json"] } },
  "actual": { "method": "GET", "path": "/inventory/42/", "headers": { "Accept": ["text/html"] } }
}'
```

```json
{
  "diffCount" : 2,
  "identical" : false,
  "diffs" : [ {
    "actualValue" : "/inventory/42/",
    "diffType" : "CHANGED",
    "expectedValue" : "/inventory/42",
    "field" : "path"
  }, {
    "actualValue" : "text/html",
    "diffType" : "CHANGED",
    "expectedValue" : "application/json",
    "field" : "header.accept"
  } ]
}
```

Каждое различие — `ADDED` (только в `actual`), `REMOVED` (только в `expected`) или `CHANGED`; совпадающие поля
опускаются. Сравниваются метод, путь, параметры запроса, заголовки, куки и тело.
