# Имитация брокеров сообщений через AsyncAPI

<!-- languages:begin -->
[English](../../../guide/asyncapi.md) · **Русский** · [中文](../../zh/guide/asyncapi.md) · [Español](../../es/guide/asyncapi.md)
<!-- languages:end -->
<!-- translation of docs/guide/asyncapi.md: ff27cc0ac8b8 -->

Когда тестируемый код работает с Kafka, MQTT или RabbitMQ, mock-server может сыграть другую сторону диалога по документу
AsyncAPI: он публикует примеры сообщений для каждого канала в настоящий брокер, чтобы потребителю было что читать, и
подписывается на каналы и записывает то, что публикует ваш код, чтобы тест мог это проверить. Тот же документ может
также стать обычными HTTP-ожиданиями, по одному на канал, если брокер не участвует.

```mermaid
sequenceDiagram
    accTitle: mock-server публикует в брокер сообщений и записывает из него для теста
    participant T as Ваш тест
    participant M as mock-server
    participant B as Брокер
    participant C as Тестируемый код
    T->>M: PUT /mockserver/asyncapi (spec, brokerConfig)
    M->>B: публикует пример в orders.created
    M->>B: подписывается на orders.created
    M-->>T: 201 Created
    B->>C: пример сообщения
    C->>B: публикует событие заказа
    B->>M: событие заказа, записано
    T->>M: PUT /mockserver/asyncapi/verify
    M-->>T: 202 Accepted
```

Брокер приносите вы: кластер Kafka, брокер MQTT или RabbitMQ, обычно запущенный в контейнере рядом с сервером.
mock-server подключается к нему как клиент. Примеры на этой странице строятся на событиях заказов небольшого
интернет-магазина: когда покупатель оформляет заказ, сервис заказов публикует его в канал `orders.created`, а сервис
склада его потребляет.

## Загрузка спецификации

Отправьте документ AsyncAPI, 2.x или 3.x, в YAML или JSON, на `PUT /mockserver/asyncapi`. Без настроек брокера сервер
читает документ и сообщает, что нашёл; это быстрый способ проверить спецификацию, прежде чем подключать брокер:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/asyncapi --data-raw '
asyncapi: 3.0.0
info:
  title: Order events
  version: 1.0.0
channels:
  orders.created:
    messages:
      orderCreated:
        payload:
          type: object
          required: [orderId, sku, quantity]
          properties:
            orderId: { type: string }
            sku: { type: string }
            quantity: { type: integer, minimum: 1 }
        examples:
          - payload: { orderId: order-7, sku: "42", quantity: 2 }
'
```

```text
{
  "loaded" : true,
  "specTitle" : "Order events",
  "specVersion" : "3.0.0",
  "channelCount" : 1,
  "channels" : [ {
    "name" : "orders.created",
    "hasSchema" : true
  } ],
  "publishers" : 0,
  "subscribers" : 0
}
```

Одновременно загружена одна спецификация: загрузка другой заменяет её и закрывает соединения предыдущей. На документ,
который не разбирается, отвечают `400` с сообщением разборщика, и никакая спецификация не остаётся загруженной.

## Публикация примеров сообщений в брокер

Чтобы кормить потребителя, оберните спецификацию в объект с `brokerConfig`, называющим брокер. Сервер подключается,
публикует по одному примеру сообщения в каждый канал и держит соединение открытым. Этот запрос загружает ту же
спецификацию для брокера MQTT на `localhost:1883`:

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

// returns the server's answer, the summary shown above
String loaded = mockServer.loadAsyncApi("""
    {
      "spec": {
        "asyncapi": "3.0.0",
        "info": { "title": "Order events", "version": "1.0.0" },
        "channels": {
          "orders.created": {
            "messages": {
              "orderCreated": {
                "payload": {
                  "type": "object",
                  "required": ["orderId", "sku", "quantity"],
                  "properties": {
                    "orderId": { "type": "string" },
                    "sku": { "type": "string" },
                    "quantity": { "type": "integer", "minimum": 1 }
                  }
                },
                "examples": [ { "payload": { "orderId": "order-7", "sku": "42", "quantity": 2 } } ]
              }
            }
          }
        }
      },
      "brokerConfig": { "mqttBrokerUrl": "tcp://localhost:1883" }
    }
    """);
```

**JavaScript**

```javascript
const fs = require('node:fs');

const response = await fetch('http://localhost:1080/mockserver/asyncapi', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    spec: fs.readFileSync('order-events.yaml', 'utf8'),
    brokerConfig: { mqttBrokerUrl: 'tcp://localhost:1883' },
  }),
});
console.log(response.status, await response.json());
```

**Python**

```python
import json
import urllib.request

with open("order-events.yaml") as spec:
    body = {"spec": spec.read(), "brokerConfig": {"mqttBrokerUrl": "tcp://localhost:1883"}}

request = urllib.request.Request(
    "http://localhost:1080/mockserver/asyncapi",
    data=json.dumps(body).encode(),
    headers={"Content-Type": "application/json"},
    method="PUT",
)
with urllib.request.urlopen(request) as response:
    print(response.status, json.load(response))
```

**REST API**

```bash nocheck
curl -i -X PUT http://localhost:1080/mockserver/asyncapi -d '{
  "spec": {
    "asyncapi": "3.0.0",
    "info": { "title": "Order events", "version": "1.0.0" },
    "channels": {
      "orders.created": {
        "messages": {
          "orderCreated": {
            "payload": {
              "type": "object",
              "required": ["orderId", "sku", "quantity"],
              "properties": {
                "orderId": { "type": "string" },
                "sku": { "type": "string" },
                "quantity": { "type": "integer", "minimum": 1 }
              }
            },
            "examples": [ { "payload": { "orderId": "order-7", "sku": "42", "quantity": 2 } } ]
          }
        }
      }
    }
  },
  "brokerConfig": { "mqttBrokerUrl": "tcp://localhost:1883" }
}'
```

<!-- /tabs -->

Этим примерам нужен брокер, поэтому проверка примеров страницы их не запускает. `spec` содержит документ либо как
JSON-объект (вкладки Java и REST API), либо как строку YAML или JSON (вкладки JavaScript и Python читают спецификацию из
раздела [Загрузка спецификации](#загрузка-спецификации), сохранённую как `order-events.yaml`).
Теперь ответ считает соединения:

```text
  "publishers" : 1,
  "subscribers" : 0
```

Потребитель, подписанный на `orders.created`, получает пример:

```text
orders.created {"orderId":"order-7","sku":"42","quantity":2}
```

Чтобы публиковать снова, пока идёт тест, задайте `publishIntervalMillis`: тогда сервер публикует примеры каждого канала с
этим интервалом, пока спецификацию не заменят или сервер не сбросят. Задайте `publishOnLoad` равным `false`, чтобы
подключиться без публикации при загрузке.

Чтобы использовать вместо этого Kafka или RabbitMQ, назовите их в `brokerConfig`; конфигурация может называть несколько
брокеров, и тогда сервер публикует в каждый:

```json
{
  "kafkaBootstrapServers": "localhost:9092",
  "amqpUri": "amqp://guest:guest@localhost:5672",
  "mqttBrokerUrl": "tcp://localhost:1883"
}
```

Когда сервер не может подключиться, загрузка завершается `500 Internal Server Error`, причина попадает в журнал сервера
(`Failed to connect to MQTT broker: tcp://localhost:1883`), и никакая спецификация не остаётся загруженной. Когда
подключение удалось, но публикация не удалась, например сообщение RabbitMQ, не попавшее ни в одну очередь,
спецификация всё равно загружается, а ответ несёт сбой в `validationIssues` с контекстом `publish_on_load`.

## Запись и проверка того, что публикует ваш код

Задайте `"consume": true` в `brokerConfig`, и сервер подпишется также на каждый канал спецификации и сохранит каждое
пришедшее сообщение: его полезную нагрузку, ключ и заголовки, время прихода и соответствие схеме канала.

```json
{ "mqttBrokerUrl": "tcp://localhost:1883", "consume": true }
```

Затем запустите тестируемый код. Здесь его заменяют два события заказа, опубликованные клиентом командной строки
Mosquitto; в первом количество, которое схема не допускает:

```bash nocheck
mosquitto_pub -t orders.created -m '{"orderId":"order-8","sku":"42","quantity":0}'
mosquitto_pub -t orders.created -m '{"orderId":"order-9","sku":"17","quantity":1}'
```

### Проверка, что сообщение опубликовано

`PUT /mockserver/asyncapi/verify` считает записанные сообщения канала, подходящие под заданные критерии. Он отвечает
`202 Accepted`, когда число такое, как вы просили, и `406 Not Acceptable` с причиной текстом, когда нет. Этот запрос
проверяет, что опубликован ровно один заказ на товар 42:

<!-- tabs -->

**Java**

```java
// throws an AssertionError holding the reason when the verification fails
mockServer.verifyAsyncMessage("""
    {
      "channel": "orders.created",
      "payloadJsonPath": "sku",
      "expectedValue": "42",
      "count": { "exactly": 1 }
    }
    """);
```

**JavaScript**

```javascript
const verification = await fetch('http://localhost:1080/mockserver/asyncapi/verify', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    channel: 'orders.created',
    payloadJsonPath: 'sku',
    expectedValue: '42',
    count: { exactly: 1 },
  }),
});
if (verification.status !== 202) {
  throw new Error(await verification.text());
}
```

**Python**

```python
import urllib.error

verification = {
    "channel": "orders.created",
    "payloadJsonPath": "sku",
    "expectedValue": "42",
    "count": {"exactly": 1},
}
request = urllib.request.Request(
    "http://localhost:1080/mockserver/asyncapi/verify",
    data=json.dumps(verification).encode(),
    headers={"Content-Type": "application/json"},
    method="PUT",
)
try:
    urllib.request.urlopen(request)  # 202: verified
except urllib.error.HTTPError as failure:  # 406: the reason is the body
    raise AssertionError(failure.read().decode())
```

**REST API**

```bash nocheck
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/verify -d '{
  "channel": "orders.created",
  "payloadJsonPath": "sku",
  "expectedValue": "42",
  "count": { "exactly": 1 }
}'
```

<!-- /tabs -->

Критерии, все необязательные, кроме `channel`:

- `payloadSubstring` считает сообщения, полезная нагрузка которых содержит текст.
- `payloadJsonPath` с `expectedValue` считает сообщения, JSON-нагрузка которых содержит это значение по этому пути. Путь —
  имена полей через точки (`customer.address.city`); значение сравнивается как текст, поэтому число записывается строкой
  (`"quantity"` со значением `"2"`). Путь без `expectedValue` не фильтрует.
- `count` содержит `atLeast`, `atMost` или `exactly`, каждое — целое число от 0; несколько проверяются вместе. Без
  `count` проверка — `atLeast: 1`.

Неудавшаяся проверка сообщает, что она искала и что нашла:

```text
expected at least 1 message(s) matching channel 'orders.created' with payload containing 'order-10' but found 0
```

### Проверка, что ничего не опубликовано

Счёт, равный нулю, проверяет, что сообщение не ушло, например что отменённое оформление заказа не публикует заказ:

```json
{ "channel": "orders.created", "payloadJsonPath": "orderId", "expectedValue": "order-10", "count": { "exactly": 0 } }
```

### Ошибки в проверке

Сервер отклоняет проверку, которую не может прочитать, ответом `400 Bad Request` и JSON-полем `error`, называющим
проблему, вместо того чтобы проверять не то, что вы имели в виду. Одна из таких ошибок — счётчик вне `count`:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/verify -d '{"channel": "orders.created", "atMost": 0}'
```

```text
{"error":"'atMost' must be inside \"count\", e.g. {\"channel\":\"orders\",\"count\":{\"atMost\":1}}"}
```

Неизвестное поле, тело без `channel` и счётчик, не являющийся целым числом от 0, отклоняются так же.

### Что записывается

Сервер подписывается после того, как опубликовал при загрузке. Поэтому записывает ли он собственные примеры, зависит от
брокера: подписчики MQTT и RabbitMQ видят только то, что приходит после подписки, так что примеры времени загрузки не
записываются, а подписчик Kafka, новая группа потребителей, читает каждый топик с самого раннего смещения и записывает
их вместе со всем остальным, что в топике уже было. Примеры, опубликованные `publishIntervalMillis` после подписки,
записываются на каждом брокере. Проверяйте с критериями, отличающими сообщения вашего кода от примеров
(`payloadJsonPath` по полю, которого в примере нет), или не включайте `consume` для брокеров, которые вы только
кормите.

Каждый канал хранит последние 1000 сообщений, отбрасывая самые старые; число меняет свойство сервера
[`asyncRecordedMessageMaxEntries`](configuration.md).

## Просмотр записанного

`GET /mockserver/asyncapi` показывает загруженную спецификацию, её соединения и каждое записанное сообщение, проверенное
по схеме его канала. После двух событий заказа выше:

```bash
curl -i http://localhost:1080/mockserver/asyncapi
```

```text
{
  "loaded" : true,
  "specTitle" : "Order events",
  "specVersion" : "3.0.0",
  "channels" : [ {
    "name" : "orders.created",
    "hasSchema" : true,
    "exampleCount" : 1
  } ],
  "publishers" : 1,
  "subscribers" : 1,
  "recordedMessages" : [ {
    "channel" : "orders.created",
    "payload" : "{\"orderId\":\"order-8\",\"sku\":\"42\",\"quantity\":0}",
    "timestamp" : "2026-12-01T22:05:47.471320Z",
    "schemaValid" : false,
    "schemaErrors" : "1 error:\n - $.quantity: must have a minimum value of 1"
  }, {
    "channel" : "orders.created",
    "payload" : "{\"orderId\":\"order-9\",\"sku\":\"17\",\"quantity\":1}",
    "timestamp" : "2026-12-01T22:05:48.394647Z",
    "schemaValid" : true
  } ]
}
```

Записанное сообщение несёт также `key` (Kafka) и `headers`, если они есть. Из Java `asyncApiStatus()` возвращает тот же
документ строкой. [Панель](../../../guide/dashboard.md) показывает его как вид **Async**.

## Отдача примеров каналов по HTTP

Когда тесту нужны только примеры полезной нагрузки, без брокера вовсе, `PUT /mockserver/asyncapi/http` превращает каждый
канал в ожидание: `GET` по пути, составленному из имени канала, где точки становятся косыми чертами, с ответом `200` и
примером канала в виде JSON. `channelPathPrefix` помещает пути под префикс:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/http -d '{
  "spec": "asyncapi: 3.0.0\nchannels:\n  orders.created:\n    messages:\n      orderCreated:\n        payload:\n          type: object\n          properties:\n            orderId: { type: string }\n            quantity: { type: integer, minimum: 1 }\n            placedAt: { type: string, format: date-time }\n",
  "channelPathPrefix": "/events"
}'
```

Сервер отвечает `201 Created` вместе с созданными ожиданиями, и пример доступен одним запросом:

```bash
curl -i http://localhost:1080/events/orders/created
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-type: application/json
content-length: 67

{"orderId":"string","quantity":1,"placedAt":"2024-01-01T00:00:00Z"}
```

Тело может быть и самим документом, без префикса. Два канала, получившие бы один и тот же путь, различаются суффиксами
`/2`, `/3` и так далее. На документ без каналов или не разбирающийся отвечают `400` с JSON-полем `error`. Это обычные
ожидания, не зависящие от спецификации, загруженной через `PUT /mockserver/asyncapi`, и сброс очищает их, как и любые
другие.

## Как создаются примеры сообщений

Для каждого сообщения канала сервер берёт первый пример, который даёт документ:

| AsyncAPI | Откуда читаются примеры |
| --- | --- |
| 2.x | операция `publish` канала, иначе его операция `subscribe`: `message.payload.example`, затем `message.examples[].payload`; каждый вариант `message.oneOf` — отдельное сообщение |
| 3.x | каждое сообщение в `channels.<name>.messages`, с переходом по локальному `$ref` (`#/components/messages/orderCreated`): `examples[].payload` |

Сообщению без примера пример строится по схеме его полезной нагрузки:

| Схема | Значение |
| --- | --- |
| `default`, иначе первое из `enum`, иначе `const` | это значение |
| `object` (или схема со `properties`) | каждое свойство, построенное так же |
| `array` | один элемент или `minItems` элементов |
| `string` с `format` | `date-time` `2024-01-01T00:00:00Z`, `date` `2024-01-01`, `time` `00:00:00Z`, `email` `user@example.com`, `uri` или `url` `https://example.com`, `uuid` `00000000-0000-0000-0000-000000000000`, `ipv4` `127.0.0.1`, `ipv6` `::1` |
| `string` с `pattern` | `user@example.com`, если шаблон содержит `@`, `12345`, если содержит `\d` или `^[0-9]` |
| прочая `string` | `"string"` или `s`, повторённое `minLength` раз, если это длиннее |
| `integer` | `minimum` или на единицу больше `exclusiveMinimum`; иначе `0` |
| `number` | `minimum` или `0.1` сверх `exclusiveMinimum`; иначе `0.0` |
| `boolean` | `false` |
| без `type` | `{}` |

`$ref` внутри схемы полезной нагрузки не разворачивается. Сообщение без примера и без схемы публикуется как `{}`.

### Проверки по схеме

Когда у канала есть схема полезной нагрузки, сервер проверяет его сообщения по ней как по JSON Schema (draft 7 или тому
draft, который называет `$schema` схемы: 4, 6 или 2019-09):

- при загрузке — пример, который он опубликует, и первый пример каждого сообщения: сбой перечисляется в
  `validationIssues` в ответе с контекстом `generated_example` или `first_message_example`, а спецификация всё равно
  загружается;
- каждое записанное сообщение: `schemaValid`, а при `false` ещё и `schemaErrors`, в статусе.

## Брокеры

### Kafka

- Канал — это топик; продюсер сервера создаёт его при первой публикации, если брокер это позволяет.
- Привязка сообщения `bindings.kafka.key` задаёт ключ записи: строка или число, либо схема, у которой ключом служит
  `const`, `example` или первая запись `examples`. Записи с ключом попадают в раздел, на который хешируется ключ.
- Подписчик входит в группу потребителей `kafkaGroupId` (по умолчанию `mockserver-async-consumer`) и читает с самого
  раннего смещения.
- **Avro.** При `"kafkaValueFormat": "avro"` сервер пишет и читает значения в формате Confluent wire (магический байт и
  идентификатор схемы перед данными Avro) и записывает потреблённые значения, декодированными в JSON. С
  `kafkaSchemaRegistryUrl` он регистрирует схему при публикации и ищет схемы по идентификатору при потреблении. Без
  реестра он использует `avroSchema`, переданную в запросе, под идентификатором `avroSchemaId` (по умолчанию `1`);
  потреблённое сообщение с другим идентификатором записывается как сырой текст с предупреждением в журнале, поскольку
  данные Avro, декодированные не той схемой, дали бы неверные значения без ошибки.
- **Безопасность.** `kafkaSecurity` задаёт `securityProtocol` (`PLAINTEXT`, `SSL`, `SASL_PLAINTEXT`, `SASL_SSL`),
  `saslMechanism` (`GSSAPI`, `PLAIN`, `SCRAM-SHA-256`, `SCRAM-SHA-512`, `OAUTHBEARER`) и хранилища ключей:
  `sslTruststoreLocation`, `sslTruststorePassword`, `sslKeystoreLocation`, `sslKeystorePassword`, `sslKeyPassword`.
  Любое другое поле отклоняется с `400`. Вход SASL через control plane не принимается: он задаётся при запуске сервера
  ([Конфигурация Kafka SASL JAAS](configuration.md)), а запрос SASL должен использовать брокеры, заданные при запуске,
  опуская `kafkaBootstrapServers` или называя те же.

### MQTT

- Канал — это топик. Схема URL — `tcp`, `ssl`, `ws` или `wss`.
- `mqttProtocolVersion` — `3` (MQTT 3.1.1, по умолчанию) или `5`. Только MQTT 5 передаёт заголовки сообщений как
  пользовательские свойства и записывает полученные как `headers`.
- Сообщения публикуются с `mqttQos` (по умолчанию `1`), если `bindings.mqtt.qos` канала не говорит иначе;
  `bindings.mqtt.retain: true` публикует их как сохраняемые (retained).
- Идентификаторы клиентов — `mqttClientId` с добавленными `-pub` и `-sub`; по умолчанию `mockserver-mqtt-pub` и
  `mockserver-mqtt-sub`.
- `mqttSecurity` содержит `username`, `password` и `sslProperties` — словарь настроек TLS, ключи которого — это
  `com.ibm.ssl.` и далее `protocol`, `keyStore`, `keyStorePassword`, `keyStoreType`, `trustStore`,
  `trustStorePassword`, `trustStoreType`, `enabledCipherSuites`, `clientAuthentication` и подобные
  (`{"com.ibm.ssl.trustStore": "/certs/broker.jks", "com.ibm.ssl.trustStorePassword": "changeit"}`). Любой другой ключ
  приводит к сбою загрузки.
- `channel` в проверке может быть фильтром топиков: `orders/+` или `orders/#` считает сообщения, записанные во всех
  подходящих топиках.
- Потерянное соединение не восстанавливается: загрузите спецификацию снова.

### RabbitMQ (AMQP 0-9-1)

Куда идут сообщения канала и откуда они читаются, определяет `bindings.amqp` канала:

| Привязка канала | Публикуется в | Потребляется из |
| --- | --- | --- |
| нет | обменник по умолчанию, ключ маршрутизации = имя канала | очередь с именем канала, объявленная долговечной |
| `is: queue` | обменник по умолчанию, ключ маршрутизации = `queue.name` (или имя канала), очередь объявлена | эта очередь, долговечная, если не `queue.durable: false` |
| `is: routingKey` с `exchange.name` | этот обменник (объявляется с `exchange.type`, по умолчанию `direct`, долговечный, если не `exchange.durable: false`), ключ маршрутизации = `routingKey` или имя канала | частная очередь, которую сервер объявляет и привязывает к обменнику с этим ключом |
| `is: routingKey` без обменника | обменник по умолчанию, ключ маршрутизации = `routingKey` или имя канала | очередь с этим именем |

- Публикации используют подтверждения издателя (publisher confirms) и `mandatory`, поэтому сообщение, не попавшее ни в
  одну очередь, сообщается как сбой, а не отбрасывается. Это расширение RabbitMQ к AMQP, и RabbitMQ — брокер, с которым
  тестируется сервер.
- URI `amqps://` используют TLS с хранилищем доверия сервера по умолчанию, имя хоста проверяется.
- Потерянное соединение восстанавливается каждые 5 секунд.

### Идентификаторы корреляции

Сообщение, у которого `correlationId` (встроенный или `$ref` на `#/components/correlationIds/...`) имеет `location`,
получает новый UUID при каждой публикации:

- `$message.payload#/meta/correlationId` помещает его в полезную нагрузку по этому JSON Pointer, создавая объекты по
  пути: `{"orderId":"order-7","meta":{"correlationId":"020fc98e-a394-48ee-8ccf-263275c8ba23"}}`.
- `$message.header#/correlationId` отправляет его заголовком с этим именем в Kafka, RabbitMQ и MQTT 5.

## Сброс и перезагрузка

`PUT /mockserver/reset` выгружает спецификацию, прекращает публикацию, закрывает все соединения с брокерами и удаляет
записанные сообщения; то же делает остановка сервера. Сброс ждёт закрытия соединений не более 5 секунд, чтобы медленный
брокер не задерживал завершение теста; остальные закрываются в фоне. Следующая загрузка или загрузка, заменяющая
спецификацию, сначала ждёт до 30 секунд, пока старые соединения закроются, чтобы новый клиент MQTT никогда не сталкивался
со старым с тем же идентификатором клиента.

## Справочник

### `brokerConfig`

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `kafkaBootstrapServers` | свойство `asyncKafkaBootstrapServers` | Брокеры Kafka, `host:port[,host:port]` |
| `kafkaGroupId` | `mockserver-async-consumer` | Группа потребителей, в которую входит подписчик |
| `kafkaValueFormat` | `json` | `json` или `avro` |
| `kafkaSchemaRegistryUrl` | нет | Confluent Schema Registry, для `avro` |
| `avroSchema` | нет | Схема Avro, строка или JSON-объект, для `avro` без реестра |
| `avroSchemaId` | `1` | Идентификатор схемы, записываемый и ожидаемый без реестра |
| `kafkaSecurity` | нет | См. [Kafka](#kafka) |
| `mqttBrokerUrl` | свойство `asyncMqttBrokerUrl` | URL `tcp://`, `ssl://`, `ws://` или `wss://` |
| `mqttClientId` | нет: идентификаторы — `mockserver-mqtt-pub` и `mockserver-mqtt-sub` | Префикс идентификаторов клиентов, к которому добавляются `-pub` и `-sub` |
| `mqttQos` | `1` | `0`, `1` или `2` |
| `mqttProtocolVersion` | `3` | `3` (3.1.1) или `5` |
| `mqttSecurity` | нет | См. [MQTT](#mqtt) |
| `amqpUri` | свойство `asyncAmqpUri` | `amqp://user:password@host:5672/vhost` или `amqps://…` |
| `publishOnLoad` | `true` | Публиковать примеры каждого канала при загрузке спецификации |
| `publishIntervalMillis` | `0` (выключено) | Публиковать их снова с этим интервалом; неудавшийся цикл записывается в журнал, и следующий выполняется |
| `consume` | `false` | Подписаться на каждый канал и записывать приходящее |

Три адреса брокеров, если `brokerConfig` их не задаёт, берутся из свойств сервера, заданных при запуске
([Конфигурация асинхронных сообщений](configuration.md)); голая спецификация без обёртки не подключается ни к одному
брокеру. Неподдерживаемое значение (`mqttProtocolVersion: 4`, `kafkaValueFormat: protobuf`) получает ответ `400`.

### Эндпоинты

| Запрос | Ответ |
| --- | --- |
| `PUT /mockserver/asyncapi` | `201` и сводка по спецификации и её соединениям; `400` для документа или конфигурации, которые нельзя использовать, с JSON-полем `error`; `500`, когда до брокера не достучаться |
| `GET /mockserver/asyncapi` | `200` и статус: спецификация, каналы с `exampleCount`, соединения, `recordedMessages`, `validationIssues` и `lastPublishFailure`, когда публикация не удалась; `{"loaded": false, ...}`, когда спецификация не загружена |
| `PUT /mockserver/asyncapi/verify` | `202` проверено; `406` нет, причина текстом; `400` для проверки, которую нельзя прочитать |
| `PUT /mockserver/asyncapi/http` | `201` и созданные ожидания; `400` с JSON-полем `error` |
| `PUT /mockserver/reset` | очищает всё перечисленное выше |

Клиент Java оборачивает первые три как `loadAsyncApi(String)`, `asyncApiStatus()` и `verifyAsyncMessage(String)`, который
выбрасывает `AssertionError` при `406`. Остальные клиенты отправляют запросы так, как показано на их вкладках.

### Проверка

| Поле | Значение |
| --- | --- |
| `channel` | Обязательно. Канал; для MQTT также фильтр топиков |
| `payloadSubstring` | Считать только нагрузки, содержащие этот текст |
| `payloadJsonPath` | Путь через точки в JSON-нагрузке, используется с `expectedValue` |
| `expectedValue` | Значение по `payloadJsonPath`, текстом |
| `count` | `atLeast`, `atMost`, `exactly`: целые числа от 0; по умолчанию `{"atLeast": 1}` |

### Что не читается из спецификации

- Схемы безопасности: учётные данные брокера задайте в `kafkaSecurity` и `mqttSecurity`.
- Привязки Kafka, кроме ключа сообщения, например разделы и конфигурация топика.
- `$ref` внутри схемы полезной нагрузки и ссылки на другие файлы.
- Нагрузки Protobuf: `kafkaValueFormat` — `json` или `avro`.

Имитация брокеров работает внутри сервера и управляется через control plane; библиотеки для встраивания в процесс теста
нет.

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| имитировать HTTP API рядом с брокерами | [OpenAPI и WSDL](../../../guide/openapi.md), [GraphQL](../../../guide/graphql.md) |
| запускать сервер и брокер для каждого прогона тестов | [Testcontainers](../../../guide/testcontainers.md) |
| задать значения брокеров по умолчанию и предел записанных сообщений при запуске | [Конфигурация асинхронных сообщений](configuration.md) |
| наблюдать спецификацию и записанные сообщения вживую | [Панель](../../../guide/dashboard.md) |
