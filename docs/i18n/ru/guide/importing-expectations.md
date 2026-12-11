# Импорт ожиданий

<!-- languages:begin -->
[English](../../../guide/importing-expectations.md) · **Русский** · [中文](../../zh/guide/importing-expectations.md) · [Español](../../es/guide/importing-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/importing-expectations.md: 5395cf181e79 -->

Ответы, нужные вашим тестам, у вас, возможно, уже есть, но в другом виде: трафик, записанный браузером в файл HAR,
коллекция Postman с сохранёнными примерами, контракт Pact или заглушки другого мок-сервера (WireMock, Mountebank,
Mockoon). `PUT /mockserver/import` превращает любой из них в ожидания одним запросом, так что можно начать с того, что
есть, и подправить результат, вместо того чтобы писать каждое ожидание вручную.

```mermaid
flowchart TD
    accTitle: Как импорт превращается в ожидания
    F[Документ HAR, Postman, Pact, WireMock, Mountebank или Mockoon] --> I[PUT /mockserver/import]
    I --> D{Какой формат?}
    D -->|назван в ?format= или распознан по структуре| C[Преобразовать каждую запись в ожидание]
    C --> R[Замаскировать секреты]
    R --> E[201 Created с сохранёнными ожиданиями]
```

Примеры импортируют сервис остатков из раздела [Быстрый старт](../../../guide/getting-started.md) из каждого формата. Каждый пример
записывает импортируемый файл, так что его можно вставить как есть.

## Импорт трафика, записанного как HAR

Инструменты разработчика в браузере сохраняют запросы, сделанные страницей, в файл HAR (**Save all as HAR** на панели
сети), как и многие прокси. Каждая запись становится одним ожиданием, которое отвечает на записанный запрос записанным
ответом:

```bash status=201
cat > inventory.har <<'EOF'
{
  "log": {
    "version": "1.2",
    "creator": { "name": "browser", "version": "1" },
    "entries": [
      {
        "request": {
          "method": "GET",
          "url": "https://shop.example.com/inventory/42?warehouse=north",
          "headers": [
            { "name": "Accept", "value": "application/json" },
            { "name": "X-Tenant", "value": "acme" }
          ],
          "queryString": [ { "name": "warehouse", "value": "north" } ]
        },
        "response": {
          "status": 200,
          "headers": [ { "name": "Content-Type", "value": "application/json" } ],
          "content": { "mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      }
    ]
  }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.har
```

Сервер отвечает `201 Created` с тем, что сохранил: шаблон для метода, пути, параметров запроса и заголовков, которые
идентифицируют запрос (здесь `X-Tenant`, но не `Accept`), и записанный ответ, чьё JSON-тело записано компактно:

```text
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/inventory/42",
    "queryStringParameters" : {
      "warehouse" : [ "north" ]
    },
    "headers" : {
      "X-Tenant" : [ "acme" ]
    }
  },
  "httpResponse" : {
    "statusCode" : 200,
    "headers" : {
      "Content-Type" : [ "application/json" ]
    },
    "body" : "{\"sku\":\"42\",\"inStock\":3}"
  },
  "id" : "har-f78611f95312",
  ...
} ]
```

Клиенты импортируют HAR одним вызовом:

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

mockServer.importHar(Files.readString(Path.of("inventory.har")));
```

**JavaScript**

```javascript
const fs = require('fs');

await mockServer.importHar(fs.readFileSync('inventory.har', 'utf8'));
```

**Python**

```python
from pathlib import Path

mock_server.import_har(Path("inventory.har").read_text())
```

**REST API**

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @inventory.har
```

<!-- /tabs -->

Что сохраняет импорт HAR:

- **Заголовки запроса**, идентифицирующие запрос. Те, что меняются от вызова к вызову или описывают соединение, в шаблон
  не попадают: `Host`, `Date`, `User-Agent`, `Accept`, `Accept-Encoding`, `Cookie`, `Authorization`, `Connection`,
  `Content-Length`, `Referer`, `Origin`, заголовки трассировки, заголовки hop-by-hop и заголовки `Proxy-*`, среди
  прочих.
- **Заголовки ответа**, кроме `Date`, `Transfer-Encoding`, `Content-Length`, `Connection`, `Set-Cookie`, `Server`,
  `Vary` и заголовков трассировки, среди прочих.
- **Тело запроса** (`postData.text`) в шаблоне, если оно меньше 4 КБ; более крупное опускается, так что ожидание
  подходит к любому телу.
- **Тело ответа в base64** (`"encoding": "base64"`) декодируется.

### Слияние повторяющихся запросов

Записанный трафик часто обращается к одному endpoint-у много раз. С `consolidate=true` запросы одной формы становятся
одним ожиданием: `parameterize=true` превращает меняющиеся сегменты, например `/inventory/1`, `/inventory/2`, в параметр
пути (`/inventory/{id}`), а разные ответы на один запрос становятся последовательностью
([Сценарии с состоянием](../../../guide/stateful-scenarios.md)). Это та же консолидация, которую использует
[Запись и воспроизведение](../../../guide/record-and-replay.md).

```bash status=201
curl -i -X PUT "http://localhost:1080/mockserver/import?format=har&consolidate=true&parameterize=true" --data-binary @inventory.har
```

## Импорт коллекции Postman

Коллекция Postman (v2.0 или v2.1) превращается в одно ожидание на каждый **сохранённый пример**: у запроса без примера
нет ответа, который можно дать, и он пропускается. Папки обходятся, а URL может быть строкой или объектной формой
Postman.

```bash status=201,200
cat > inventory.postman_collection.json <<'EOF'
{
  "info": {
    "name": "Inventory",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Stock",
      "item": [
        {
          "name": "Get item",
          "request": { "method": "GET", "url": "https://shop.example.com/inventory/7" },
          "response": [
            {
              "name": "out of stock",
              "code": 200,
              "header": [ { "key": "Content-Type", "value": "application/json" } ],
              "body": "{\"sku\": \"7\", \"inStock\": 0}"
            }
          ]
        }
      ]
    }
  ]
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/import --data-binary @inventory.postman_collection.json
curl -i http://localhost:1080/inventory/7
```

Вызов клиентов — `importPostmanCollection(json)` в Java и JavaScript, `import_postman_collection(json)` в Python.

## Замена провайдера по его контракту Pact

Контракт Pact v3 перечисляет взаимодействия, которых потребитель ждёт от провайдера. Импорт делает сервер этим
провайдером: каждое взаимодействие становится ожиданием, чей идентификатор — `description` взаимодействия
(`pact-<index>`, если его нет). JSON-тело запроса сопоставляется как JSON, независимо от порядка ключей и пробелов.

```bash status=201,404,200,200
cat > shop-inventory.json <<'EOF'
{
  "consumer": { "name": "shop" },
  "provider": { "name": "inventory" },
  "interactions": [
    {
      "description": "item 42 when sold out",
      "providerStates": [ { "name": "item 42 is sold out" } ],
      "request": { "method": "GET", "path": "/inventory/42", "query": { "warehouse": ["north"] } },
      "matchingRules": {
        "request": { "query": { "warehouse": { "matchers": [ { "match": "regex", "regex": "north|south" } ] } } }
      },
      "response": { "status": 200, "body": { "sku": "42", "inStock": 0 } }
    }
  ],
  "metadata": { "pactSpecification": { "version": "3.0.0" } }
}
EOF
curl -i -X PUT http://localhost:1080/mockserver/pact/import --data-binary @shop-inventory.json
curl -i "http://localhost:1080/inventory/42?warehouse=south"
curl -i -X PUT http://localhost:1080/mockserver/scenario/pact-provider-state -d '{ "state": "item 42 is sold out" }'
curl -i "http://localhost:1080/inventory/42?warehouse=south"
```

- **Состояния провайдера.** Взаимодействие с состоянием провайдера отвечает, только пока сценарий `pact-provider-state`
  находится в этом состоянии, так что тест задаёт состояние так, как это сделал бы обработчик состояний провайдера.
  В примере выше запрос получает `404`, пока состояние не задано, а затем — ответ «распродано»
  ([Сценарии с состоянием](../../../guide/stateful-scenarios.md)).
- **Правила сопоставления** в `matchingRules.request` взаимодействия (`path`, `query`, `header`) расширяют значение:

| Правило | Значение подходит |
| --- | --- |
| `regex` | регулярному выражению правила |
| `include` | любое значение, содержащее значение правила |
| `type`, `number`, `integer`, `decimal`, `boolean` | любое непустое значение |
| любое другое или никакого | пример из контракта, в точности |

`PUT /mockserver/pact/import` принимает только Pact; `PUT /mockserver/import?format=pact` делает то же самое. Вызов
клиентов — `pactImport(json)` в Java и JavaScript, `pact_import(json)` в Python. Обратное, контракт, созданный из
ожиданий, описано на странице [Pact](../../../guide/pact.md).

## Переход с WireMock, Mountebank или Mockoon

Отправьте заглушки другого мок-сервера, и сервер их преобразует. В этих трёх форматах есть возможности без точного
соответствия здесь, поэтому ответ — объект с сохранёнными `expectations` и списком `warnings`: каждая конструкция,
которую не удалось преобразовать один к одному, названа там, а не отброшена молча.

```bash status=201
cat > wiremock-mappings.json <<'EOF'
{
  "mappings": [
    {
      "request": { "method": "GET", "urlPath": "/inventory/42" },
      "response": { "status": 200, "jsonBody": { "sku": "42", "inStock": 3 } }
    },
    {
      "request": { "method": "GET", "urlPathTemplate": "/inventory/{sku}" },
      "response": { "status": 200, "body": "item {{request.path.sku}} at {{now}}", "transformers": ["response-template"] }
    }
  ]
}
EOF
curl -s -X PUT http://localhost:1080/mockserver/import --data-binary @wiremock-mappings.json | jq '.warnings'
```

```text
[
  {
    "construct": "response.transformers.response-template",
    "detail": "the template uses [{{now}}], which has no MockServer Mustache equivalent; the response is served verbatim",
    "item": "stub[1]"
  }
]
```

Каждое предупреждение называет заглушку (`item`), возможность (`construct`) и что произошло (`detail`). Прочитайте их
после перехода и добавьте вручную то, чего не хватает.

### WireMock

Импорт принимает одну заглушку, экспорт `{"mappings": [...]}` (`GET /__admin/mappings` или содержимое каталога
`mappings/`) либо голый массив.

| WireMock | Становится |
| --- | --- |
| `method`, `url`, `urlPath`, `urlPathPattern`, `urlPattern` | метод; путь и параметры запроса; точный путь; путь по регулярному выражению |
| `urlPathTemplate` с `pathParameters` | параметр пути `/inventory/{sku}`; без записи в `pathParameters` подходит любой отдельный сегмент |
| `queryParameters`, `headers` с `equalTo`, `matches`, `contains`, `doesNotMatch` | шаблоны параметров запроса и заголовков |
| `bodyPatterns`: `equalToJson`, `matchesJsonPath`, `equalTo`, `contains`, `matches`, `binaryEqualTo` | шаблоны тела: JSON, JsonPath, точный, подстрока, регулярное выражение и двоичный |
| `bodyPatterns`: `equalToXml`; `matchesXPath` с `xPathNamespaces` и `equalTo` или `contains` | шаблон XML, игнорирующий пробелы, комментарии и порядок элементов; шаблон XPath |
| `status`, `headers`, `body`, `base64Body`, `jsonBody` | ответ |
| `bodyFileName` | тело из файла в `filesDirectory`, заданном при импорте |
| `fixedDelayMilliseconds`, `delayDistribution` (`fixed`, `uniform`, `lognormal`) | задержка или распределение задержки; логнормальное сохраняет медиану и 99-й процентиль |
| `chunkedDribbleDelay` | ответ по частям с паузой между частями |
| `transformers: ["response-template"]` | шаблон Mustache, если он использует только простые ссылки (ниже) |
| `fault`: `EMPTY_RESPONSE`; `MALFORMED_RESPONSE_CHUNK`, `RANDOM_DATA_THEN_CLOSE`; `CONNECTION_RESET_BY_PEER` | соединение закрывается без ответа; те же байты, затем закрытие (только закрытие, по HTTP/2); сброс TCP ([Создание ожиданий](../../../guide/error-actions.md)) |
| `proxyBaseUrl` | перенаправление на этот хост |
| `postServeActions`, веб-хуки `serveEventListeners` | [последействия](before-and-after-actions.md) с их задержкой |
| `scenarioName`, `requiredScenarioState`, `newScenarioState` | [сценарий](../../../guide/stateful-scenarios.md), начинающийся в `Started` |
| `priority` | `priority`, наоборот: у WireMock наивысший приоритет — `1` |

- **Шаблоны.** Заглушка с `response-template` становится шаблоном Mustache, когда каждое `{{...}}` в её теле и
  заголовках — одно из `request.method`, `request.path`, `request.body`, `request.query.<name>`,
  `request.headers.<name>` (с `.[n]` для следующего значения), `request.cookies.<name>`, `request.path.<name>` для
  заглушки с `urlPathTemplate` или `request.pathSegments.[n]` для точного пути. Помощники вроде `{{now}}`,
  `{{jsonPath ...}}` или `{{#if}}`, а также тройные скобки не преобразуются: тело отдаётся как написано, с
  предупреждением, перечисляющим, что переписать. Значение запроса, оканчивающееся обратной косой чертой, ломает
  отрендеренный ответ, и импорт предупреждает об этом для каждого шаблона, подставляющего значения запроса. Без
  трансформера `{{...}}` отдаётся как написано, так же как это делает WireMock.
- **Веб-хуки.** `{{originalRequest.method}}`, `{{originalRequest.headers.<name>}}`, `{{originalRequest.query.<name>}}`
  и `{{jsonPath originalRequest.body '$.a.b'}}` преобразуются; любая другая ссылка отправляется как написана, с
  предупреждением.
- **Файлы тел.** Передайте каталог `__files` WireMock так, как он лежит на машине, где работает сервер:
  `PUT /mockserver/import?format=wiremock&filesDirectory=/wiremock/__files`. Отсутствующий файл, а также имя или
  ссылка, ведущие за пределы каталога, дают предупреждение; без `filesDirectory` каждый `bodyFileName` даёт одно, а у
  заглушки нет тела. Импорт может отдавать любой файл этого каталога, который сервер умеет читать, поэтому защитите
  control plane ([Аутентификация control plane](control-plane-auth.md)), если до него добираются недоверенные клиенты.
  Чтобы отвечать на несопоставленные запросы `GET` и `HEAD` из `__files`, как это делает WireMock, запустите сервер с
  `staticFilesDirectory`, указывающим на него ([Конфигурация](configuration.md)).
- **Предупреждение, без преобразования:** шаблоны cookie и `basicAuthCredentials`, `multipartPatterns`, результирующий
  шаблон объекта `matchesJsonPath`, заполнители `equalToXml`, верхний предел `maxValue` логнормального распределения,
  собственные трансформеры и `transformerParameters`, слушатели событий обслуживания, кроме веб-хуков, `metadata`
  заглушки и `persistent` (используйте `persistExpectations`). Собственный трансформер или фильтр запросов может стать
  [расширением](../../../guide/extensions.md), которое применяется ко всем запросам, а не к выбранным заглушкам.

### Mountebank

Импорт принимает один imposter, конфигурацию `{"imposters": [...]}` или голый массив; импортируются только imposter-ы
`http` и `https`, остальные пропускаются с предупреждением.

- **Предикаты** `equals`, `deepEquals`, `contains`, `matches`, `exists`, `startsWith` и `endsWith` для `method`,
  `path`, `query`, `headers` и `body` превращаются в один шаблон запроса. Здесь они сравнивают с учётом регистра, и
  импорт предупреждает об этом.
- **Ответы:** `is` становится ответом, `proxy` — перенаправлением, `fault` — разорванным соединением
  (`CONNECTION_RESET_BY_PEER` — сброс TCP, остальные — закрытие). `_behaviors.wait` становится задержкой,
  `_behaviors.repeat` — числом повторов, а несколько ответов `is` — одним ожиданием, которое отвечает каждым по очереди.
- **Предупреждение, без преобразования:** предикаты `and`, `or` и `not`, `inject`, а также поведения `decorate`,
  `copy`, `lookup` и `shellTransform`.

### Mockoon

Импорт принимает экспорт окружения с его верхнеуровневым `routes`.

- `method` и `endpoint` маршрута становятся шаблоном; сегмент `:param` подходит любому отдельному сегменту.
- `statusCode`, `headers`, `body` и `latency` ответа становятся ответом. Его `rules` (по запросу, заголовку или телу)
  становятся шаблонами с приоритетами, сохраняющими порядок маршрута, так что ответ `default` ловит остальное. Режимы
  `SEQUENTIAL` и `RANDOM` превращаются в список ответов в этом режиме.
- **Предупреждение, без преобразования:** маршруты `crud`, правила по cookie или пути, операторы `null` и
  `empty_array`, правила, объединённые через `OR` (сохраняется первое), тела из файлов, data buckets и шаблонизация
  `{{...}}` (отдаётся как написано).

Insomnia — не тот формат, который читает импорт: экспортируйте из Insomnia как HAR и импортируйте его.

## Повторная загрузка записанного трафика

При включённом `persistRecordedRequestsToDisk` сервер дописывает каждый записанный обмен в архив NDJSON
([Инициализация ожиданий](initializing-expectations.md)). `format=recording` загружает такой архив обратно: обмены
снова становятся записанными запросами, которые можно получить и проверить, а не ожиданиями. Отправьте архив в теле:

```bash status=201,200
printf '%s\n' '{"httpRequest":{"method":"GET","path":"/inventory/42"},"httpResponse":{"statusCode":200,"body":"{\"sku\": \"42\", \"inStock\": 3}"}}' > recorded.ndjson
curl -i -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @recorded.ndjson
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

либо, с `source=disk` и без тела, пусть сервер прочитает собственный архив по `persistedRecordedRequestsPath`; без него
он отвечает `400`, называя путь, который искал.

- Строка, не являющаяся целым обменом, например последняя строка после сбоя, пропускается, а заголовок
  `x-mockserver-recorded-requests-skipped` считает такие строки. Пустой архив ничего не загружает.
- Повторно загруженные обмены не записываются обратно в архив, поэтому повторная загрузка его не увеличивает.
- Они записываются как перенаправленные, так что верификация по характеру обработки считает замоканный обмен
  перенаправленным.
- Формат никогда не угадывается: назовите его.

## Уберите секреты из импортированных ожиданий

Записанный трафик несёт учётные данные. Импорт маскирует их, прежде чем что-либо сохранить, значением
`***REDACTED***`:

- **Заголовки** вроде `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key` и `X-Auth-Token`
  сохраняют имя, а значение маскируется.
- **Поля JSON** вроде `password`, `secret`, `token`, `api_key`, `apiKey`, `access_token` и `refresh_token` в телах
  запросов и ответов.
- **Шаблоны тела:** поля внутри шаблонов JSON, точных, подстрок и двоичных маскируются; шаблон XML или другой, содержащий
  имя маскируемого поля, заменяется целиком. Замаскированный шаблон подходит только запросу, несущему маску, и импорт
  предупреждает об этом. Выражения XPath, JsonPath и регулярные выражения, а также точные шаблоны и шаблоны подстрок,
  которые начинаются с заключённой в кавычки строки или числа, за которыми следует ещё текст (`"api_key":"abc"`), не
  маскируются; импорт предупреждает о каждом, где названо маскируемое поле, чтобы вы могли это проверить.

| Параметр запроса | Эффект |
| --- | --- |
| `redactSensitiveData=false` | сохранять всё как есть, для файлов только с тестовыми учётными данными |
| `additionalRedactedHeaders=X-Tenant,X-Internal-Key` | маскировать и эти заголовки |
| `additionalRedactedBodyFields=clientSecret,privateKey` | маскировать и эти поля JSON |

Маскирование применяется ко всем форматам, включая записи.

## Как это работает

**Формат** — это параметр запроса `format`, если он задан, иначе он распознаётся по документу:

| В документе есть | Формат |
| --- | --- |
| `log.entries` | `har` |
| `info` и `item` | `postman` |
| верхнеуровневый массив `interactions` | `pact` |
| массив `mappings`, либо заглушка с `request.urlPath` или `urlPattern`, либо `response.fault` или `jsonBody` | `wiremock` |
| массив `imposters`, либо `protocol` и `stubs` | `mountebank` |
| верхнеуровневый массив `routes` | `mockoon` |
| — | `recording`, только если назван |

**Идентификаторы.** Идентификатор ожидания из HAR или Postman строится из формата и запроса, которому оно соответствует
(`har-f78611f95312` или `postman-get-item-da9ffcdb71e1` с именем запроса Postman). Повторный импорт того же файла
обновляет его ожидания на месте, в том числе когда изменились только ответы; другой файл добавляет свои и заменяет
лишь запись для в точности того же запроса. Запрос, который встречается в одном файле дважды, получает `-2`, `-3` и
так далее. Остальные форматы нумеруют записи (`wiremock-0`, `mountebank-0-0`, `mockoon-route-0-0`), кроме Pact,
который использует description.

**Время жизни.** У импортированных ожиданий неограниченные `times` и `timeToLive`. Изменить ожидание потом можно через
`PUT /mockserver/expectation` и его идентификатор.

**Ошибки.** Импорт отвечает `400` с сообщением при пустом теле, теле не в JSON, неопознаваемом формате
(`unable to auto-detect import format — use ?format=har, ...`), неизвестном ему `format`
(`unsupported import format: insomnia (supported formats: ...)`) или документе без структуры, которая нужна его
формату.

## Справочник

| Запрос | Ответ |
| --- | --- |
| `PUT /mockserver/import` | `201` с сохранёнными ожиданиями; для WireMock, Mountebank и Mockoon — `{"expectations": [...], "warnings": [...]}`; для записи — загруженные обмены |
| `PUT /mockserver/pact/import` | `201` с ожиданиями, сохранёнными из контракта Pact |

| Параметр запроса | Значения |
| --- | --- |
| `format` | `har`, `postman`, `pact`, `wiremock`, `mountebank`, `mockoon`, `recording` |
| `consolidate`, `parameterize` | `true`, чтобы слить повторяющиеся запросы HAR и превратить меняющиеся сегменты в параметры пути |
| `filesDirectory` | WireMock: каталог `__files` на машине сервера |
| `source` | `disk`: при `format=recording` читать собственный архив сервера |
| `redactSensitiveData`, `additionalRedactedHeaders`, `additionalRedactedBodyFields` | маскирование, выше |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| загружать импортированные ожидания при каждом запуске | [Инициализация ожиданий](initializing-expectations.md), с ответом `PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS`, сохранённым в файл |
| вместо этого записывать трафик настоящего сервиса через сервер | [Запись и воспроизведение](../../../guide/record-and-replay.md) |
| создавать ожидания из спецификации OpenAPI | [OpenAPI](../../../guide/openapi.md) |
| перенести набор тестов, а не только его заглушки | [Переход с MockServer](migrating.md) |
