# Диагностика сопоставления

<!-- languages:begin -->
[English](../../../guide/troubleshooting-matching.md) · **Русский** · [中文](../../zh/guide/troubleshooting-matching.md) · [Español](../../es/guide/troubleshooting-matching.md)
<!-- languages:end -->
<!-- translation of docs/guide/troubleshooting-matching.md: 8bf922dcbe87 -->

Запрос, которому не подошло ни одно ожидание, получает `404 Not Found`, а запрос, которому подошло не то ожидание,
получает не тот ответ. В обоих случаях сервер может объяснить, почему: какое ожидание оказалось ближе всех, какие поля
различаются и что менять. Эта страница показывает, где спрашивать, от самого быстрого взгляда до полной записи.

```mermaid
flowchart TD
    accTitle: Куда смотреть, когда на запрос ответили неверно
    accDescr: При 404 прочитайте заголовок с подсказкой, затем спросите explainUnmatched; при неверном ответе объясните запрос по его идентификатору корреляции; перед тем и другим проверьте ожидания линтером.
    Q{Что пошло не так?} -->|404 Not Found| H[Прочитать x-mockserver-closest-match-hint в ответе 404]
    H --> U[PUT /mockserver/explainUnmatched, с предлагаемыми исправлениями]
    Q -->|ответило другое ожидание| E[PUT /mockserver/explain?correlationId=...]
    Q -->|нет уверенности, что ожидание вообще может подойти| L[PUT /mockserver/lint]
```

Примеры на этой странице построены на сервисе заказов. Тест ожидает, что тестируемый код создаст заказ для арендатора
`green`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "create-order",
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "headers": { "X-Tenant": ["green"] },
    "body": { "type": "JSON", "json": { "item": "42", "qty": 1 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-17\"}" }
}'
```

но тестируемый код отправляет вот это и получает `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders/ \
  -H 'X-Tenant: blue' -H 'Content-Type: application/json' \
  -d '{"item": "42", "qty": 1}'
```

## Начните с самого 404

В `404` уже названо ближайшее ожидание и его первое отличие, в заголовке `x-mockserver-closest-match-hint`:

```text
HTTP/1.1 404 Not Found
x-mockserver-closest-match-hint: expectation create-order: path did not match (  string or regex match failed expected:     /orders    found:     /orders/ )
connection: keep-alive
content-length: 0
```

При включённом `attachMismatchDiagnosticToResponse` `404` получает ещё и JSON-тело со всеми различающимися полями и
заголовок `x-mockserver-closest-match: fields differ: path`; по умолчанию параметр выключен, чтобы `404` оставался
пустым. Саму подсказку можно отключить параметром `closestMatchHintEnabled=false` ([Конфигурация](configuration.md)).

Прежде чем копать глубже, две быстрые проверки исключают самые частые причины:

- **Ожидание ещё существует?** Ожидание с ограниченным числом `times` исчезает, когда оно исчерпано, ожидание с
  `timeToLive`, когда оно истекло, а сброс удаляет все. Список действующих:
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"`.
- **Запрос дошёл до сервера?** Если его нет среди записанных запросов, он ушёл куда-то ещё: неверный порт или хост в
  тестируемом коде либо прокси по дороге. Список запросов:
  `curl -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"`.

## Выясните, почему недавние запросы ничему не подошли

`explainUnmatched` берёт запросы, получившие `404` последними, и для каждого перечисляет ближайшие ожидания со всеми
различающимися полями, подсказкой по исправлению каждого поля и, если попросить, предлагаемым исправлением:

<!-- tabs -->

**Java**

```java
// в клиенте Java для этого нет вызова: используйте debugMismatch ниже или REST API
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const explanation = await mockServer.explainUnmatched({ limit: 5, suggestFixes: true });
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

explanation = mock_server.explain_unmatched(limit=5, suggest_fixes=True)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/explainUnmatched -d '{ "limit": 5, "suggestFixes": true }'
```

<!-- /tabs -->

Для нашего заказа ответ (здесь сокращён; в `differences` полный текст каждого сравнения) говорит, что различаются путь и
заголовок арендатора, и как изменить ожидание, чтобы оно подошло:

```text
"closestExpectations" : [ {
  "expectationId" : "create-order",
  "matchedFieldCount" : 17,
  "totalFieldCount" : 19,
  "differingFieldCount" : 2,
  "differences" : { "path" : [ … ], "headers" : [ … ] },
  "remediation" : { "path" : "check the request path", … },
  "suggestedFix" : {
    "patch" : [
      { "op" : "test", "path" : "/httpRequest/path", "value" : "/orders" },
      { "op" : "replace", "path" : "/httpRequest/path", "value" : "/orders/" },
      { "op" : "test", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "green" ] },
      { "op" : "replace", "path" : "/httpRequest/headers/X-Tenant", "value" : [ "blue" ] }
    ],
    "patchedFields" : [ "path", "headers" ],
    "unpatchedFields" : [ ],
    "matchesAfterPatch" : true
  }
} ]
```

`limit` задаёт, сколько недавних не подошедших запросов объяснять, по умолчанию 10. Для каждого запроса перечисляются
его ближайшие ожидания, и пять ближайших получают `suggestedFix`, когда `suggestFixes` равно `true`.

### Применение предложенного исправления

Здесь исправление говорит нечто более полезное, чем его патч: тестируемый код отправляет завершающую косую черту и не
того арендатора, так что ошибка, вероятно, в коде, а не в ожидании. Когда неверно именно ожидание:

- **В [дашборде](dashboard.md)** откройте **Explain Unmatched Requests**, выберите **Preview Fix** рядом с ожиданием,
  проверьте сопоставитель до и после и выберите **Apply Fix**. Дашборд сначала заново читает ожидание и отклоняет
  исправление, если то, что оно меняет, с тех пор правили.
- **Самостоятельно**: `patch` это [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902) ожидания в том виде, в каком его
  возвращает `retrieve?type=ACTIVE_EXPECTATIONS`. Примените его к нему и отправьте результат в
  `PUT /mockserver/expectation`, который обновит ожидание с тем же `id`. Каждое изменение защищено проверкой `test`
  заменяемого значения (для добавления проверяется объект, в который добавляют), так что патч не применится, если эту
  часть тем временем отредактировали; остальные правки сохраняются.

Что меняет исправление:

- только различающиеся поля. В заголовках, параметрах запроса и cookie меняются лишь записи, которым запрос
  противоречит, или удаляются, если запрос их не отправляет. В теле JSON, сопоставляемом по перечисленным полям (так по
  умолчанию), меняются только противоречащие поля, а отсутствующие в запросе поля удаляются, при этом заполнители вроде
  `${json-unit.any-string}` сохраняются; тело JSON в режиме `STRICT` или тело другого вида заменяется телом запроса.
- не то, что нельзя скопировать: сопоставитель клиентского сертификата или JWT, тело, которое журнал сохранил лишь
  частично (`maxLoggedBodyBytes`), значение, которое журнал скрывает (`redactSecretsInLog`). Они перечисляются в
  `unpatchedFields` с причиной, и тогда `matchesAfterPatch` равно `false`.

Исправление заставляет ожидание подходить к *этому* запросу, поэтому оно может превратить регулярное выражение или
заполнитель в буквальное значение, и ожидание будет подходить к меньшему, чем вы задумали. Прочитайте предпросмотр,
прежде чем применять его.

## Проверка запроса без его отправки

`debugMismatch` сравнивает описанный вами запрос со всеми действующими ожиданиями, не пропуская его через сервер и не
записывая, и перечисляет все различия для каждого:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String report = mockServer.debugMismatch(
    request()
        .withMethod("POST")
        .withPath("/orders")
        .withHeader("X-Tenant", "blue")
);
```

**JavaScript**

```javascript
const report = await mockServer.debugMismatch({
  method: 'POST',
  path: '/orders',
  headers: { 'X-Tenant': ['blue'] },
});
```

**Python**

```python
from mockserver import HttpRequest

report = mock_server.debug_mismatch(
    HttpRequest(method="POST", path="/orders", headers={"X-Tenant": ["blue"]})
)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/debugMismatch -d '{
  "method": "POST",
  "path": "/orders",
  "headers": { "X-Tenant": ["blue"] }
}'
```

<!-- /tabs -->

С исправленным путём остаётся только арендатор (`differences` сокращено):

```text
{
  "correlationId" : "…",
  "timestamp" : "…",
  "totalExpectations" : 1,
  "evaluatedExpectations" : 1,
  "closestMatch" : {
    "expectationId" : "create-order",
    "matchedFields" : 17,
    "totalFields" : 19
  },
  "results" : [ {
    "expectationId" : "create-order",
    "expectationPath" : "/orders",
    "expectationMethod" : "POST",
    "matches" : false,
    "matchedFieldCount" : 17,
    "totalFieldCount" : 19,
    "differences" : { "body" : [ … ], "headers" : [ … ] }
  } ]
}
```

Тело тоже различается, поскольку у описанного здесь запроса его нет.

## Выясните, почему ответило другое ожидание

Иногда запрос получает ответ, но не от того ожидания. Добавьте два ожидания для получения заказа: арендатор `gold`
получает скидку, с более высоким приоритетом, а любой другой арендатор получает обычный заказ:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "gold-tenant",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/o-17", "headers": { "X-Tenant": ["gold"] } },
    "httpResponse": { "body": "{\"orderId\": \"o-17\", \"discount\": 10}" }
  },
  {
    "id": "any-tenant",
    "httpRequest": { "method": "GET", "path": "/orders/o-17" },
    "httpResponse": { "body": "{\"orderId\": \"o-17\"}" }
  }
]'
```

Запрос от арендатора `silver` не получает скидки. У каждого запроса есть **идентификатор корреляции** (correlation id),
общий для его записей в журнале; возьмите идентификатор этого запроса из его записей и попросите сервер объяснить его:

```bash
curl -s -H 'X-Tenant: silver' http://localhost:1080/orders/o-17
ID=$(curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES" \
  -d '{ "path": "/orders/o-17" }' | jq -r 'map(select(.correlationId)) | .[0].correlationId')
curl -s -X PUT "http://localhost:1080/mockserver/explain?correlationId=$ID"
```

В клиентах это `explain(correlationId)` (Java, JavaScript, Python). Ответ в сокращении:

```text
"atArrival" : { "outcome" : "MATCHED", "expectationId" : "any-tenant", "expectationStillStored" : true },
"sameOutcomeAsAtArrival" : true,
"matchedExpectation" : { "expectationId" : "any-tenant", "position" : 2, "priority" : 0, … },
"skippedExpectations" : [ {
  "expectationId" : "gold-tenant",
  "position" : 1,
  "priority" : 10,
  "reason" : "FIELDS_DIFFER",
  "explanation" : "the request differs on: headers",
  "differences" : { "headers" : [ … ] },
  "remediation" : { "headers" : "check request headers" }
} ],
"shadowedExpectations" : [ ]
```

Сервер заново проверяет записанный запрос по ожиданиям в том порядке, в каком он их обслуживает, сначала с наивысшим
приоритетом, затем самые старые, и сообщает:

- `matchedExpectation`: то, которое ответило бы сейчас, или ничего, а `closestExpectationId` называет ближайшее;
- `skippedExpectations`: каждое проверенное до него вместе с `reason`, по которой его пропустили, понятным
  `explanation` и, для различающихся полей, `differences` и `remediation`, как в `explainUnmatched`;
- `shadowedExpectations`: те, что стоят ниже, тоже подходят, но до них никогда не доходит очередь;
- `atArrival`: что произошло, когда запрос поступил: `MATCHED` (с идентификатором), `NO_MATCH`,
  `FORWARDED_WITHOUT_EXPECTATION`, `RESPONDED_WITHOUT_EXPECTATION` или `UNKNOWN`, и остаётся ли это исходом
  (`sameOutcomeAsAtArrival`). Пересылка, закончившаяся `502`, добавляет `forwardFailure`, её причину;
- `expectationsChangedSince`: менялось ли какое-либо ожидание после поступления запроса.

| `reason` | Почему ожидание пропущено |
| --- | --- |
| `FIELDS_DIFFER` | различается одно поле или несколько: метод, путь, заголовки, тело, … |
| `NOT_OPERATOR` | его сопоставитель отрицается (`not`), а запрос подходит под то, что внутри |
| `NAMESPACE` | оно относится к другому [пространству имён](running-tests-in-parallel.md) |
| `INACTIVE` | его `times` исчерпаны или его время жизни истекло |
| `SCENARIO_STATE` | его [сценарий](stateful-scenarios.md) находится в другом состоянии |
| `PERCENTAGE` | оно подходит, но отвечает лишь на долю запросов |
| `CONVERSATION` | запрос подходит, а его разговор с LLM нет |

Объяснение вычисляется в момент запроса, что ничего не стоит серверу, пока тот обслуживает запросы, и отражает
ожидания, состояния сценариев и оставшиеся `times` такими, какие они сейчас: ожидание, исчерпанное этим самым запросом,
показано как исчезнувшее (`atArrival.expectationStillStored` равно `false`). Тело, которое журнал сократил
(`maxLoggedBodyBytes`), проверяется в сокращённом виде, о чём говорит `request.bodyTruncated`. Значения скрываются так
же, как в журнале. Проверяется не более 500 ожиданий, а `truncated` сообщает, что предел достигнут. Идентификатор
корреляции, которого нет в журнале (не встречался, очищен или отброшен после достижения `maxLogEntries`), даёт `404`. В
[дашборде](dashboard.md) у группы сообщений журнала каждого запроса есть кнопка **Explain** с тем же ответом.

### Краткое изложение простыми словами

Если настроен [LLM-бэкенд среды выполнения](configuration.md) и на сервере `llmExplainNarrationEnabled=true`,
добавьте `narrate=true` к `explain` или `explainUnmatched`, и в ответе появится `narration`, например: «ожидание
gold-tenant требует `X-Tenant: gold`, а запрос отправил `silver`, поэтому его обслужило универсальное»:

```text
"narration" : {
  "available" : true,
  "aiGenerated" : true,
  "label" : "AI-generated by the configured LLM and can be wrong; the other fields of this response are the deterministic facts",
  "provider" : "OPENAI",
  "model" : "gpt-4o-mini",
  "text" : "…"
}
```

- Ничто не уходит в LLM, пока оператор сервера не задал `llmExplainNarrationEnabled` и вызывающий не попросил
  `narrate=true`; бэкенда, настроенного для других функций, недостаточно. Пока обслуживается запрос, ничего не
  отправляется.
- Изложение может быть неверным; все остальные поля это собственный ответ сервера.
- Учётные данные заменяются на `***REDACTED***` до любой отправки, что бы ни говорил `redactSecretsInLog`: заголовки
  авторизации, cookie, ключи API, токены, пароли, JWT и пароли в URL. Длинные значения сокращаются.
- Объяснение возвращается всегда. Без изложения, без бэкенда или когда LLM даёт сбой либо отвечает дольше, чем
  `llmRequestTimeoutMillis` плюс две секунды, в `narration` стоит `"available": false` и есть `reason`. Одновременно
  выполняется не более двух изложений; на третье сразу отвечают с этой причиной.

## Чтение журнала

Каждый запрос, которому не подошло ни одно ожидание, оставляет след в журнале сервера на уровне по умолчанию `INFO`:
запрос, по одной записи «didn't match» на каждое сравнённое ожидание с различающимися полями под `because:` и ближайшее
ожидание. Получите записи журнала о запросе заказа:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/orders/" }'
```

Запись «didn't match» заканчивается так:

```text
 because:

  method matched
  path didn't match:

    string or regex match failed expected:

      /orders

     found:

      /orders/

  HINT: trailing slash mismatch - expected path has no trailing '/' but received path ends with '/'
```

- Поля перечислены в порядке сравнения, до первого различающегося; при `matchersFailFast=false` перечисляются все поля.
  `debugMismatch` и `explainUnmatched` тоже перечисляют их все.
- **HINT** следует за различием, которое сервер узнаёт как типичную ошибку ([Частые причины](#частые-причины)).
- Запись о ближайшем ожидании называет ожидание и число совпавших полей: `matched 8/10 fields for request: …`.
- Один запрос пишет не более `maxLoggedMatchFailures` записей «didn't match», по умолчанию 50; каждое ожидание всё равно
  сравнивается, а запись о ближайшем ожидании сообщает, сколько записей опущено
  (`12 further did-not-match entries were not logged (maxLoggedMatchFailures)`). `-1` записывает все.
- Когда хранится более 1000 ожиданий, не подошедший запрос сравнивается с теми, у которых тот же метод и путь (и с теми,
  у которых метод или путь не простое значение), и не более чем с 1000 прочих, в том порядке, в каком их обслуживали бы.
  Запись о ближайшем ожидании тогда заканчивается словами `only N of M expectations were checked, so a closer one may
  exist`.
- `detailedMatchFailures=false` опускает ожидаемые и найденные значения.

В [дашборде](dashboard.md) записи «didn't match» розовые; откройте запись кнопкой **…**, чтобы увидеть каждое поле
зелёным (совпало) или красным (не совпало). Уровни журнала и то, куда он пишется, описаны в разделе
[Журналирование и отладка](debugging.md).

## Получение журналов по идентификатору корреляции

Все записи журнала об одном запросе имеют его идентификатор корреляции, поэтому по идентификатору можно получить
историю именно этого запроса среди тысяч. Дашборд показывает его в виде метки на каждой группе записей (щёлкните,
чтобы скопировать); в записях журнала, полученных как JSON, это поле `correlationId`. Получите записи одного запроса в
виде текста или структурированных записей:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS&correlationId=$(curl -s -X PUT \
  'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES' -d '{ "path": "/orders/" }' \
  | jq -r 'map(select(.correlationId)) | .[0].correlationId')"
```

`format=LOG_ENTRIES` выдаёт каждую запись как JSON-объект: её тип, идентификатор корреляции, `epochTime`, а запрос и
ответ целиком в `httpRequest` и `httpResponse`. Там, где `message` и `arguments` упоминают этот запрос или ответ, они
показывают краткую форму (`"POST /orders"`, `"201"`), поэтому большое тело записывается один раз; записанное
`expectation` проксированного запроса пишется без тел. Полный текст каждого сообщения даёт обычный журнал.

| Чтобы получить | Java | JavaScript | Python | REST API |
| --- | --- | --- | --- | --- |
| журнал как текст | `retrieveLogMessages(request)` | `retrieveLogMessages(matcher)` | `retrieve_log_messages(request)` | `retrieve?type=LOGS` |
| структурированные записи | `retrieveLogEntries(request)` | REST API | REST API | `retrieve?type=LOGS&format=LOG_ENTRIES` |
| записи одного запроса | `retrieveLogsByCorrelationId(id)`, `retrieveLogEntriesByCorrelationId(id)` | REST API | REST API | `&correlationId=<id>` |
| записи за промежуток времени | `retrieveLogEntries(request, fromEpochMillis, toEpochMillis)` | REST API, с фильтром по `epochTime` | REST API, с фильтром по `epochTime` | `format=LOG_ENTRIES`, с фильтром по `epochTime` |

`retrieveLogsByCorrelationId` в клиенте Java выбрасывает исключение, когда control plane отвечает `400` или выше:
`IllegalArgumentException` для `400`, `AuthenticationException` для `401`, `ClientException` для любого другого.

## Линтинг ожиданий

Некоторые ожидания не подойдут никогда, как бы ни отправляли запрос: более раннее ожидание перехватывает все запросы,
которые подошли бы этому, в пути нет начальной `/`, `times` не допускает ни одного совпадения. **Линтер** находит их до
того, как вы начнёте отлаживать `404`. Он носит рекомендательный характер: никогда не отклоняет и не меняет ожидание.
Проверьте два ожидания, не сохраняя их:

```bash
curl -s -X PUT http://localhost:1080/mockserver/lint -d '[
  { "httpRequest": { "method": "GET", "path": "/orders/.*" }, "httpResponse": { "statusCode": 200 } },
  { "httpRequest": { "method": "GET", "path": "/orders/o-17" }, "httpResponse": { "statusCode": 404 } }
]'
```

Второе никогда не ответит, потому что первое вычисляется раньше него и подходит ко всякому `GET /orders/o-17` (поля
сокращены):

```text
"issues" : [ {
  "rule" : "SHADOWED",
  "severity" : "WARNING",
  "index" : 1,
  "summary" : "GET /orders/o-17",
  "message" : "never matches: GET /orders/.* is evaluated first (same priority, created earlier), matches every request this one matches, and never runs out (unlimited times, no time to live, scenario state or percentage); give this one a higher priority or make the other more specific",
  "relatedIndex" : 0,
  "relatedSummary" : "GET /orders/.*"
} ]
```

В ответе также подсчитаны проблемы по степени серьёзности и указано, остановилась ли проверка перекрытия раньше срока.
`index` это место записи в отправленном вами массиве, с 0.

Линтер работает в таких местах:

- **По требованию**: `PUT /mockserver/lint` с пустым телом проверяет действующие ожидания, включая перекрытие, и
  называет каждое по `expectationId` и его `position` в порядке обслуживания (с 1). С ожиданиями в теле он проверяет их,
  не сохраняя. Он только читает, поэтому его может вызывать клиент с ролью `read`.
- **При создании ожиданий**: они сохраняются в любом случае, но если быстрая проверка каждого по отдельности находит
  проблему, ответ содержит `x-mockserver-lint-warnings` с числом проблем, а каждая пишется в журнал как `WARN`. Эта
  проверка перекрытие не ищет.
- **При загрузке файла инициализации** (`--init`), при запуске и при каждой перезагрузке с `--watch`: загружается каждое
  ожидание, а проблемы, в том числе перекрытие внутри файла и повторяющийся в нём `id` (побеждает последняя запись),
  пишутся в журнал одним `WARN` с именем файла и первыми 20. Перезагрузка с теми же проблемами не пишет их повторно.
- **В [дашборде](dashboard.md)**: кнопка **Lint** у действующих ожиданий перечисляет те же находки, а значок **Lint
  Warnings** появляется, когда у созданного в дашборде ожидания они есть.
- **В командной строке**: `mock-server lint expectations.json` проверяет файлы без запущенного сервера
  ([Запуск сервера](running.md)).
- **Из ИИ-ассистента**: инструмент MCP `lint_expectations` ([Инструменты MCP](mcp-tools.md)); `explain_request`,
  `debug_request_mismatch` и `suggest_expectation_fix` дают ассистентам остальные ответы с этой страницы.

| Правило | Что находит |
| --- | --- |
| `SHADOWED` | ожидание, вычисляемое раньше (с более высоким приоритетом либо с тем же, но созданное раньше), подходит ко всем запросам, к которым подходит это, и никогда не исчерпывается: задайте этому более высокий приоритет или сузьте другое |
| `TIMES_ZERO`, `TIME_TO_LIVE_ZERO`, `PERCENTAGE_ZERO` | `times`, `timeToLive` или `percentage` равно 0, поэтому оно никогда не отвечает |
| `UNREACHABLE_RESPONSES` | ответы списка, до которых `times` никогда не доходит: при `times` 2 третий никогда не отправляется |
| `PATH_MISSING_LEADING_SLASH` | `orders/o-17` вместо `/orders/o-17` |
| `PATH_INCLUDES_SCHEME_AND_HOST` | `https://shop.example.com/orders`: путь сопоставляется без схемы и хоста |
| `PATH_INCLUDES_QUERY_STRING` | `/search?q=mug`: используйте `queryStringParameters` |
| `PATH_GLOB_WILDCARD` | `/orders/*`: пути это регулярные выражения, поэтому `/orders/.*` |
| `PATH_TEMPLATE_WITHOUT_PATH_PARAMETERS` | `/orders/{id}` без `pathParameters`, что соответствует только тексту `{id}` |
| `METHOD_TYPO`, `HEADER_NAME_TYPO` | имя, близкое к стандартному: `GTE`, `Authorisation`, `content_type` |
| `STRICT_JSON_BODY_WITH_ARRAYS` | только информация: сопоставление массивов в режиме `STRICT` JSON требует того же порядка и отсутствия лишних элементов |
| `INVALID_EXPECTATION`, `DUPLICATE_ID` | в отправляемых ожиданиях или файлах: запись, которую отклонили бы, или дважды использованный `id`, из которых сохраняется только последний |

Проверка перекрытия сообщает об ожидании, только когда может доказать, что более раннее всегда побеждает, поэтому она
может пропустить случай, но никогда не сообщает о том, что ещё может ответить. Она не загружает спецификации OpenAPI:
записи OpenAPI пропускаются и подсчитываются (`openApiExpectationsSkipped`). Она сравнивает не более 100 000 пар
(`maxPairComparisons`) и прерывает слишком долго выполняющееся регулярное выражение; `shadowCheckTruncated` равно
`true`, если достигнут любой из пределов.

## Частые причины

### Завершающая косая черта

`/orders` не подходит к `/orders/`, как в примере с заказом. Сделайте пути одинаковыми или сопоставьте оба регулярным
выражением `/orders/?`. Журнал добавляет **HINT**, когда пути различаются лишь завершающей косой чертой.

### Кодировка в Content-Type

Многие клиенты отправляют `Content-Type: application/json; charset=utf-8`; ожидание, требующее `application/json`, к
нему не подходит. Не указывайте заголовок в сопоставителе (заголовок, которого сопоставитель не называет, может быть
любым), укажите значение целиком или сопоставьте его регулярным выражением (`application/json.*`). Журнал добавляет
**HINT**:

```text
HINT: Content-Type base type 'application/json' matches but received value includes charset: 'application/json; charset=utf-8' - consider using a substring matcher or including the charset in the expectation
```

### Точка или другой символ регулярного выражения в пути

Путь это регулярное выражение, поэтому `.`, `*`, `+`, `?`, `(`, `)`, `[` и `{` что-то означают. `/api/v1.0/orders` подходит
и к `/api/v1X0/orders`, поскольку `.` соответствует любому символу; для буквальной точки пишите в JSON
`/api/v1\\.0/orders`. Журнал добавляет **HINT**, когда путь с неэкранированной `.` не подошёл.

### Тело JSON, заданное строкой

Тело, заданное строкой, сравнивается как строка: `"body": "{\"item\": \"42\"}"` не подходит к `{"item":"42"}`, которое
отличается пробелом. Сопоставляйте JSON как JSON, `"body": { "type": "JSON", "json": { "item": "42" } }`, либо
`json(…)` в Java.

### Как сопоставляется тело JSON

Сопоставитель тела JSON по умолчанию (`ONLY_MATCHING_FIELDS`) требует перечисленные в нём поля и игнорирует остальные
поля запроса. Массивы сопоставляются в любом порядке, и в массиве запроса допускаются лишние элементы. Поле, которое
перечислено в сопоставителе, но отсутствует в запросе, не даёт совпасть. Для точного сравнения задайте
`"matchType": "STRICT"`.

### Регистр

Имена заголовков и значения заголовков, cookie и параметров запроса сопоставляются без учёта регистра. Метод и путь
тоже сопоставляются без учёта регистра, если не включён `matchExactCase`, который делает их точными. Строковое тело
сравнивается точно: `Hello` не подходит к `hello`.

### Закодированные параметры запроса

Параметры запроса перед сравнением декодируются: и `?q=blue%20mug`, и `?q=blue+mug` подходят к значению `blue mug`.

## Справка

### Конечные точки

| Вызов | Что отвечает |
| --- | --- |
| `PUT /mockserver/explainUnmatched` | ближайшие ожидания для последних не подошедших запросов; тело `limit` (10), `suggestFixes`; `narrate=true` |
| `PUT /mockserver/debugMismatch` | каждое действующее ожидание, сравнённое с запросом из тела |
| `PUT /mockserver/explain?correlationId=<id>` | почему этот записанный запрос получил такой ответ; `narrate=true`; `404` для неизвестного идентификатора |
| `PUT /mockserver/lint` | проблемы действующих ожиданий или тех, что в теле |
| `PUT /mockserver/retrieve?type=LOGS` | журнал; `format=LOG_ENTRIES`, `correlationId=<id>` и сопоставитель запроса в качестве тела |

### Свойства

| Свойство | По умолчанию | Что делает |
| --- | --- | --- |
| `closestMatchHintEnabled` | `true` | добавлять `x-mockserver-closest-match-hint` к `404` |
| `attachMismatchDiagnosticToResponse` | `false` | давать `404` JSON-тело с различиями ближайшего ожидания |
| `detailedMatchFailures` | `true` | включать ожидаемые и найденные значения в записи «didn't match» |
| `maxLoggedMatchFailures` | `50` | записей «didn't match» на запрос; `-1` для всех |
| `matchExactCase` | `false` | сопоставлять метод и путь с учётом регистра |
| `llmExplainNarrationEnabled` | `false` | разрешить `narrate=true` |
| `logLevel` | `INFO` | при `INFO` записывается каждый результат сопоставления; `TRACE` добавляет собственные подробности сопоставителей |

В разделе [Конфигурация](configuration.md) описано, как их задавать, при запуске или на работающем сервере.
