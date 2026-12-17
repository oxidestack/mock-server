# Mocking message brokers with AsyncAPI

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/asyncapi.md) · [中文](../i18n/zh/guide/asyncapi.md) · [Español](../i18n/es/guide/asyncapi.md)
<!-- languages:end -->

When the code under test talks to Kafka, MQTT or RabbitMQ, mock-server can play the other side of the conversation
from an AsyncAPI document: it publishes example messages for each channel to a real broker, so a consumer has
something to read, and it subscribes to the channels and records what your code publishes, so a test can verify it.
The same document can also become plain HTTP expectations, one per channel, when no broker is involved.

```mermaid
sequenceDiagram
    accTitle: mock-server publishes to and records from a message broker for a test
    participant T as Your test
    participant M as mock-server
    participant B as Broker
    participant C as Code under test
    T->>M: PUT /mockserver/asyncapi (spec, brokerConfig)
    M->>B: publish an example to orders.created
    M->>B: subscribe to orders.created
    M-->>T: 201 Created
    B->>C: the example message
    C->>B: publish an order event
    B->>M: the order event, recorded
    T->>M: PUT /mockserver/asyncapi/verify
    M-->>T: 202 Accepted
```

You bring the broker: a Kafka cluster, an MQTT broker or RabbitMQ, usually started in a container next to the
server. mock-server connects to it as a client. The examples on this page follow the order events of a small online
shop: when a customer places an order, the order service publishes it on the channel `orders.created`, and the
warehouse service consumes it.

## Load a spec

Send the AsyncAPI document, 2.x or 3.x, in YAML or JSON, to `PUT /mockserver/asyncapi`. Without any broker settings
the server reads the document and reports what it found, which is a quick way to check a spec before wiring a broker:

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

One spec is loaded at a time: loading another replaces it and closes the connections of the one before. A document
that does not parse is answered `400` with the parser's message, and leaves no spec loaded.

## Publish example messages to a broker

To feed a consumer, wrap the spec in an object with a `brokerConfig` that names the broker. The server connects,
publishes one example message to every channel, and keeps the connection open. This loads the same spec against an
MQTT broker on `localhost:1883`:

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

These examples need a broker, so the page's example check does not run them. `spec` holds the document either as a
JSON object (the Java and REST API tabs) or as a string of YAML or JSON (the JavaScript and Python tabs read the
spec from [Load a spec](#load-a-spec), saved as `order-events.yaml`).
The answer now counts the connections:

```text
  "publishers" : 1,
  "subscribers" : 0
```

A consumer subscribed to `orders.created` receives the example:

```text
orders.created {"orderId":"order-7","sku":"42","quantity":2}
```

To publish again while the test runs, set `publishIntervalMillis`: the server then publishes every channel's
examples at that interval until the spec is replaced or the server is reset. Set `publishOnLoad` to `false` to
connect without publishing on load.

To use Kafka or RabbitMQ instead, name them in `brokerConfig`; a config may name several brokers, and the server
then publishes to each:

```json
{
  "kafkaBootstrapServers": "localhost:9092",
  "amqpUri": "amqp://guest:guest@localhost:5672",
  "mqttBrokerUrl": "tcp://localhost:1883"
}
```

When the server cannot connect, the load fails with `500 Internal Server Error`, the cause goes to the server's log
(`Failed to connect to MQTT broker: tcp://localhost:1883`), and no spec stays loaded. When it connects but a
publish fails, for example a RabbitMQ message that reaches no queue, the spec still loads and the answer carries the
failure under `validationIssues`, with the context `publish_on_load`.

## Record and verify what your code publishes

Set `"consume": true` in `brokerConfig` and the server also subscribes to every channel of the spec, keeping each
message that arrives: its payload, key and headers, the time it arrived, and whether it fits the channel's schema.

```json
{ "mqttBrokerUrl": "tcp://localhost:1883", "consume": true }
```

Then run the code under test. Here two order events stand in for it, published with the Mosquitto command-line
client; the first has a quantity the schema does not allow:

```bash nocheck
mosquitto_pub -t orders.created -m '{"orderId":"order-8","sku":"42","quantity":0}'
mosquitto_pub -t orders.created -m '{"orderId":"order-9","sku":"17","quantity":1}'
```

### Verify a message was published

`PUT /mockserver/asyncapi/verify` counts the recorded messages of a channel that fit the criteria you give. It
answers `202 Accepted` when the count is what you asked, and `406 Not Acceptable` with the reason as text when it is
not. This checks that exactly one order for product 42 was published:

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

The criteria, all optional but `channel`:

- `payloadSubstring` counts the messages whose payload contains the text.
- `payloadJsonPath` with `expectedValue` counts the messages whose JSON payload holds that value at that path. The
  path is field names joined by dots (`customer.address.city`); the value is compared as text, so a number is
  written as a string (`"quantity"` with `"2"`). A path without an `expectedValue` does not filter.
- `count` holds `atLeast`, `atMost` or `exactly`, each a whole number from 0; several are checked together. Without
  a `count` the check is `atLeast: 1`.

A failed verification says what it looked for and what it found:

```text
expected at least 1 message(s) matching channel 'orders.created' with payload containing 'order-10' but found 0
```

### Verify nothing was published

A count of zero checks that a message did not go out, for example that a cancelled checkout publishes no order:

```json
{ "channel": "orders.created", "payloadJsonPath": "orderId", "expectedValue": "order-10", "count": { "exactly": 0 } }
```

### Mistakes in a verification

The server refuses a verification it cannot read with `400 Bad Request` and a JSON `error` naming the problem,
rather than checking something other than what you meant. A count outside `count` is one such mistake:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/verify -d '{"channel": "orders.created", "atMost": 0}'
```

```text
{"error":"'atMost' must be inside \"count\", e.g. {\"channel\":\"orders\",\"count\":{\"atMost\":1}}"}
```

An unknown field, a body without `channel`, and a count that is not a whole number from 0 are refused the same way.

### What gets recorded

The server subscribes after it has published on load. Whether it records its own examples therefore depends on the
broker: the MQTT and RabbitMQ subscribers see only what arrives after they subscribe, so the load-time examples are
not recorded, while the Kafka subscriber, a new consumer group, reads each topic from its earliest offset and
records them, with anything else the topic already held. Examples published by `publishIntervalMillis` after the
subscription are recorded on every broker. Verify with criteria that tell your code's messages from the examples
(`payloadJsonPath` on a field the example does not share), or leave `consume` off the brokers you only feed.

Each channel keeps its last 1000 messages, dropping the oldest; the server property
[`asyncRecordedMessageMaxEntries`](configuration.md#maximum-recorded-messages-per-channel) changes the number.

## See what was recorded

`GET /mockserver/asyncapi` shows the loaded spec, its connections and every recorded message, each checked against
its channel's schema. After the two order events above:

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

A recorded message also carries `key` (Kafka) and `headers` when it has them. From Java, `asyncApiStatus()` returns
the same document as a string. The [dashboard](dashboard.md#async) shows it as the **Async** view.

## Serve channel examples over HTTP

When a test only needs the example payloads, with no broker at all, `PUT /mockserver/asyncapi/http` turns each
channel into an expectation: `GET` on a path made from the channel name, dots becoming slashes, answering `200` with
the channel's example as JSON. `channelPathPrefix` puts the paths under a prefix:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/http -d '{
  "spec": "asyncapi: 3.0.0\nchannels:\n  orders.created:\n    messages:\n      orderCreated:\n        payload:\n          type: object\n          properties:\n            orderId: { type: string }\n            quantity: { type: integer, minimum: 1 }\n            placedAt: { type: string, format: date-time }\n",
  "channelPathPrefix": "/events"
}'
```

The server answers `201 Created` with the expectations it created, and the example is one request away:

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

The body may also be the bare document, with no prefix. Two channels that would get the same path are told apart
with `/2`, `/3` and so on. A document with no channels, or one that does not parse, is answered `400` with a JSON
`error`. These are ordinary expectations, independent of the spec loaded with `PUT /mockserver/asyncapi`, and a reset
clears them as any other.

## How the example messages are made

For each message of a channel, the server takes the first example the document gives:

| AsyncAPI | Where examples are read |
| --- | --- |
| 2.x | the channel's `publish` operation, else its `subscribe` operation: `message.payload.example`, then `message.examples[].payload`; each variant of `message.oneOf` is a message of its own |
| 3.x | each message under `channels.<name>.messages`, a local `$ref` (`#/components/messages/orderCreated`) followed: `examples[].payload` |

A message without an example gets one built from its payload schema:

| Schema | Value |
| --- | --- |
| `default`, else the first of `enum`, else `const` | that value |
| `object` (or a schema with `properties`) | every property, built the same way |
| `array` | one item, or `minItems` items |
| `string` with `format` | `date-time` `2024-01-01T00:00:00Z`, `date` `2024-01-01`, `time` `00:00:00Z`, `email` `user@example.com`, `uri` or `url` `https://example.com`, `uuid` `00000000-0000-0000-0000-000000000000`, `ipv4` `127.0.0.1`, `ipv6` `::1` |
| `string` with `pattern` | `user@example.com` when the pattern holds `@`, `12345` when it holds `\d` or `^[0-9]` |
| other `string` | `"string"`, or `s` repeated `minLength` times when that is longer |
| `integer` | `minimum`, or one above `exclusiveMinimum`; else `0` |
| `number` | `minimum`, or `0.1` above `exclusiveMinimum`; else `0.0` |
| `boolean` | `false` |
| no `type` | `{}` |

A `$ref` inside a payload schema is not followed. A message with neither an example nor a schema is published as
`{}`.

### Schema checks

When a channel has a payload schema, the server checks its messages against it as JSON Schema (draft 7, or the draft
the schema's `$schema` names: 4, 6 or 2019-09):

- on load, the example it will publish, and each message's first example: a failure is listed under
  `validationIssues` in the answer, with the context `generated_example` or `first_message_example`, and the spec
  loads all the same;
- each recorded message: `schemaValid`, and `schemaErrors` when it is `false`, in the status.

## Brokers

### Kafka

- A channel is a topic; the server's producer creates it on first publish when the broker allows that.
- The message binding `bindings.kafka.key` sets the record key: a string or number, or a schema whose `const`,
  `example` or first `examples` entry is the key. Keyed records go to the partition the key hashes to.
- The subscriber joins the consumer group `kafkaGroupId` (default `mockserver-async-consumer`) and reads from the
  earliest offset.
- **Avro.** With `"kafkaValueFormat": "avro"` the server writes and reads values in the Confluent wire format (a magic
  byte and the schema id before the Avro data), and records consumed values decoded to JSON. With
  `kafkaSchemaRegistryUrl` it registers the schema on publish and looks schemas up by id on consume. Without a
  registry it uses `avroSchema`, sent inline, under the id `avroSchemaId` (default `1`); a consumed message with
  another id is recorded as raw text with a warning in the log, since Avro data decoded with the wrong schema would
  give wrong values without an error.
- **Security.** `kafkaSecurity` sets `securityProtocol` (`PLAINTEXT`, `SSL`, `SASL_PLAINTEXT`, `SASL_SSL`) and
  `saslMechanism` (`GSSAPI`, `PLAIN`, `SCRAM-SHA-256`, `SCRAM-SHA-512`, `OAUTHBEARER`). Any other field is refused
  with `400`. The SASL login and the key stores are not accepted over the control plane: they are set when the server
  starts ([Kafka SASL JAAS configuration](configuration.md#kafka-sasl-jaas-configuration),
  [Kafka TLS key and trust stores](configuration.md#kafka-tls-key-and-trust-stores)), and a SASL request, or an `SSL` one
  while a key store is set, must use the brokers set at start-up, by leaving out `kafkaBootstrapServers` or naming the
  same ones.

### MQTT

- A channel is a topic. The URL scheme is `tcp`, `ssl`, `ws` or `wss`.
- `mqttProtocolVersion` is `3` (MQTT 3.1.1, the default) or `5`. Only MQTT 5 carries message headers, as user
  properties, and records those it receives as `headers`.
- Messages are published at `mqttQos` (default `1`), unless the channel's `bindings.mqtt.qos` says otherwise;
  `bindings.mqtt.retain: true` publishes them retained.
- The client ids are `mqttClientId` with `-pub` and `-sub` appended; by default `mockserver-mqtt-pub` and
  `mockserver-mqtt-sub`.
- `mqttSecurity` holds `username` and `password`. Its `sslProperties` is refused with `400`, whatever the key: the key
  stores and trust stores of an `ssl://` or `wss://` broker are set when the server starts
  ([MQTT TLS key and trust stores](configuration.md#mqtt-tls-key-and-trust-stores)), and the other TLS settings come from
  the defaults of the runtime. While they are set, a broker URL that is not `tcp://` or `ws://` must be omitted or equal
  `asyncMqttBrokerUrl`.
- A verification's `channel` may be a topic filter: `orders/+` or `orders/#` counts the messages recorded on every
  topic it matches.
- A lost connection is not re-established: load the spec again.

### RabbitMQ (AMQP 0-9-1)

Where a channel's messages go and where they are read from follows the channel's `bindings.amqp`:

| Channel binding | Published to | Consumed from |
| --- | --- | --- |
| none | the default exchange, routing key = channel name | the queue named after the channel, declared durable |
| `is: queue` | the default exchange, routing key = `queue.name` (or the channel name), the queue declared | that queue, durable unless `queue.durable: false` |
| `is: routingKey`, with `exchange.name` | that exchange (declared with `exchange.type`, default `direct`, durable unless `exchange.durable: false`), routing key = `routingKey` or the channel name | a private queue the server declares and binds to the exchange with that key |
| `is: routingKey`, no exchange | the default exchange, routing key = `routingKey` or the channel name | the queue of that name |

- Publishes use publisher confirms and are `mandatory`, so a message that reaches no queue is reported as a failure
  instead of being dropped. This is RabbitMQ's extension of AMQP, and RabbitMQ is the broker the server is tested
  against.
- `amqps://` URIs use TLS with the server's default trust store, the host name checked.
- A lost connection is recovered every 5 seconds.

### Correlation ids

A message whose `correlationId` (inline, or a `$ref` to `#/components/correlationIds/...`) has a `location` gets a
fresh UUID at each publish:

- `$message.payload#/meta/correlationId` sets it in the payload at that JSON Pointer, creating the objects on the
  way: `{"orderId":"order-7","meta":{"correlationId":"020fc98e-a394-48ee-8ccf-263275c8ba23"}}`.
- `$message.header#/correlationId` sends it as a header of that name, on Kafka, RabbitMQ and MQTT 5.

## Reset and reload

`PUT /mockserver/reset` unloads the spec, stops publishing, closes every broker connection and drops the recorded
messages; so does stopping the server. A reset waits at most 5 seconds for the connections to close, so a slow broker
does not hold up a test's teardown; the rest close in the background. The next load, or a load that replaces a spec,
first waits up to 30 seconds for the old connections to finish closing, so that a new MQTT client never collides
with an old one using the same client id.

## Reference

### `brokerConfig`

| Field | Default | Meaning |
| --- | --- | --- |
| `kafkaBootstrapServers` | the `asyncKafkaBootstrapServers` property | Kafka brokers, `host:port[,host:port]` |
| `kafkaGroupId` | `mockserver-async-consumer` | The consumer group the subscriber joins |
| `kafkaValueFormat` | `json` | `json` or `avro` |
| `kafkaSchemaRegistryUrl` | none | Confluent Schema Registry, for `avro` |
| `avroSchema` | none | The Avro schema, a string or a JSON object, for `avro` without a registry |
| `avroSchemaId` | `1` | The schema id written and expected without a registry |
| `kafkaSecurity` | none | See [Kafka](#kafka) |
| `mqttBrokerUrl` | the `asyncMqttBrokerUrl` property | `tcp://`, `ssl://`, `ws://` or `wss://` URL |
| `mqttClientId` | none: the ids are `mockserver-mqtt-pub` and `mockserver-mqtt-sub` | Prefix of the client ids, `-pub` and `-sub` appended |
| `mqttQos` | `1` | `0`, `1` or `2` |
| `mqttProtocolVersion` | `3` | `3` (3.1.1) or `5` |
| `mqttSecurity` | none | See [MQTT](#mqtt) |
| `amqpUri` | the `asyncAmqpUri` property | `amqp://user:password@host:5672/vhost` or `amqps://…` |
| `publishOnLoad` | `true` | Publish every channel's examples when the spec loads |
| `publishIntervalMillis` | `0` (off) | Publish them again at this interval; a failed cycle is logged and the next one runs |
| `consume` | `false` | Subscribe to every channel and record what arrives |

The three broker addresses fall back to server properties set at start-up
([Async messaging configuration](configuration.md#async-messaging-configuration)) when the `brokerConfig` leaves them
out; a bare spec, with no wrapper, connects to no broker. An unsupported value (`mqttProtocolVersion: 4`,
`kafkaValueFormat: protobuf`) is answered `400`.

### Endpoints

| Request | Answer |
| --- | --- |
| `PUT /mockserver/asyncapi` | `201` and a summary of the spec and its connections; `400` for a document or config that cannot be used, with a JSON `error`; `500` when a broker cannot be reached |
| `GET /mockserver/asyncapi` | `200` and the status: spec, channels with `exampleCount`, connections, `recordedMessages`, `validationIssues`, and `lastPublishFailure` when a publish failed; `{"loaded": false, ...}` when no spec is loaded |
| `PUT /mockserver/asyncapi/verify` | `202` verified; `406` not, the reason as text; `400` for a verification it cannot read |
| `PUT /mockserver/asyncapi/http` | `201` and the created expectations; `400` with a JSON `error` |
| `PUT /mockserver/reset` | clears all of the above |

The Java client wraps the first three as `loadAsyncApi(String)`, `asyncApiStatus()` and `verifyAsyncMessage(String)`,
which throws an `AssertionError` on a `406`. The other clients send the requests as shown in their tabs.

### Verification

| Field | Meaning |
| --- | --- |
| `channel` | Required. The channel; for MQTT, also a topic filter |
| `payloadSubstring` | Count only payloads containing this text |
| `payloadJsonPath` | Dot-separated path into a JSON payload, used with `expectedValue` |
| `expectedValue` | The value at `payloadJsonPath`, as text |
| `count` | `atLeast`, `atMost`, `exactly`: whole numbers from 0; default `{"atLeast": 1}` |

### What is not read from a spec

- Security schemes: set broker credentials in `kafkaSecurity` and `mqttSecurity`.
- Kafka bindings other than the message key, such as partitions and topic configuration.
- A `$ref` inside a payload schema, and references to other files.
- Protobuf payloads: `kafkaValueFormat` is `json` or `avro`.

The broker mocking runs inside the server, driven over the control plane; there is no library of it to embed in a
test process.

## Where to go next

| To | Read |
| --- | --- |
| mock the HTTP APIs next to the brokers | [OpenAPI and WSDL](openapi.md), [GraphQL](graphql.md) |
| start the server and a broker for each test run | [Testcontainers](testcontainers.md) |
| set broker defaults and the recorded-message limit at start-up | [Async messaging configuration](configuration.md#async-messaging-configuration) |
| watch the spec and recorded messages live | [Dashboard](dashboard.md#async) |
