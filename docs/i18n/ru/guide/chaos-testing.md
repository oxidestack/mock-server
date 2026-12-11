# Хаос-тестирование

<!-- languages:begin -->
[English](../../../guide/chaos-testing.md) · **Русский** · [中文](../../zh/guide/chaos-testing.md) · [Español](../../es/guide/chaos-testing.md)
<!-- languages:end -->
<!-- translation of docs/guide/chaos-testing.md: 71efcb996d54 -->

Хаос-тестирование намеренно ломает зависимость, чтобы вы увидели, что делает ваш код при её отказе: повторяет попытку,
переключается на запасной вариант, размыкает предохранитель (circuit breaker) или показывает пользователю полезное
сообщение. mock-server может сломать любой свой ответ, мокированный или полученный пересылкой от настоящего сервиса, так,
как ломаются настоящие сервисы: код ошибки, запоздавший ответ, оборванное соединение, обрезанное или искажённое тело,
тело, которое сочится по капле, ограничение частоты, сбой, который проходит сам. Он умеет ломать и целые хосты,
сервисы gRPC и сырые TCP-соединения, проводить эксперимент по расписанию через несколько этапов и сообщать, выдержаны ли
ваши цели уровня сервиса (SLO).

Примеры на этой странице ломают сервис склада, который тестируемый код вызывает как `GET /inventory/<sku>`, как на
странице [Быстрый старт](../../../guide/getting-started.md); в каждом разделе используется свой товар.

<!-- example-env: MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

## Отказ нескольких запросов с последующим восстановлением

**Chaos-профиль** — это объект `chaos` в ожидании. Он меняет ответ, который порождает действие ожидания, для запросов,
которым оно соответствует. Этот профиль отвечает на первые два запроса о товаре 42 кодом `503 Service Unavailable` с
`Retry-After` в 5 секунд, а на все последующие — уровнем запасов, то есть тем, что должен получить в итоге клиент с
повторными попытками:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withFailRequestCount(2)
            .withRetryAfter("5")
    )
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
  chaos: { errorStatus: 503, errorProbability: 1.0, failRequestCount: 2, retryAfter: '5' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, fail_request_count=2, retry_after="5")
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "failRequestCount": 2, "retryAfter": "5" }
}'
```

<!-- /tabs -->

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

У внедрённой ошибки тело, которое об этом сообщает:

```text
HTTP/1.1 503 Service Unavailable
content-type: application/json
Retry-After: 5
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

Все поля профиля необязательны; [справочник](#поля-chaos-профиля) перечисляет их все. Клиенты принимают те же поля: в Java
как `httpChaosProfile().with<Field>(…)`, в Python как `HttpChaosProfile(<field_in_snake_case>=…)`, в остальных клиентах — как
объект `chaos` ожидания.

### Выберите, какие запросы падают

Два счётчика задают **окно** соответствующих запросов, в котором происходят сбои; ожидание считает свои соответствия с 1:

| Запросы | Что они получают |
| --- | --- |
| с 1 по `succeedFirst` | обычный ответ |
| с `succeedFirst` + 1 по `succeedFirst` + `failRequestCount` | сбои, каждый с учётом своей вероятности |
| дальше | снова обычный ответ |

Без `failRequestCount` в окне находятся все запросы после первых `succeedFirst`; без обоих в окне все запросы. Поэтому:

- **первые N падают, потом восстановление**: `failRequestCount: N`;
- **N раз успех, потом падает навсегда**: `succeedFirst: N`;
- **падает только N-й запрос**: `succeedFirst: N-1`, `failRequestCount: 1`.

Все сбои на этой странице соблюдают окно, включая задержку. Мокированный ответ, которому нужно лишь несколько раз
отказать, может использовать и собственный `recoverAfter` ответа ([Создание ожиданий](../../../guide/creating-expectations.md)).

## Отказ доли запросов

`errorProbability` — вероятность от `0.0` до `1.0` того, что подходящий запрос получит `errorStatus` вместо своего ответа:
`1.0` всегда, `0.3` примерно три из десяти, `0.0` никогда. Профиль с `errorStatus` и без `errorProbability` роняет каждый
запрос в своём окне. Это ожидание роняет примерно 30% запросов о товаре 17 кодом `503` и просит клиента подождать 30
секунд:

```json expectation
{
  "httpRequest": { "path": "/inventory/17" },
  "httpResponse": { "body": "{\"sku\": \"17\", \"inStock\": 0}" },
  "chaos": { "errorStatus": 503, "errorProbability": 0.3, "retryAfter": "30" }
}
```

`retryAfter` становится заголовком `Retry-After` только внедрённой ошибки, в секундах или в виде даты HTTP, не более 100
символов. `429` с `errorProbability: 1.0` изображает API с ограничением частоты на каждом вызове; для лимита, который
сначала пропускает несколько вызовов, используйте [квоту](#ограничение-частоты-после-числа-вызовов).

Собственный `percentage` ожидания решает, как часто оно вообще срабатывает; `errorProbability` применяется к
запросам, которым оно соответствовало. Они перемножаются: `percentage: 50` и `errorProbability: 0.5` роняют примерно
четверть запросов.

### Сделайте результат воспроизводимым

Дробная вероятность разыгрывается случайно для каждого запроса. С `seed` розыгрыш каждый раз делается от этого зерна, так
что одно и то же зерно и одна и та же вероятность дают одно и то же решение на каждом запросе и в каждом прогоне: тест,
который не должен быть нестабильным, может зафиксировать исход.

```json expectation
{
  "httpRequest": { "path": "/inventory/18" },
  "httpResponse": { "body": "{\"sku\": \"18\", \"inStock\": 5}" },
  "chaos": {
    "errorStatus": 500,
    "errorProbability": 0.1,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 },
    "seed": 42
  }
}
```

`errorProbability`, равная `0.0`, не внедряет ошибку никогда, а `1.0` — всегда, при любом зерне. Не указывайте зерно там,
где доля должна меняться от запроса к запросу. Обрывы соединения разыгрываются от производного зерна, так что они тоже
воспроизводимы.

## Отвечать с задержкой

`latency` откладывает каждый подходящий ответ, включая внедрённые ошибки, на фиксированное время. Она добавляется к
собственному `delay` действия и к `globalResponseDelayMillis` сервера; тайм-аут сокета (`maxSocketTimeout`), более
короткий, чем сумма, обрывает ответ. Этот профиль заставляет товар 19 отвечать две секунды:

```json expectation
{
  "httpRequest": { "path": "/inventory/19" },
  "httpResponse": { "body": "{\"sku\": \"19\", \"inStock\": 8}" },
  "chaos": { "latency": { "timeUnit": "MILLISECONDS", "value": 2000 } }
}
```

Используйте её, чтобы увидеть, как клиент истекает по тайм-ауту, как срабатывает срок (deadline), переданный по цепочке
вызовов, или как страница показывает состояние загрузки. Задержка с разбросом (равномерным, логнормальным, гауссовым) —
это собственный `delay` действия с распределением ([Создание ожиданий](../../../guide/creating-expectations.md)).

## Оборвать соединение

`dropConnectionProbability` закрывает соединение, не записав никакого ответа, как это делает упавший сервер или сбой
сети; клиент видит, что соединение закрылось без ответа (`curl` завершается с кодом 52, *Empty reply from server*). Это
самый тяжёлый сбой, и он решается первым: у оборванного запроса нет ни ошибки, ни задержки. Этот профиль обрывает
примерно половину запросов о товаре 20:

```json expectation
{
  "httpRequest": { "path": "/inventory/20" },
  "httpResponse": { "body": "{\"sku\": \"20\", \"inStock\": 1}" },
  "chaos": { "dropConnectionProbability": 0.5 }
}
```

## Ограничение частоты после числа вызовов

**Квота** — это счётчик в фиксированном окне: первые `quotaLimit` подходящих запросов в окне обслуживаются, а остальные
получают `quotaErrorStatus` (по умолчанию `429`) с `retryAfter`, пока окно не закончится. Окно начинается с первого
запроса и длится `quotaWindowMillis`. Этот профиль пропускает два поиска в минуту:

```json expectation
{
  "httpRequest": { "path": "/inventory/search" },
  "httpResponse": { "body": "[]" },
  "chaos": { "quotaName": "inventory-account", "quotaLimit": 2, "quotaWindowMillis": 60000, "retryAfter": "60" }
}
```

```bash status=200,200,429
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
```

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 60

{"error":{"type":"quota_exceeded","message":"HTTP request quota exceeded"}}
```

- Ожидания с одним и тем же `quotaName` делят один счётчик, как вызовы нескольких конечных точек одной учётной записи.
- Нужны все три параметра: `quotaName`, `quotaLimit` и `quotaWindowMillis`; если одного не хватает, квоты нет.
- Запрос сверх квоты всегда получает статус квоты: раньше неё идёт только оборванное соединение.
- При окне по счёту против квоты считаются только запросы внутри этого окна.
- Счётчики принадлежат серверу, общие для всех соединений, и сброс их очищает.

## Повредить тело

Эти сбои сохраняют статус и портят полезную нагрузку, чтобы проверить, как клиент разбирает то, что получает. Они не
разыгрываются случайно: они применяются к каждому запросу в окнах по счёту и по времени, только к настоящему ответу
(внедрённая ошибка сохраняет своё тело) и не к потоковым телам.

### Обрезать или исказить

`truncateBodyAtFraction` оставляет эту начальную долю байтов тела (`0.5` — первую половину, `0.0` — ничего);
`malformedBody: true` дописывает фрагмент сломанного JSON. Если заданы оба, тело сначала обрезается, а затем
дописывается фрагмент. `Content-Length` следует за новым телом, а `Content-Type` сохраняется:

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 12, \"warehouse\": \"north\"}" },
  "chaos": { "truncateBodyAtFraction": 0.5, "malformedBody": true }
}
```

```bash
curl -i http://localhost:1080/inventory/7
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 47

{"sku": "7", "inStock": {"__chaos_malformed__":
```

### Подавать по капле

`slowResponseChunkSize` и `slowResponseChunkDelay` вместе отправляют тело кусками по столько байтов с такой задержкой
между ними, с помощью chunked transfer encoding. В отличие от `latency`, которая удерживает ответ целиком, это
занимает соединение, а именно для такого случая нужен тайм-аут чтения клиента. Размер куска без задержки только нарезает
тело. Этот профиль отправляет тело товара 21 по байту в секунду:

```json expectation
{
  "httpRequest": { "path": "/inventory/21" },
  "httpResponse": { "body": "{\"sku\": \"21\", \"inStock\": 4}" },
  "chaos": {
    "slowResponseChunkSize": 1,
    "slowResponseChunkDelay": { "timeUnit": "SECONDS", "value": 1 }
  }
}
```

### Возвращать ошибки GraphQL

Сервер GraphQL сообщает об ошибках кодом `200 OK` и массивом `errors`, поэтому сбой по статусу не проверяет обработку
ошибок клиентом GraphQL. `graphqlErrors: true` заменяет тело конвертом ошибки как `application/json` со статусом `200`:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/graphql" },
  "httpResponse": { "body": "{\"data\":{\"item\":{\"sku\":\"42\",\"inStock\":3}}}" },
  "chaos": {
    "graphqlErrors": true,
    "graphqlErrorMessage": "inventory database unavailable",
    "graphqlErrorCode": "INTERNAL_SERVER_ERROR"
  }
}
```

```bash
curl -s -X POST http://localhost:1080/graphql -d '{"query": "{ item(sku: \"42\") { inStock } }"}'
```

```text
{"data":null,"errors":[{"message":"inventory database unavailable","extensions":{"code":"INTERNAL_SERVER_ERROR"}}]}
```

- `graphqlErrorMessage` — это `errors[0].message`, по умолчанию `simulated GraphQL error`.
- `graphqlErrorCode` — это `errors[0].extensions.code`; без него `extensions` нет. Код, на который реагирует клиент,
  например `UNAUTHENTICATED`, проверяет эту ветку.
- `graphqlNullifyData: false` сохраняет исходное тело, если оно JSON, как `data`: частичный успех с ошибками рядом с
  данными; тело, не являющееся JSON, даёт `data: null`.
- Конверт занимает место усечения и сломанного JSON; медленная подача по капле к нему по-прежнему применяется.

## Сбой, который сам проходит

`outageAfterMillis` и `outageDurationMillis` задают окно во времени, отсчитываемое от первого подходящего запроса
ожидания: сбои действуют с момента через `outageAfterMillis` после него до момента через `outageDurationMillis`
позже, а до и после ответы обычные. Без `outageDurationMillis` сбой не заканчивается. Запрос получает сбой, только когда
он находится внутри окна по времени, окна по счёту и своего розыгрыша вероятности.

Время — это управляемые часы сервера ([Управление часами](../../../guide/clock-control.md)), так что тест может пройти по сбою без
ожидания. Заморозьте часы и задайте для товара 30 сбой, который начинается через минуту после первого запроса и
длится две:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "freeze" }'
```

```json expectation
{
  "httpRequest": { "path": "/inventory/30" },
  "httpResponse": { "body": "{\"sku\": \"30\", \"inStock\": 2}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "outageAfterMillis": 60000, "outageDurationMillis": 120000 }
}
```

Первый запрос запускает отсчёт сбоя и получает ответ:

```bash status=200
curl -i http://localhost:1080/inventory/30
```

Минуту спустя сбой начался:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 60000 }'
```

```bash status=503
curl -i http://localhost:1080/inventory/30
```

Ещё через две минуты он закончился:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 120000 }'
```

```bash status=200
curl -i http://localhost:1080/inventory/30
```

## Постепенная деградация

`degradationRampMillis` линейно поднимает `errorProbability` и `dropConnectionProbability` от нуля до их значений за
столько миллисекунд, считая от первого подходящего запроса ожидания, а затем удерживает их. При `errorProbability: 1.0` и
десятиминутном нарастании сначала ни один запрос не падает, через пять минут падает примерно половина, а через десять
падают все. Так зависимость, у которой постепенно кончается ресурс, выглядит для оповещений и для бюджета ошибок.
Нарастание тоже следует за управляемыми часами; остальные сбои не нарастают.

```json expectation
{
  "httpRequest": { "path": "/inventory/31" },
  "httpResponse": { "body": "{\"sku\": \"31\", \"inStock\": 6}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "degradationRampMillis": 600000 }
}
```

Верните часы на место для остальной части страницы:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

## Сломать настоящий сервис

Профиль на forward-ожидании ломает ответы настоящего сервиса: mock-server пересылает запрос, получает ответ сервиса и
применяет к нему профиль, прежде чем передать дальше. Так mock-server становится **chaos-прокси** между вашим кодом и
зависимостью. Здесь каждый запрос к настоящему сервису склада пересылается, 30% возвращаются как `503`, а все приходят
на полсекунды позже:

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.example.com", "port": 443, "scheme": "HTTPS" },
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}
```

Тестируемый код вызывает mock-server, а mock-server вызывает сервис: направьте код на него через базовый URL, через
`HTTP_PROXY` или `proxyRemoteHost`, либо перенаправьте его трафик с помощью [Прозрачного прокси](../../../guide/transparent-proxy.md).
[Chaos-прокси в Kubernetes](../../../guide/chaos-kubernetes.md) показывает варианты размещения в кластере, а
[Изоляция одного сервиса](../../../guide/isolating-single-service.md) — схемы прокси в целом.

Сбои в пересылаемый трафик вносят три механизма:

- **forward-ожидание с профилем `chaos`**, как выше;
- **профиль хоста** для каждого forward-ожидания к этому хосту ([ниже](#сломать-каждый-вызов-к-хосту));
- **TCP chaos** на самих соединениях ([ниже](#сломать-само-соединение)).

Запрос, которому не соответствует ни одно ожидание и который проходит насквозь к своему хосту, не получает HTTP-сбоев.

### Где применяется профиль

| Действие ожидания | `chaos` применяется |
| --- | --- |
| `httpResponse` | да |
| `httpResponseTemplate` | да |
| callback класса ответа ([плагин callback](../../../callback-plugins.md)) | да |
| callback объекта ответа | нет |
| `httpForward` | да |
| шаблон пересылки | да |
| callback класса пересылки ([плагин callback](../../../callback-plugins.md)) | да |
| `httpOverrideForwardedRequest` | да |
| пересылка с проверкой | да |
| callback объекта пересылки | нет |
| нет: запрос, которому ничего не соответствовало и который проксируется | нет |
| `httpError` | неприменимо: это уже сбой |

## Сломать каждый вызов к хосту

**Профиль хоста** применяется к каждому forward-ожиданию, в чьём запросе заголовок `Host` называет этот хост (в любом
регистре, с любым портом), если у самого ожидания нет `chaos`. Он регистрируется и удаляется без изменения ожидания, что
удобно для уже работающего развёртывания:

```bash
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "inventory.svc",
  "chaos": { "errorStatus": 503, "errorProbability": 0.3 },
  "ttlMillis": 600000
}'
```

```text
{
  "status" : "registered",
  "host" : "inventory.svc",
  "ttlMillis" : 600000
}
```

- **Заменить** профиль хоста можно повторной регистрацией; **удалить** — через `{ "host": "inventory.svc", "remove": true
  }`; удалить все — через `{ "clear": true }`. Сброс сервера тоже их удаляет.
- **`ttlMillis`** сам удаляет профиль через столько времени после регистрации: упавший эксперимент не оставит хост
  сломанным. Отсчёт идёт по управляемым часам. Без него профиль остаётся, пока его не удалят.
- **`GET /mockserver/serviceChaos`** перечисляет профили, `services`, и оставшееся у каждого время, `ttlRemainingMillis`.
- **Окна, которые начинаются с первого соответствия ожидания**, — окно по счёту, окно сбоя и нарастание деградации, — в
  профиле хоста не от чего отсчитывать, ведь ожидания нет. Используйте его для сбоев, которым оно не нужно: ошибки,
  обрывы, задержка, порча тела, медленные тела, ошибки GraphQL, квоты.
- **Клиенты** имеют те же вызовы: в Java `setServiceChaos(host, chaos)` (или с TTL), `removeServiceChaos`,
  `clearServiceChaos`, `serviceChaosStatus`; в Node те же имена; в Python `set_service_chaos`, `remove_service_chaos`,
  `clear_service_chaos`, `service_chaos_status`. ИИ-ассистенты используют инструмент MCP `manage_service_chaos` с
  `action`, равным `register`, `remove` или `clear`.
- **Вкладка Chaos панели управления** регистрирует хост с кодом ошибки, вероятностью ошибки, вероятностью обрыва,
  задержкой и TTL, перечисляет профили с обратным отсчётом и удаляет их ([Панель управления](../../../guide/dashboard.md)).

[Оркестраторы хаоса](chaos-orchestrators.md) управляют этими вызовами из Chaos Toolkit, AWS FIS, Azure Chaos Studio и
LitmusChaos.

### Изменить профиль хоста на ходу

`PATCH /mockserver/serviceChaos` меняет только переданные поля, как JSON merge patch, и сохраняет остальное в профиле
вместе с его временем жизни. Увеличьте долю ошибок работающего эксперимента:

```bash
curl -s -X PATCH http://localhost:1080/mockserver/serviceChaos -d '{ "host": "inventory.svc", "chaos": { "errorProbability": 0.9 } }'
```

```text
{
  "status" : "patched",
  "host" : "inventory.svc",
  "chaos" : {
    "errorProbability" : 0.9,
    "errorStatus" : 503
  }
}
```

В теле нужны `host` и `chaos` хотя бы с одним полем. Патч для хоста без профиля регистрирует эти поля как новый профиль без
времени жизни; патч никогда не меняет время жизни. Чтобы заменить профиль целиком, используйте `PUT`.

## Сломать само соединение

**TCP chaos** действует на байты соединения до того, как они прочитаны как HTTP, поэтому умеет то, чего не может
HTTP-сбой: сбросить соединение, никогда не закрывать его, ограничить его скорость или нарезать данные на части. Он
регистрируется для хоста, как профиль хоста, по адресу `/mockserver/tcpChaos` и применяется к каждому соединению для этого
хоста, включая пересылаемый и проксируемый трафик:

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{
  "host": "inventory.svc",
  "chaos": { "latencyMs": 250, "slicerChunkSize": 64 },
  "ttlMillis": 300000
}'
```

`GET /mockserver/tcpChaos` перечисляет профили в `hosts` вместе с `ttlRemainingMillis`; `PATCH` вливает поля в один из
них; `remove` и `clear` работают как для профилей хостов, как и сброс. Сбои:

| Сбой | Поле | Что делает |
| --- | --- | --- |
| недоступность | `down: true` | отбрасывает всё, что отправляет клиент, будто сервиса нет |
| сброс | `resetPeer: true` | сбрасывает соединение (TCP RST) на первых данных; клиент видит *connection reset*, в том числе по TLS и через туннель `CONNECT` или SOCKS |
| лимит | `limitDataBytes` | закрывает соединение после стольких принятых байтов |
| нарезка | `slicerChunkSize` | нарезает входящие данные на части по стольку байтов |
| пропускная способность | `bandwidthBytesPerSec` | пропускает входящие данные с такой скоростью, по порядку |
| задержка | `latencyMs` | откладывает входящие данные на столько миллисекунд, по порядку; на соединение удерживается около 64 КиБ, сверх чего сервер перестаёт читать, так что быстрого отправителя TCP-управление потоком замедляет примерно до 64–128 КиБ за период задержки |
| медленное закрытие | `slowClose: true` | откладывает закрытие соединения на 2 секунды |
| зависание при закрытии | `timeout: true` | никогда не закрывает соединение, которое зависает |

Если в профиле несколько сбоев, первым идёт `down`, затем `resetPeer`, `limitDataBytes`, `slicerChunkSize`, а последними
пропускная способность и задержка, объединённые, как на настоящем канале: каждая часть приходит через время на её отправку
плюс задержку.

### Отказ при отправке ответа

Ещё три TCP-сбоя действуют на обратном пути, когда ответ записывается, через ту же конечную точку:

| Сбой | Поле | Что делает |
| --- | --- | --- |
| сброс после ответа | `resetMidResponse: true` | отправляет ответ, затем сбрасывает соединение вместо корректного закрытия: клиент получает ответ и *connection reset*, когда читает дальше или отправляет по соединению следующий запрос (клиент, который останавливается по `Content-Length`, может этого не заметить); также по TLS и через туннели |
| медленное закрытие | `slowCloseDelay` (задержка) | откладывает закрытие соединения после ответа на это время |
| HTTP/2 GOAWAY | `http2GoAway: true` | отправляет кадр GOAWAY перед ответом, так что клиент больше не открывает потоков на этом соединении; `http2GoAwayErrorCode` (по умолчанию `0`) и `http2GoAwayLastStreamId` задают его поля. В HTTP/1.1 вместо этого ответ `503` с `Connection: close` |

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "host": "inventory.svc", "chaos": { "resetMidResponse": true } }'
```

Они применяются к ответам, которые не передаются потоком. Сброс после ответа считается оборванным соединением для
[защитной остановки](#остановить-chaos-который-зашёл-слишком-далеко), если только `connectionLifecycleAutoHaltCountsRst` не
равен `false`; GOAWAY и `503` не считаются.

Очистите TCP- и HTTP-сбои хоста перед следующим разделом:

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "clear": true }'
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## Сломать вызовы gRPC

Для сервисов [gRPC](../../../guide/grpc.md), которые мокирует сервер, **chaos-профиль gRPC** на каждый сервис отвечает на вызовы статусом
gRPC, с опозданием, сверх квоты или с испорченными трейлерами, прежде чем вызов будет обработан как обычно. Повторные
попытки, сроки и предохранители клиента gRPC устроены по-своему и реагируют на статусы gRPC, а не HTTP. Этот профиль роняет
30% вызовов сервиса склада со статусом `UNAVAILABLE` и откладывает все на 200 мс:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{
  "service": "inventory.v1.InventoryService",
  "chaos": { "errorStatusCode": "UNAVAILABLE", "errorProbability": 0.3, "latencyMs": 200 }
}'
```

- Сервис `""` хранит профиль для каждого сервиса, у которого нет своего.
- `GET /mockserver/grpcChaos` перечисляет профили в `services` (имена сервисов в нижнем регистре) вместе с
  `ttlRemainingMillis`, если у профиля есть время жизни; `PATCH`, `remove`, `clear`, `ttlMillis` и сброс работают как для
  профилей хостов.
- `abortAfterMessages` отвечает на вызов с потоком от клиента статусом `ABORTED`, как только он отправил столько сообщений.
- `omitGrpcStatus: true` вообще не отправляет трейлер `grpc-status`, а `corruptGrpcStatus: true` отправляет в качестве
  значения `malformed`: клиент должен считать вызов неудавшимся, а не успешным.
- `customTrailers` добавляет к сбою ваши собственные трейлеры, например `x-ratelimit-remaining: 0`.

Это отдельно от ответа сервиса health, который задаёт `PUT /mockserver/grpc/health` ([gRPC](../../../guide/grpc.md)) и который решает,
пройдёт ли проверка готовности. [Справочник](#поля-chaos-профиля-grpc) перечисляет все поля.

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{ "clear": true }'
```

## Сломать провайдера LLM

Мокированный ответ LLM (`httpLlmResponse`, [Мокирование ответов LLM](../../../guide/llm-response-mocking.md)) принимает собственный
chaos-профиль, знающий о потоковой передаче: ошибки провайдера с `Retry-After`, поток, оборванный на середине,
испорченное событие и квоту. Этот мокированный chat completion падает в 30% случаев с `529`, обрывает поток после
половины событий, содержит одно сломанное событие и допускает 100 вызовов в минуту:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Item 42 has 3 in stock.", "streaming": true },
    "chaos": {
      "errorStatus": 529,
      "errorProbability": 0.3,
      "retryAfter": "2",
      "truncateMode": "MID_STREAM",
      "truncateAtFraction": 0.5,
      "malformedSse": true,
      "quotaName": "openai",
      "quotaLimit": 100,
      "quotaWindowMillis": 60000
    }
  }
}
```

У внедрённой ошибки форма ошибки провайдера. В Java профиль — это `LlmChaosProfile`, передаваемый в `withChaos(…)` ответа
LLM; остальные клиенты отправляют объект `chaos`, как выше, а инструмент MCP `mock_llm_completion` принимает его как
аргумент `chaos`. [Справочник](#поля-chaos-профиля-llm) перечисляет все поля.

## Осушить сервер, как при остановке узла

`PUT /mockserver/preemption` заставляет сервер вести себя как узел, который осушают (drain в Kubernetes, отозванный
spot-экземпляр): он отказывает новым запросам, какое-то время даёт завершиться запросам в работе и сообщает клиентам
HTTP/2, что нужно уходить. Он ничего не останавливает; control plane продолжает отвечать, так что вы можете наблюдать и
отменить симуляцию.

```bash
curl -s -X PUT http://localhost:1080/mockserver/preemption -d '{ "mode": "both", "drainMillis": 30000, "ttlMillis": 60000 }'
```

Новый запрос после этого получает:

```bash status=503
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 503 Service Unavailable
connection: close
Retry-After: 30
content-type: application/json; charset=utf-8

{"error":"server is draining (simulated preemption); retry elsewhere"}
```

`GET /mockserver/preemption` сообщает `state` (`inactive`, `draining`, `drained`), запросы в работе и оставшееся время
осушения. Остановите симуляцию:

```bash
curl -s -X DELETE http://localhost:1080/mockserver/preemption
```

| `mode` | Новый запрос HTTP/1.1 | Новый запрос HTTP/2 |
| --- | --- | --- |
| `reject503` | `503`, `Retry-After`, `Connection: close` | `503`, `Retry-After` |
| `goaway` | обслуживается как обычно | GOAWAY на соединении; запрос в работе завершается |
| `both` (по умолчанию) | `503`, `Retry-After`, `Connection: close` | GOAWAY и `503`, `Retry-After` |

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `mode` | `both` | как выше |
| `drainMillis` | `stopDrainMillis` | сколько времени запросам в работе позволено завершиться; не более `preemptionSimulationMaxDrainMillis` (24 часа) |
| `ttlMillis` | `0`, нет | завершает симуляцию само по истечении этого времени |
| `lastStreamId` | последний поток соединения | последний id потока в кадре GOAWAY |

Сброс тоже её завершает. С [проверкой SLO](#проверить-цель-уровня-сервиса) вы можете убедиться, что балансировщик
нагрузки направил трафик в другое место, не потратив бюджет ошибок.

## Провести эксперимент по этапам

**Chaos-эксперимент** применяет профили хостов по этапам с таймером: каждый этап задаёт профили для нескольких хостов на
свою длительность, а следующий заменяет их. Когда последний этап заканчивается, его сбои удаляются. Этот эксперимент
минуту деградирует сервис склада, затем 30 секунд обрывает его соединения:

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment -d '{
  "name": "inventory-degradation",
  "stages": [
    {
      "durationMillis": 60000,
      "profiles": {
        "inventory.svc": { "errorStatus": 429, "errorProbability": 0.1, "latency": { "timeUnit": "MILLISECONDS", "value": 200 } }
      }
    },
    {
      "durationMillis": 30000,
      "profiles": { "inventory.svc": { "dropConnectionProbability": 1.0 } }
    }
  ]
}'
```

```text
{
  "status" : "started",
  "name" : "inventory-degradation",
  "stages" : 2,
  "loop" : false
}
```

С `"loop": true` после последнего этапа он начинается снова с первого. Одновременно работает один эксперимент: запуск
другого останавливает работающий. В Java `startChaosExperiment(json)` отправляет то же тело и возвращает ответ; на `400`
он бросает `IllegalArgumentException` с сообщением сервера. Для chaos не нужна настройка включения; отказать ему может
только аутентификация control plane ([Аутентификация control plane](../../../guide/control-plane-auth.md)).

```mermaid
stateDiagram-v2
    accTitle: Состояния chaos-эксперимента
    [*] --> scheduled: startDelayMillis или cronSchedule
    [*] --> running: PUT /mockserver/chaosExperiment
    [*] --> aborted_baseline_unhealthy: базовый уровень не держится
    scheduled --> running: время начала
    running --> completed: последний этап закончился
    running --> stopped: DELETE
    scheduled --> stopped: DELETE
    running --> halted_by_auto_halt: защитная остановка
    running --> halted_by_slo_breach: цель нарушена
    completed --> scheduled: повторяющийся
```

### Наблюдать и остановить

`GET /mockserver/chaosExperiment` отвечает его `status` (`none`, если эксперимента нет), текущим этапом, временем,
оставшимся в этапе, счётчиком циклов и описанием:

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment
```

`DELETE` останавливает его и удаляет его сбои; если ничего не работает, ничего не делает:

```bash
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

### Запустить позже

- `startDelayMillis` запускает первый этап после этой задержки, не более 7 дней.
- `cronSchedule` запускает его в ближайшее время, названное пятипольным выражением cron (`минута час день-месяца месяц
  день-недели`), в часовом поясе сервера, с `*`, диапазонами (`9-17`), списками (`0,30`) и шагами (`0-59/5`); день недели
  `0` — воскресенье.
- Если заданы оба, побеждает более позднее время.

До этого эксперимент ничего не применяет и сообщает `scheduled` с `startRemainingMillis`, а `DELETE` отменяет его.
Эксперимент по cron выполняется один раз; с `"recurring": true` он назначается снова на следующее время после каждого
завершённого запуска, а явная остановка, защитная остановка или нарушенная цель прекращают его навсегда. `recurring` без
`cronSchedule` отклоняется кодом `400`. Этот эксперимент репетирует инцидент каждую ночь в два часа:

```json
{
  "name": "nightly-inventory-incident",
  "cronSchedule": "0 2 * * *",
  "recurring": true,
  "stages": [
    { "durationMillis": 600000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.3 } } }
  ]
}
```

### Пройден или провален по цели

С `sloCriteria` эксперимент проверяет [цель уровня сервиса](#проверить-цель-уровня-сервиса) за собственное время, без
окна, которое нужно задавать:

- если цель нарушается во время работы, эксперимент сразу останавливается как `halted_by_slo_breach` с вердиктом `FAIL`;
- когда он заканчивается, в его статусе есть `experimentVerdict`: `PASS`, `FAIL` (цель нарушена или его остановила
  защитная остановка) или `INCONCLUSIVE` (образцов меньше, чем `minimumSampleCount`).

Если задан и `baselineWindowMillis`, он сначала проверяет те же цели на таком объёме предшествующего трафика: если они уже
не выполняются, он не запускается, чтобы существующую проблему не приняли за эффект эксперимента. Тогда `PUT` отвечает
`400`, `aborted_baseline_unhealthy: …`, с вердиктом по базовому уровню. Для обоих нужен `sloTrackingEnabled=true`.

```json
{
  "name": "inventory-resilience",
  "baselineWindowMillis": 60000,
  "stages": [
    { "durationMillis": 120000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.2 } } }
  ],
  "sloCriteria": {
    "minimumSampleCount": 20,
    "objectives": [
      { "sli": "ERROR_RATE", "comparator": "LESS_THAN", "threshold": 0.25 },
      { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 800 }
    ]
  }
}
```

### Этапы с TCP-сбоями

Этап может нести `tcpProfiles`, соответствие хоста профилю [TCP chaos](#сломать-само-соединение), вместе с `profiles` или
вместо него; они задаются и удаляются на границах этапа так же. Только эксперимент с `tcpProfiles` затрагивает
TCP-профили; остальные не трогают те, что вы зарегистрировали вручную.

```json
{
  "name": "transport-then-application",
  "stages": [
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "latencyMs": 250 } } },
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "resetPeer": true } } },
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503 } } }
  ]
}
```

### Посмотреть прошлые запуски

`GET /mockserver/chaosExperiment/history` перечисляет последние 50 завершённых экспериментов, новые первыми, каждый с
`name`, `status`, `terminatedAtMillis` и, при `sloCriteria`, своим `verdict`; повторяющийся эксперимент оставляет по записи
на запуск. Сброс очищает историю.

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment/history
```

### Сохранять эксперименты под именем

**Сохранённый эксперимент** — это описание, хранимое под именем и запускаемое при его применении. Сохранённые эксперименты
переживают сброс, а в кластере они есть на каждом узле.

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment/profiles/inventory-outage -d '{
  "stages": [
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.5 } } }
  ]
}'
curl -s -X POST http://localhost:1080/mockserver/chaosExperiment/apply/inventory-outage
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

`GET /mockserver/chaosExperiment/profiles` перечисляет имена, `GET …/profiles/{name}` возвращает один, а
`DELETE …/profiles/{name}` удаляет его. Применение несуществующего имени отвечает `404`. Вкладка Chaos панели управления
перечисляет их, сохраняет текущий эксперимент как один из них и применяет или удаляет сохранённые.

### Ограничения

| Ограничение | Значение |
| --- | --- |
| этапов в эксперименте | 50 |
| длительность этапа | 24 часа |
| `baselineWindowMillis` | 24 часа |
| `startDelayMillis` | 7 дней |
| одновременно работающих экспериментов | 1 |

## Проверить цель уровня сервиса

При `sloTrackingEnabled=true` сервер записывает задержку и исход каждого пересылаемого запроса, включая трафик
нагрузочного тестирования ([Внедрение нагрузки](../../../guide/load-injection.md)). `PUT /mockserver/verifySLO` проверяет цели по окну
этих записей и отвечает вердиктом; его код статуса сообщает шагу CI результат без чтения тела:

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 20,
  "upstreamHosts": ["inventory.svc"],
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 250.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}'
```

На сервере этой страницы, который ничего не пересылал на `inventory.svc`, образцов нет, так что вердикт —
`INCONCLUSIVE`, у каждой цели со своей причиной:

```text
{
  "name" : "inventory-slo",
  "objectiveResults" : [ {
    "comparator" : "LESS_THAN",
    "detail" : "no samples in window",
    "result" : "INCONCLUSIVE",
    "sli" : "LATENCY_P95",
    "threshold" : 250.0
  }, {
    "comparator" : "LESS_THAN_OR_EQUAL",
    "detail" : "no requests in window",
    "result" : "INCONCLUSIVE",
    "sli" : "ERROR_RATE",
    "threshold" : 0.01
  } ],
  "result" : "INCONCLUSIVE",
  "sampleCount" : 0,
  "windowFromEpochMillis" : 1796163004819,
  "windowToEpochMillis" : 1796163064819
}
```

Когда в окне есть образцы, у каждой цели есть своё `observedValue` и свой `result`.

| `result` | Статус | Значение |
| --- | --- | --- |
| `PASS` | `200` | каждая цель выдержана за окно |
| `INCONCLUSIVE` | `200` | образцов меньше, чем `minimumSampleCount`, или цель не удалось вычислить |
| `FAIL` | `406` | хотя бы одна цель не выдержана |
| — | `400` | критерии заданы неверно |
| — | `403` | `sloTrackingEnabled` выключен |

Панель SLO в панели управления составляет те же критерии, запускает проверку и показывает вердикт с образцами и
нарушениями.

## Остановить chaos, который зашёл слишком далеко

**Защитная остановка** (auto-halt) следит за тем, сколько разрушительных сбоев внедряет сервер, и когда их число
достигает `chaosAutoHaltErrorThreshold` в пределах `chaosAutoHaltWindowMillis`, она:

1. удаляет каждый профиль хоста, профиль gRPC и профиль TCP;
2. останавливает работающий эксперимент как `halted_by_auto_halt`;
3. увеличивает на единицу метрику `mock_server_chaos_auto_halt_total` и пишет в журнал предупреждение с числом, порогом и
   окном;
4. опустошает своё окно, чтобы новые профили не останавливались сразу.

Профили `chaos` ожиданий остаются. По умолчанию она выключена:

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000 \
  quay.io/oxidestack/mock-server:9.2.1
```

| Сбой | Считается |
| --- | --- |
| `error`, внедрённый код ошибки | да |
| `drop`, оборванное соединение (и сброс после ответа) | да |
| `quota`, запрос сверх квоты | да |
| `latency`, `slow`, `truncate`, `malformed`, `graphql` | нет: вызов всё же получает ответ |

Поэтому эксперимент из одной лишь задержки никогда не останавливается. Метрика — единственный способ увидеть состояние
защитной остановки; сброс обнуляет её.

## Наблюдать за сбоями

При `metricsEnabled=true` `GET /mockserver/metrics` считает внедрённые сервером сбои по видам:

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_http_chaos_injected_total'
```

| Метрика | Тип | Что считает |
| --- | --- | --- |
| `mock_server_http_chaos_injected_total` | counter | внедрённые HTTP-сбои по `fault_type`: `drop`, `error`, `latency`, `truncate`, `malformed`, `slow`, `quota`, `graphql` |
| `mock_server_active_service_chaos` | gauge | действующие профили хостов по `fault_type`, который они внедряют (профиль с несколькими считается в каждом); возвращается к 0, когда они удаляются или истекают |
| `mock_server_chaos_auto_halt_total` | counter | сколько раз сработала защитная остановка |

```text
# сбоев error в секунду за пять минут
rate(mock_server_http_chaos_injected_total{fault_type="error"}[5m])

# профиль хоста всё ещё действует
sum(mock_server_active_service_chaos) > 0

# защитная остановка сработала
mock_server_chaos_auto_halt_total > 0
```

- При включённом экспорте метрик OTLP ([Наблюдаемость](../../../guide/observability.md)) gauge экспортируется для каждого вида сбоя, а
  counter — для `drop`, `error` и `latency`.
- TCP chaos и gRPC chaos не считаются.
- В представлении Metrics панели управления есть раздел *HTTP Chaos Faults* с цифрой по каждому виду сбоя и графиками
  counter и gauge, как только у любого из них появляются данные. В редакторе ожиданий есть переключатель *Inject fault /
  chaos*, который добавляет ожиданию профиль, а в списке ожиданий отмечены те, у которых он есть.

## В кластере

При реплицируемом состоянии ([Централизованное развёртывание](../../../guide/centralised-deployment.md)) профили хостов, профили TCP и
профили gRPC есть на каждом узле: зарегистрированные или удалённые на одном, они начинают или перестают действовать на
всех, а их время жизни и сброс действуют на всех. Сохранённые эксперименты тоже реплицируются. Без этого у каждого узла
свои.

## Как выбирается сбой

Для запроса, которому соответствовало ожидание с профилем, внутри его окон по счёту и по сбою:

```mermaid
flowchart TD
    accTitle: Порядок, в котором chaos-профиль решает, что получит подходящий запрос
    R[Подходящий запрос в окнах] --> D{Разыгран обрыв?}
    D -->|да| X[Закрыть соединение, без ответа]
    D -->|нет| Q{Сверх квоты?}
    Q -->|да| QE[quotaErrorStatus с Retry-After]
    Q -->|нет| E{Разыграна ошибка?}
    E -->|да| EE[errorStatus с Retry-After]
    E -->|нет| A[Ответ действия]
    A --> G{graphqlErrors?}
    G -->|да| GE[Конверт ошибки GraphQL]
    G -->|нет| B[Обрезать, затем дописать сломанный JSON]
    QE --> L[Добавить задержку]
    EE --> L
    GE --> L
    B --> L
    L --> S[Отправить, при необходимости медленными кусками]
```

Задержка применяется к каждому ответу, которого касается профиль, включая внедрённые ошибки; её нет только у оборванного
соединения.

## Справочник

### Поля chaos-профиля

| Поле | Тип | Значение | Значения |
| --- | --- | --- | --- |
| `errorStatus` | integer | статус внедрённой ошибки | 100–599 |
| `errorProbability` | number | вероятность, что запрос получит ошибку | 0.0–1.0; нет: каждый запрос |
| `dropConnectionProbability` | number | вероятность, что соединение запроса закроется без ответа; решается раньше всего остального | 0.0–1.0 |
| `retryAfter` | string | `Retry-After` внедрённой ошибки или ошибки квоты | секунды или дата HTTP, не более 100 символов |
| `latency` | delay | добавляется к каждому ответу, которого касается профиль | `{ "timeUnit", "value" }` |
| `seed` | integer | делает розыгрыши вероятности одинаковыми каждый раз | любое целое long |
| `succeedFirst` | integer | первые подходящие запросы, которые получают обычный ответ | ≥ 0; нет: 0 |
| `failRequestCount` | integer | подходящие запросы после них, которые получают сбои | ≥ 1; нет: все |
| `outageAfterMillis` | integer | сбои начинаются через столько времени после первого подходящего запроса | ≥ 0; нет: 0 |
| `outageDurationMillis` | integer | сбои длятся столько, затем ответы обычные | ≥ 1; нет: без конца |
| `truncateBodyAtFraction` | number | сохраняемая начальная доля байтов тела | 0.0–1.0 |
| `malformedBody` | boolean | дописать к телу сломанный JSON | нет: `false` |
| `slowResponseChunkSize` | integer | отправлять тело кусками по столько байтов | ≥ 1 |
| `slowResponseChunkDelay` | delay | задержка между кусками; нужна вместе с размером | |
| `quotaName` | string | счётчик квоты, общий для ожиданий с тем же именем | |
| `quotaLimit` | integer | запросов, допустимых в окне | ≥ 1 |
| `quotaWindowMillis` | integer | длина фиксированного окна, считая от его первого запроса | ≥ 1 |
| `quotaErrorStatus` | integer | статус сверх квоты | 100–599; нет: `429` |
| `degradationRampMillis` | integer | поднимать две вероятности от 0 за это время от первого подходящего запроса | ≥ 1 |
| `graphqlErrors` | boolean | заменить тело конвертом ошибки GraphQL со статусом `200` | нет: `false` |
| `graphqlErrorMessage` | string | `errors[0].message` | нет: `simulated GraphQL error` |
| `graphqlErrorCode` | string | `errors[0].extensions.code` | нет: без `extensions` |
| `graphqlNullifyData` | boolean | `data: null`; `false` сохраняет тело JSON как `data` | нет: `true` |

Сбои тела (`truncateBodyAtFraction`, `malformedBody`, `slowResponseChunk*`, `graphql*`) не разыгрываются случайно,
применяются только к собственному ответу действия и пропускают потоковые тела.

### Поля chaos-профиля gRPC

| Поле | Тип | Значение |
| --- | --- | --- |
| `errorStatusCode` | string | статус gRPC сбоя по имени; отправляется как `200` с этим `grpc-status` |
| `errorMessage` | string | `grpc-message` сбоя |
| `errorProbability` | number | вероятность, что вызов получит сбой, 0.0–1.0 |
| `seed` | integer | делает розыгрыш одинаковым каждый раз |
| `latencyMs` | integer | миллисекунды, добавляемые перед каждым ответом |
| `succeedFirst`, `failRequestCount` | integer | окно по счёту, как для HTTP |
| `quotaName`, `quotaLimit`, `quotaWindowMillis` | | квота, как для HTTP; вызовы сверх неё получают `RESOURCE_EXHAUSTED` |
| `omitGrpcStatus` | boolean | отправить сбой без трейлера `grpc-status`; приоритетнее `corruptGrpcStatus` |
| `corruptGrpcStatus` | boolean | отправить `grpc-status: malformed` |
| `customTrailers` | object | трейлеры, добавляемые к сбою |
| `abortAfterMessages` | integer | ответить `ABORTED` (или `errorMessage`), как только вызов с потоком от клиента отправил столько сообщений |

Имена статусов — это 17 статусов gRPC: `OK`, `CANCELLED`, `UNKNOWN`, `INVALID_ARGUMENT`, `DEADLINE_EXCEEDED` (4),
`NOT_FOUND`, `ALREADY_EXISTS`, `PERMISSION_DENIED`, `RESOURCE_EXHAUSTED` (8), `FAILED_PRECONDITION`, `ABORTED` (10),
`OUT_OF_RANGE`, `UNIMPLEMENTED`, `INTERNAL` (13), `UNAVAILABLE` (14), `DATA_LOSS`, `UNAUTHENTICATED` (16). Пронумерованные —
те, что тесты устойчивости используют чаще всего: сроки, квоты, конфликты, сбои, недоступность и истёкшие учётные данные.

### Поля chaos-профиля LLM

| Поле | Тип | Значение |
| --- | --- | --- |
| `errorStatus` | integer | статус внедрённой ошибки провайдера, например `429`, `529` или `500`; на каждом запросе, если не задан `errorProbability` |
| `errorProbability` | number | вероятность ошибки, разыгрывается один раз на ответ |
| `retryAfter` | string | `Retry-After` внедрённой ошибки или ошибки квоты |
| `truncateMode` | string | `NONE` (по умолчанию) или `MID_STREAM`, чтобы оборвать поток событий |
| `truncateAtFraction` | number | доля событий, отправляемых до обрыва |
| `malformedSse` | boolean | отправить сломанное событие |
| `seed` | integer | делает розыгрыш одинаковым каждый раз |
| `quotaName`, `quotaLimit`, `quotaWindowMillis` | | квота, общая для ответов с тем же именем |
| `quotaErrorStatus` | integer | статус сверх квоты; по умолчанию `429` |

### Критерии SLO

| Поле | Значение |
| --- | --- |
| `name` | возвращается в ответе |
| `window.type` | `LOOKBACK`: последние `lookbackMillis` по управляемым часам; `EXPLICIT`: от `fromEpochMillis` до `toEpochMillis` |
| `minimumSampleCount` | при меньшем числе образцов вердикт `INCONCLUSIVE` |
| `upstreamHosts` | только образцы для этих хостов; нет: все |
| `objectives` | для `PASS` должны выполняться все: у каждой есть `sli`, `comparator` (`LESS_THAN`, `LESS_THAN_OR_EQUAL`) и `threshold` |

| SLI | Порог |
| --- | --- |
| `LATENCY_P50`, `LATENCY_P95`, `LATENCY_P99` | миллисекунды |
| `ERROR_RATE` | доля, 0.0–1.0; ошибка — это статус 500 и выше или отсутствие статуса |

Пересылаемый трафик и трафик нагрузочного тестирования записываются вместе, по хостам: сужайте проверку с помощью
`upstreamHosts` или окна `EXPLICIT`. Сброс очищает образцы.

### Настройки

| Настройка | Переменная окружения | По умолчанию | Действие |
| --- | --- | --- | --- |
| `sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | `false` | записывать пересылаемые запросы для проверок SLO |
| `sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | `600000` | самый старый хранимый образец, относительно самого нового |
| `sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | `50000` | наибольшее число хранимых образцов |
| `chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | `false` | включить защитную остановку |
| `chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | `50` | разрушительных сбоев в окне, останавливающих chaos |
| `chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | `60000` | длина окна |
| `connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | `true` | считать сброс после ответа для защитной остановки |
| `preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | `86400000` | самое долгое осушение, которое может запросить симуляция вытеснения |

### Конечные точки

| Конечная точка | Что делает |
| --- | --- |
| `PUT`, `PATCH`, `GET /mockserver/serviceChaos` | профили хостов |
| `PUT`, `PATCH`, `GET /mockserver/tcpChaos` | профили TCP по хостам |
| `PUT`, `PATCH`, `GET /mockserver/grpcChaos` | профили gRPC по сервисам |
| `PUT`, `GET`, `DELETE /mockserver/preemption` | симуляция осушения |
| `PUT`, `GET`, `DELETE /mockserver/chaosExperiment` | эксперимент |
| `GET /mockserver/chaosExperiment/history` | завершённые эксперименты |
| `PUT`, `GET`, `DELETE /mockserver/chaosExperiment/profiles/{name}`, `GET …/profiles` | сохранённые эксперименты |
| `POST /mockserver/chaosExperiment/apply/{name}` | запустить сохранённый эксперимент |
| `PUT /mockserver/verifySLO` | проверить цели |

Полные формы запросов и ответов — в [Справочнике API](api.md).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| поставить mock-server между сервисами в кластере | [Chaos-прокси в Kubernetes](../../../guide/chaos-kubernetes.md) |
| запускать эксперименты из Chaos Toolkit, AWS FIS, Azure Chaos Studio или LitmusChaos | [Оркестраторы хаоса](chaos-orchestrators.md) |
| давать нагрузку, пока действуют сбои | [Внедрение нагрузки](../../../guide/load-injection.md) |
| перенаправить настоящий трафик на mock-server | [Прозрачный прокси](../../../guide/transparent-proxy.md), [Прозрачный перехват](../../../guide/transparent-interception.md) |
| управлять временем в тестах | [Управление часами](../../../guide/clock-control.md) |
