# 使用 AsyncAPI 模拟消息代理

<!-- languages:begin -->
[English](../../../guide/asyncapi.md) · [Русский](../../ru/guide/asyncapi.md) · **中文** · [Español](../../es/guide/asyncapi.md)
<!-- languages:end -->
<!-- translation of docs/guide/asyncapi.md: ff27cc0ac8b8 -->

当被测代码与 Kafka、MQTT 或 RabbitMQ 通信时，mock-server 可以依据 AsyncAPI 文档扮演对话的另一方：它把每个通道的示例消息发布到真实的代理（broker），让消费者有东西可读；
它还订阅这些通道并记录你的代码发布的内容，让测试可以对其进行验证。在不涉及代理的情况下，同一份文档也可以变成普通的 HTTP 期望，每个通道一个。

```mermaid
sequenceDiagram
    accTitle: mock-server 为测试向消息代理发布消息并从中记录消息
    participant T as 你的测试
    participant M as mock-server
    participant B as 代理
    participant C as 被测代码
    T->>M: PUT /mockserver/asyncapi (spec, brokerConfig)
    M->>B: 向 orders.created 发布一个示例
    M->>B: 订阅 orders.created
    M-->>T: 201 Created
    B->>C: 示例消息
    C->>B: 发布订单事件
    B->>M: 订单事件，已记录
    T->>M: PUT /mockserver/asyncapi/verify
    M-->>T: 202 Accepted
```

代理需要你自己准备：Kafka 集群、MQTT 代理或 RabbitMQ，通常在服务器旁的容器中启动。mock-server 作为客户端连接它。本页的示例以一家小型网店的订单事件为背景：
顾客下单时，订单服务把订单发布到通道 `orders.created`，仓库服务消费它。

## 加载规范

把 AsyncAPI 文档（2.x 或 3.x，YAML 或 JSON）发送到 `PUT /mockserver/asyncapi`。不带任何代理设置时，服务器会读取文档并报告它找到了什么，这是在接入代理之前快速检查规范的办法：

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

同一时间只加载一份规范：加载另一份会替换它，并关闭前一份的连接。无法解析的文档会得到 `400` 和解析器的消息，并且不会留下任何已加载的规范。

## 向代理发布示例消息

要给消费者提供数据，把规范包在一个对象里，并附上指明代理的 `brokerConfig`。服务器会连接代理，向每个通道发布一条示例消息，并保持连接打开。下面针对 `localhost:1883` 上的 MQTT 代理加载同一份规范：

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

这些示例需要代理，所以本页的示例检查不会运行它们。`spec` 既可以是 JSON 对象（Java 和 REST API 标签页），也可以是 YAML 或 JSON 字符串（JavaScript 和 Python 标签页读取[加载规范](#加载规范)中的规范，保存为
`order-events.yaml`）。现在应答中统计了连接数：

```text
  "publishers" : 1,
  "subscribers" : 0
```

订阅了 `orders.created` 的消费者会收到这个示例：

```text
orders.created {"orderId":"order-7","sku":"42","quantity":2}
```

要在测试运行期间再次发布，请设置 `publishIntervalMillis`：服务器随后按该间隔发布每个通道的示例，直到规范被替换或服务器被重置。把 `publishOnLoad` 设为 `false` 可以只连接而不在加载时发布。

要改用 Kafka 或 RabbitMQ，请在 `brokerConfig` 中指明它们；一个配置可以指明多个代理，服务器会向每个代理发布：

```json
{
  "kafkaBootstrapServers": "localhost:9092",
  "amqpUri": "amqp://guest:guest@localhost:5672",
  "mqttBrokerUrl": "tcp://localhost:1883"
}
```

服务器无法连接时，加载会以 `500 Internal Server Error` 失败，原因写入服务器日志（`Failed to connect to MQTT broker: tcp://localhost:1883`），并且不会留下任何已加载的规范。
如果连接成功但发布失败，例如某条 RabbitMQ 消息没有到达任何队列，规范仍会加载，应答会把失败记在 `validationIssues` 下，上下文为 `publish_on_load`。

## 记录并验证你的代码发布的内容

在 `brokerConfig` 中设置 `"consume": true`，服务器还会订阅规范的每个通道，并保留收到的每条消息：它的负载、键和头、到达时间，以及是否符合该通道的模式。

```json
{ "mqttBrokerUrl": "tcp://localhost:1883", "consume": true }
```

然后运行被测代码。这里用两个订单事件代替它，用 Mosquitto 命令行客户端发布；第一个的数量是模式不允许的：

```bash nocheck
mosquitto_pub -t orders.created -m '{"orderId":"order-8","sku":"42","quantity":0}'
mosquitto_pub -t orders.created -m '{"orderId":"order-9","sku":"17","quantity":1}'
```

### 验证消息已发布

`PUT /mockserver/asyncapi/verify` 统计某个通道中符合你所给条件的已记录消息。数量与要求相符时返回 `202 Accepted`，不相符时返回 `406 Not Acceptable`，原因以文本给出。下面检查商品 42 恰好发布了一个订单：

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

条件除 `channel` 外都是可选的：

- `payloadSubstring` 统计负载包含该文本的消息。
- `payloadJsonPath` 与 `expectedValue` 一起，统计 JSON 负载在该路径上取该值的消息。路径是用点连接的字段名（`customer.address.city`）；值按文本比较，所以数字要写成字符串（`"quantity"` 对应 `"2"`）。
  没有 `expectedValue` 的路径不起过滤作用。
- `count` 包含 `atLeast`、`atMost` 或 `exactly`，各为不小于 0 的整数；同时给出多个时一并检查。没有 `count` 时，检查等价于 `atLeast: 1`。

验证失败时会说明它找的是什么、找到了什么：

```text
expected at least 1 message(s) matching channel 'orders.created' with payload containing 'order-10' but found 0
```

### 验证没有发布过消息

计数为零可用来检查某条消息没有发出，例如已取消的结账不会发布订单：

```json
{ "channel": "orders.created", "payloadJsonPath": "orderId", "expectedValue": "order-10", "count": { "exactly": 0 } }
```

### 验证中的错误

对于无法读取的验证，服务器会以 `400 Bad Request` 拒绝，并给出指明问题的 JSON `error`，而不是去检查与你本意不同的内容。写在 `count` 之外的计数就是这样一种错误：

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/verify -d '{"channel": "orders.created", "atMost": 0}'
```

```text
{"error":"'atMost' must be inside \"count\", e.g. {\"channel\":\"orders\",\"count\":{\"atMost\":1}}"}
```

未知字段、缺少 `channel` 的请求体，以及不是不小于 0 的整数的计数，也会以同样的方式被拒绝。

### 记录的内容

服务器在加载时发布完毕之后才订阅。因此它是否会记录自己的示例取决于代理：MQTT 和 RabbitMQ 的订阅者只能看到订阅之后到达的消息，所以加载时的示例不会被记录；而 Kafka 的订阅者是一个新的消费组，
会从每个主题最早的偏移量开始读取，因此会把这些示例连同主题中原有的其他内容一并记录。订阅之后由 `publishIntervalMillis` 发布的示例，在每种代理上都会被记录。请用能把你的代码发出的消息与示例区分开的条件来验证
（对示例中没有的字段使用 `payloadJsonPath`），或者对你只负责投喂的代理不要开启 `consume`。

每个通道保留最近的 1000 条消息，丢弃最旧的；服务器属性 [`asyncRecordedMessageMaxEntries`](configuration.md) 可以更改这个数字。

## 查看已记录的内容

`GET /mockserver/asyncapi` 显示已加载的规范、它的连接和每一条已记录的消息，每条消息都按其通道的模式检查过。在上面两个订单事件之后：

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

已记录的消息如果有 `key`（Kafka）和 `headers`，也会一并带上。在 Java 中，`asyncApiStatus()` 以字符串形式返回同一份文档。[仪表盘](../../../guide/dashboard.md)将其显示为 **Async** 视图。

## 通过 HTTP 提供通道示例

当测试只需要示例负载、完全不需要代理时，`PUT /mockserver/asyncapi/http` 把每个通道变成一个期望：对由通道名构成的路径（点号变为斜杠）发出 `GET`，返回 `200` 和以 JSON 表示的通道示例。
`channelPathPrefix` 可以把这些路径放在某个前缀之下：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/http -d '{
  "spec": "asyncapi: 3.0.0\nchannels:\n  orders.created:\n    messages:\n      orderCreated:\n        payload:\n          type: object\n          properties:\n            orderId: { type: string }\n            quantity: { type: integer, minimum: 1 }\n            placedAt: { type: string, format: date-time }\n",
  "channelPathPrefix": "/events"
}'
```

服务器返回 `201 Created` 以及它创建的期望，示例只需一次请求即可取得：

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

请求体也可以直接是文档本身，不带前缀。会得到相同路径的两个通道，用 `/2`、`/3` 等后缀区分。没有通道的文档，或无法解析的文档，会得到 `400` 和 JSON `error`。这些是普通的期望，
与用 `PUT /mockserver/asyncapi` 加载的规范相互独立，重置时会像其他期望一样被清除。

## 示例消息是如何生成的

对于通道的每条消息，服务器取文档给出的第一个示例：

| AsyncAPI | 从哪里读取示例 |
| --- | --- |
| 2.x | 通道的 `publish` 操作，否则是它的 `subscribe` 操作：`message.payload.example`，然后是 `message.examples[].payload`；`message.oneOf` 的每个变体是一条独立的消息 |
| 3.x | `channels.<name>.messages` 下的每条消息，会跟随本地 `$ref`（`#/components/messages/orderCreated`）：`examples[].payload` |

没有示例的消息，其示例根据它的负载模式生成：

| 模式 | 值 |
| --- | --- |
| `default`，否则取 `enum` 的第一项，否则取 `const` | 该值 |
| `object`（或带有 `properties` 的模式） | 每个属性，以同样的方式生成 |
| `array` | 一个元素，或 `minItems` 个元素 |
| 带 `format` 的 `string` | `date-time` 为 `2024-01-01T00:00:00Z`，`date` 为 `2024-01-01`，`time` 为 `00:00:00Z`，`email` 为 `user@example.com`，`uri` 或 `url` 为 `https://example.com`，`uuid` 为 `00000000-0000-0000-0000-000000000000`，`ipv4` 为 `127.0.0.1`，`ipv6` 为 `::1` |
| 带 `pattern` 的 `string` | 模式含 `@` 时为 `user@example.com`，含 `\d` 或 `^[0-9]` 时为 `12345` |
| 其他 `string` | `"string"`，或当 `minLength` 更长时为重复 `minLength` 次的 `s` |
| `integer` | `minimum`，或比 `exclusiveMinimum` 大一；否则为 `0` |
| `number` | `minimum`，或比 `exclusiveMinimum` 大 `0.1`；否则为 `0.0` |
| `boolean` | `false` |
| 没有 `type` | `{}` |

负载模式内部的 `$ref` 不会被跟随。既没有示例也没有模式的消息，发布为 `{}`。

### 模式检查

当通道有负载模式时，服务器会按 JSON Schema（draft 7，或模式的 `$schema` 所指明的 draft：4、6 或 2019-09）检查其消息：

- 加载时，检查它将要发布的示例，以及每条消息的第一个示例：失败会列在应答的 `validationIssues` 下，上下文为 `generated_example` 或 `first_message_example`，规范照样加载；
- 每条已记录的消息：状态中有 `schemaValid`，当它为 `false` 时还有 `schemaErrors`。

## 代理

### Kafka

- 一个通道就是一个主题；代理允许时，服务器的生产者会在首次发布时创建它。
- 消息绑定 `bindings.kafka.key` 设置记录的键：字符串或数字，或者一个以 `const`、`example` 或 `examples` 的第一项为键的模式。带键的记录会进入该键哈希所对应的分区。
- 订阅者加入消费组 `kafkaGroupId`（默认 `mockserver-async-consumer`），并从最早的偏移量开始读取。
- **Avro。** 设置 `"kafkaValueFormat": "avro"` 后，服务器以 Confluent 线路格式（Avro 数据之前有一个魔术字节和模式 id）写入和读取值，并把消费到的值解码为 JSON 后记录。
  配置了 `kafkaSchemaRegistryUrl` 时，发布时在其中注册模式，消费时按 id 查找模式。没有注册中心时，使用随请求内联发送的 `avroSchema`，其 id 为 `avroSchemaId`（默认 `1`）；
  消费到 id 不同的消息时，按原始文本记录并在日志中给出警告，因为用错误的模式解码 Avro 数据会在没有错误的情况下得到错误的值。
- **安全。** `kafkaSecurity` 设置 `securityProtocol`（`PLAINTEXT`、`SSL`、`SASL_PLAINTEXT`、`SASL_SSL`）、`saslMechanism`（`GSSAPI`、`PLAIN`、`SCRAM-SHA-256`、`SCRAM-SHA-512`、`OAUTHBEARER`）以及密钥库：
  `sslTruststoreLocation`、`sslTruststorePassword`、`sslKeystoreLocation`、`sslKeystorePassword`、`sslKeyPassword`。其他任何字段都会以 `400` 被拒绝。SASL 登录不接受通过控制面设置：
  它在服务器启动时设置（[Kafka SASL JAAS 配置](configuration.md)），SASL 请求必须使用启动时设置的代理，做法是省略 `kafkaBootstrapServers` 或指明相同的代理。

### MQTT

- 一个通道就是一个主题。URL 协议为 `tcp`、`ssl`、`ws` 或 `wss`。
- `mqttProtocolVersion` 为 `3`（MQTT 3.1.1，默认）或 `5`。只有 MQTT 5 以用户属性的形式携带消息头，并把收到的记录为 `headers`。
- 消息以 `mqttQos`（默认 `1`）发布，除非通道的 `bindings.mqtt.qos` 另有规定；`bindings.mqtt.retain: true` 会以保留（retained）方式发布。
- 客户端 id 是 `mqttClientId` 加上 `-pub` 和 `-sub`；默认是 `mockserver-mqtt-pub` 和 `mockserver-mqtt-sub`。
- `mqttSecurity` 包含 `username`、`password` 和 `sslProperties`；`sslProperties` 是一个 TLS 设置映射，其键为 `com.ibm.ssl.` 加上 `protocol`、`keyStore`、`keyStorePassword`、`keyStoreType`、`trustStore`、
  `trustStorePassword`、`trustStoreType`、`enabledCipherSuites`、`clientAuthentication` 等
  （`{"com.ibm.ssl.trustStore": "/certs/broker.jks", "com.ibm.ssl.trustStorePassword": "changeit"}`）。其他任何键都会使加载失败。
- 验证的 `channel` 可以是主题过滤器：`orders/+` 或 `orders/#` 会统计它所匹配的每个主题上记录的消息。
- 丢失的连接不会重新建立：请再次加载规范。

### RabbitMQ（AMQP 0-9-1）

通道的消息发往何处、从何处读取，取决于通道的 `bindings.amqp`：

| 通道绑定 | 发布到 | 消费自 |
| --- | --- | --- |
| 无 | 默认交换机，路由键 = 通道名 | 以通道命名的队列，声明为持久队列 |
| `is: queue` | 默认交换机，路由键 = `queue.name`（或通道名），队列会被声明 | 该队列，除非 `queue.durable: false`，否则为持久队列 |
| `is: routingKey`，带 `exchange.name` | 该交换机（以 `exchange.type` 声明，默认 `direct`，除非 `exchange.durable: false`，否则为持久），路由键 = `routingKey` 或通道名 | 服务器声明并以该键绑定到交换机的私有队列 |
| `is: routingKey`，无交换机 | 默认交换机，路由键 = `routingKey` 或通道名 | 同名队列 |

- 发布使用发布者确认（publisher confirms）并带 `mandatory`，所以没有到达任何队列的消息会被报告为失败，而不是被丢弃。这是 RabbitMQ 对 AMQP 的扩展，而服务器就是针对 RabbitMQ 测试的。
- `amqps://` URI 使用 TLS 和服务器默认的信任库，并检查主机名。
- 丢失的连接每 5 秒恢复一次。

### 关联 id

如果消息的 `correlationId`（内联的，或指向 `#/components/correlationIds/...` 的 `$ref`）带有 `location`，则每次发布都会得到一个新的 UUID：

- `$message.payload#/meta/correlationId` 把它放进负载中该 JSON Pointer 所指的位置，途中会创建所需的对象：`{"orderId":"order-7","meta":{"correlationId":"020fc98e-a394-48ee-8ccf-263275c8ba23"}}`。
- `$message.header#/correlationId` 把它作为同名的头发送，适用于 Kafka、RabbitMQ 和 MQTT 5。

## 重置与重新加载

`PUT /mockserver/reset` 会卸载规范、停止发布、关闭所有代理连接并丢弃已记录的消息；停止服务器也是如此。重置最多等待连接关闭 5 秒，因此缓慢的代理不会拖住测试的清理；其余连接在后台关闭。
下一次加载，或者替换规范的加载，会先等待最多 30 秒，让旧连接完成关闭，这样新的 MQTT 客户端就不会与使用相同客户端 id 的旧客户端冲突。

## 参考

### `brokerConfig`

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `kafkaBootstrapServers` | 属性 `asyncKafkaBootstrapServers` | Kafka 代理，`host:port[,host:port]` |
| `kafkaGroupId` | `mockserver-async-consumer` | 订阅者加入的消费组 |
| `kafkaValueFormat` | `json` | `json` 或 `avro` |
| `kafkaSchemaRegistryUrl` | 无 | Confluent Schema Registry，用于 `avro` |
| `avroSchema` | 无 | Avro 模式，字符串或 JSON 对象，用于没有注册中心的 `avro` |
| `avroSchemaId` | `1` | 没有注册中心时写入并期望的模式 id |
| `kafkaSecurity` | 无 | 见 [Kafka](#kafka) |
| `mqttBrokerUrl` | 属性 `asyncMqttBrokerUrl` | `tcp://`、`ssl://`、`ws://` 或 `wss://` URL |
| `mqttClientId` | 无：id 为 `mockserver-mqtt-pub` 和 `mockserver-mqtt-sub` | 客户端 id 的前缀，后面附加 `-pub` 和 `-sub` |
| `mqttQos` | `1` | `0`、`1` 或 `2` |
| `mqttProtocolVersion` | `3` | `3`（3.1.1）或 `5` |
| `mqttSecurity` | 无 | 见 [MQTT](#mqtt) |
| `amqpUri` | 属性 `asyncAmqpUri` | `amqp://user:password@host:5672/vhost` 或 `amqps://…` |
| `publishOnLoad` | `true` | 规范加载时发布每个通道的示例 |
| `publishIntervalMillis` | `0`（关闭） | 按此间隔再次发布；失败的周期会记入日志，下一个周期照常运行 |
| `consume` | `false` | 订阅每个通道并记录收到的内容 |

当 `brokerConfig` 省略这三个代理地址时，它们回退到服务器启动时设置的属性（[异步消息配置](configuration.md)）；不带包装的裸规范不会连接任何代理。不受支持的值
（`mqttProtocolVersion: 4`、`kafkaValueFormat: protobuf`）会得到 `400`。

### 端点

| 请求 | 应答 |
| --- | --- |
| `PUT /mockserver/asyncapi` | `201` 和规范及其连接的摘要；对无法使用的文档或配置返回 `400`，附带 JSON `error`；无法连接代理时返回 `500` |
| `GET /mockserver/asyncapi` | `200` 和状态：规范、带 `exampleCount` 的通道、连接、`recordedMessages`、`validationIssues`，以及发布失败时的 `lastPublishFailure`；未加载规范时为 `{"loaded": false, ...}` |
| `PUT /mockserver/asyncapi/verify` | `202` 验证通过；`406` 未通过，原因以文本给出；对无法读取的验证返回 `400` |
| `PUT /mockserver/asyncapi/http` | `201` 和创建的期望；`400` 附带 JSON `error` |
| `PUT /mockserver/reset` | 清除以上所有内容 |

Java 客户端把前三个封装为 `loadAsyncApi(String)`、`asyncApiStatus()` 和 `verifyAsyncMessage(String)`，后者在 `406` 时抛出 `AssertionError`。其他客户端按各自标签页所示发送请求。

### 验证

| 字段 | 含义 |
| --- | --- |
| `channel` | 必填。通道；对 MQTT，也可以是主题过滤器 |
| `payloadSubstring` | 只统计包含此文本的负载 |
| `payloadJsonPath` | 指向 JSON 负载的点分路径，与 `expectedValue` 一起使用 |
| `expectedValue` | `payloadJsonPath` 处的值，以文本表示 |
| `count` | `atLeast`、`atMost`、`exactly`：不小于 0 的整数；默认 `{"atLeast": 1}` |

### 不会从规范中读取的内容

- 安全方案：请在 `kafkaSecurity` 和 `mqttSecurity` 中设置代理凭据。
- 消息键之外的 Kafka 绑定，例如分区和主题配置。
- 负载模式内部的 `$ref`，以及对其他文件的引用。
- Protobuf 负载：`kafkaValueFormat` 只能是 `json` 或 `avro`。

代理模拟在服务器内部运行，通过控制面驱动；没有可嵌入测试进程的库。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 在代理之外模拟 HTTP API | [OpenAPI 和 WSDL](../../../guide/openapi.md)、[GraphQL](../../../guide/graphql.md) |
| 为每次测试运行启动服务器和代理 | [Testcontainers](../../../guide/testcontainers.md) |
| 在启动时设置代理默认值和已记录消息的上限 | [异步消息配置](configuration.md) |
| 实时查看规范和已记录的消息 | [仪表盘](../../../guide/dashboard.md) |
