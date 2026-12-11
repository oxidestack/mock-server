# Настройка MCP

<!-- languages:begin -->
[English](../../../guide/mcp-setup.md) · **Русский** · [中文](../../zh/guide/mcp-setup.md) · [Español](../../es/guide/mcp-setup.md)
<!-- languages:end -->
<!-- translation of docs/guide/mcp-setup.md: d9fd8993b6db -->

Каждый работающий mock-server обслуживает endpoint Model Context Protocol (MCP) по адресу `/mockserver/mcp`, на том же порту,
что и моки. Подключите к нему своего ИИ-ассистента для программирования один раз, и по вашей просьбе ассистент сможет создавать
ожидания, проверять запросы и объяснять сбои с помощью инструментов самого сервера. Эта страница подключает ассистента и
проверяет, что всё работает.

```mermaid
sequenceDiagram
    accTitle: Ассистент открывает сессию MCP и вызывает инструмент
    participant A as ИИ-ассистент
    participant M as mock-server
    A->>M: POST /mockserver/mcp initialize
    M-->>A: 200, заголовок Mcp-Session-Id
    A->>M: notifications/initialized
    M-->>A: 202 Accepted
    A->>M: tools/call create_expectation
    M-->>A: 200, идентификатор ожидания
```

## Запуск сервера

Подойдёт любой способ запуска сервера ([Запуск сервера](../../../guide/running.md)); endpoint включён по умолчанию:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Ассистенту нужно дать адрес сервера, за которым следует `/mockserver/mcp`:

```text
http://localhost:1080/mockserver/mcp
```

Если сервер запущен в другом месте, на другом порту или за TLS, измените адрес соответственно. Endpoint работает по транспорту MCP
**Streamable HTTP**; ассистенты называют его `http` или `streamable-http`.

## Подключение ассистента

Выберите своего ассистента; имя сервера в каждом файле, здесь `mock-server`, — всего лишь метка, которую показывает ассистент.

### Claude Code

```sh
claude mcp add --transport http mock-server http://localhost:1080/mockserver/mcp
```

Claude Code находит инструменты сервера, начиная со следующего разговора. `claude mcp list` показывает, подключился ли он.

### Cursor

В проекте создайте `.cursor/mcp.json`, затем перезапустите Cursor:

```json
{
  "mcpServers": {
    "mock-server": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

### Windsurf

Тот же файл, что и у Cursor, по пути `.windsurf/mcp.json`; перезапустите Windsurf, чтобы он загрузился.

### Cline

В VS Code откройте панель Cline, выберите **MCP Servers**, затем **Configure MCP Servers** и добавьте сервер в открывшийся
файл. Cline загружает его, как только файл сохранён:

```json
{
  "mcpServers": {
    "mock-server": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

### Continue

В `.continue/config.yaml`, затем перезапустите Continue:

```yaml
mcpServers:
  - name: mock-server
    type: streamable-http
    url: http://localhost:1080/mockserver/mcp
```

### OpenCode

В `opencode.json`; OpenCode подключается в следующей сессии:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "mock-server": {
      "type": "remote",
      "url": "http://localhost:1080/mockserver/mcp",
      "enabled": true
    }
  }
}
```

### Собственный агент

Подключается любая клиентская библиотека MCP, и подключение выглядит так же. С
[`langchain-mcp-adapters`](https://github.com/langchain-ai/langchain-mcp-adapters) от LangChain инструменты сервера становятся
инструментами агента LangGraph:

```python
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

client = MultiServerMCPClient({
    "mock-server": {
        "transport": "streamable_http",
        "url": "http://localhost:1080/mockserver/mcp",
    }
})

tools = await client.get_tools()
agent = create_react_agent(model, tools)
```

Тогда агент может имитировать API, переключать сервер на запись настоящего трафика, превращать записанное в моки и проверять,
что отправил ваш код, — без вашего клиентского кода посередине.

## Проверка работы

Попросите ассистента:

> Создай на mock-server мок, который на GET /inventory/42 отвечает 200 и JSON {"sku": "42", "inStock": 3}.

Он вызывает инструмент [`create_expectation`](../../../guide/mcp-tools.md), и сервер теперь отвечает на этот запрос. Блок ниже выполняет тот же
вызов вручную, чтобы следующий за ним запрос нашёл ожидание, даже если ассистент не подключён:

<!-- example-setup
curl -s -D headers.txt -o /dev/null -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
-->

```bash
SESSION=$(grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //')
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_expectation","arguments":{
        "method":"GET","path":"/inventory/42",
        "responseBody":{"sku":"42","inStock":3},
        "responseHeaders":{"Content-Type":"application/json"}}}}'
```

Теперь запрос получает уровень остатка:

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 24

{"sku":"42","inStock":3}
```

Если ассистент говорит, что такого инструмента у него нет, значит, он не подключился: проверьте адрес, запущен ли сервер и
журнал MCP ассистента. Подсказки для следующих попыток есть в разделе [Отладка с помощью ИИ](ai-debugging.md).

## Работа с endpoint вручную

Ассистенты делают это за вас; вам это нужно, чтобы автоматизировать endpoint скриптами или увидеть то, что видит ассистент. Сессия
состоит из трёх шагов:

1. `initialize` открывает сессию. Ответ содержит заголовок `Mcp-Session-Id`; каждое следующее сообщение отправляет его обратно.
2. Уведомление `notifications/initialized` завершает установку сессии (`202 Accepted`). До этого момента отклоняются все методы,
   кроме `ping`.
3. Затем `tools/list`, `tools/call`, `resources/*`, `prompts/*` и `sampling/createMessage`.

Откройте сессию и сохраните её идентификатор в файл:

```bash
curl -s -D headers.txt -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}' \
  | jq '.result | {protocolVersion, serverInfo}'
grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //' > session.txt
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
```

```text
{
  "protocolVersion": "2025-06-18",
  "serverInfo": {
    "name": "MockServer",
    "version": "9.2.0"
  }
}
```

Получите список инструментов:

```bash
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq '.result.tools | length'
```

```text
46
```

И завершите сессию, когда закончите:

```bash
curl -i -X DELETE http://localhost:1080/mockserver/mcp -H "Mcp-Session-Id: $(cat session.txt)"
```

В разделе [Инструменты MCP](../../../guide/mcp-tools.md) показано, как возвращается результат инструмента.

## Как ведёт себя endpoint

| Что | Как |
| --- | --- |
| Адрес | `/mockserver/mcp` на каждом порту, который слушает сервер, по HTTP/1.1, HTTP/2 и HTTP/3, открытым текстом или через TLS |
| Транспорт | Streamable HTTP: JSON-RPC 2.0 в `POST`, ответ одним JSON-телом (без потока событий); `GET` отвечает `405`; `DELETE` с идентификатором сессии завершает сессию |
| Версии протокола | `2025-06-18` (новейшая), `2025-03-26` и `2024-11-05`; сервер отвечает версией, которую запросил клиент, а при запросе другой — `2025-06-18` |
| Результаты инструментов | результат в виде JSON-текста в `content`; начиная с `2025-06-18` ещё и как `structuredContent` |
| Сессии | до 100 одновременно (открытие ещё одной вытесняет наименее недавно использованную); сессия, простоявшая час, истекает. Отсутствующий идентификатор сессии получает ответ `400`, неизвестный или истёкший — `404`: начните заново с `initialize` |
| Пакеты | JSON-массив сообщений получает массив ответов; `initialize` должен отправляться отдельно |
| Как сервер себя называет | `MockServer`, версия `9.2.0`, в `serverInfo` |
| Журналирование | обмен по MCP не записывается как запросы: он никогда не попадает ни в записанные запросы, ни в проверки |

## Как отключить или защитить

- **Отключение:** задайте для [`mcpEnabled`](configuration.md) значение `false` (`MOCKSERVER_MCP_ENABLED=false`), и
  `/mockserver/mcp` тогда обслуживается, как любой другой путь, ожиданиями. HTTP/3 отвечает на MCP независимо от этого.
- **Аутентификация:** когда включена [аутентификация control plane](control-plane-auth.md), endpoint требует те же учётные данные,
  что и REST API (JWT, клиентский сертификат или OIDC); без них он отвечает `401`.
- **Авторизация:** при включённой авторизации control plane каждому инструменту нужна роль: инструментам, которые только читают
  (retrieve, verify, explain, lint, export), нужна роль чтения, остальным — роль изменения. Инструмент, который роли вызывающего
  не разрешают, отклоняется ошибкой JSON-RPC `Forbidden for control plane`.
- **Браузеры:** запрос с `Origin`, который политика CORS control plane не разрешает, отклоняется с `403`.

Некоторые инструменты выходят за пределы сервера: тесты контрактов и отказоустойчивости отправляют запросы на заданный им
адрес, а инструменты фикстур читают и записывают файлы. Если сервер запущен на общей машине, держите endpoint только на
localhost или защитите его ([Проверка контрактов с помощью ИИ](ai-verification.md)).

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| увидеть все инструменты, подсказки и ресурсы с их параметрами | [Инструменты MCP](../../../guide/mcp-tools.md) |
| выяснить, почему запрос не прошёл или не сопоставился | [Отладка с помощью ИИ](ai-debugging.md) |
| проверить трафик или сервис по контракту OpenAPI | [Проверка контрактов с помощью ИИ](ai-verification.md) |
| записать LLM-трафик агента через сервер | [Наблюдение за трафиком агента](ai-traffic-inspection.md) |
| использовать сервер из ассистента без MCP | [OpenAPI для ИИ](ai-openapi.md) |
