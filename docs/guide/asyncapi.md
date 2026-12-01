# AsyncAPI broker mocking

How to drive Kafka, MQTT and AMQP brokers from an AsyncAPI specification: publish example messages, record what
arrives, verify it, or turn channels into HTTP expectations.

The server's **AsyncAPI broker mocking** lets you drive Kafka, MQTT, and AMQP/RabbitMQ brokers with realistic example
messages, all derived directly from an [AsyncAPI](https://www.asyncapi.com/) 2.x or 3.x specification. For Kafka, MQTT,
and AMQP/RabbitMQ, the server can also **subscribe** to broker channels to record incoming messages for verification —
mirroring how HTTP requests are recorded. Kafka messages can be published and consumed as plain JSON or as **Avro** in
the Confluent Schema Registry wire format, and MQTT supports both **3.1.1 and 5**.

## See it in action

The fastest way to try AsyncAPI mocking: supply a spec and a Kafka bootstrap address and the server publishes example
messages immediately. These steps need a Kafka broker on `localhost:9092`, so this site's example check does not run
them.

1.  **Start Kafka** (for example with Docker Compose — a minimal single-node Kafka is sufficient).
2.  **Load your AsyncAPI spec** and tell the server to publish example messages on load and record everything that
    arrives on each channel:

```bash nocheck
curl -s -X PUT http://localhost:1080/mockserver/asyncapi \
  -H "Content-Type: application/json" \
  -d '{
    "spec": {
      "asyncapi": "2.6.0",
      "info": { "title": "Orders API", "version": "1.0.0" },
      "channels": {
        "orders": {
          "publish": {
            "message": {
              "payload": {
                "type": "object",
                "properties": {
                  "orderId": { "type": "integer" },
                  "status": { "type": "string", "enum": ["pending", "shipped"] }
                },
                "required": ["orderId"]
              }
            }
          }
        }
      }
    },
    "brokerConfig": {
      "kafkaBootstrapServers": "localhost:9092",
      "publishOnLoad": true,
      "consume": true
    }
  }'
```

3.  **Verify a message was published** to the `orders` channel:

```bash nocheck
curl -s -X PUT http://localhost:1080/mockserver/asyncapi/verify \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "orders",
    "count": { "atLeast": 1 }
  }'
# 202 Accepted = verification passed
```

**Note:** `consume: true` tells the server to subscribe and record messages that *arrive* on the channel — it does
**not** record the server's own published examples. To make the verify step above pass against recorded/consumed
messages, have another producer send to the `orders` channel. If you only want to confirm the server published its
example, you can drop `consume` from this quickstart.

See the AsyncAPI examples in the
[examples/bruno/asyncapi](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno/asyncapi) folder
of
MockServer's repository. The full REST API reference, schema validation details, and MQTT configuration follow below.

## How it works

1.  **Parse** — the server reads the AsyncAPI document (JSON or YAML, auto-detected) and builds an in-memory model of
    channels and their message schemas.
2.  **Generate** — the server produces a JSON example payload for each channel. It uses explicit `examples` from the
    spec when present; otherwise it synthesises a schema-aware example (respecting enum, default, format,
    minimum/maximum, minLength, and other JSON Schema constraints).
3.  **Publish** — the server sends each payload to the broker through a publisher for that broker. Kafka publishing
    supports record keys and headers; MQTT supports configurable QoS (0/1/2) and binary payloads.
4.  **Subscribe** (optional) — subscribers for each broker subscribe to Kafka, MQTT, and AMQP/RabbitMQ channels and
    record incoming messages, including keys, headers, and schema validation results. Avro messages are decoded back to
    JSON before recording, so verification works the same way as for plain-JSON channels.

## REST control-plane

Load an AsyncAPI spec and start mocking via the REST API:

### Load a spec: `PUT /mockserver/asyncapi`

The request body can be either a plain AsyncAPI spec (JSON or YAML) or a JSON wrapper with broker configuration.
MockServer's Java client exposes a typed `loadAsyncApi(...)` helper; every other language sends the same JSON over raw
HTTP to `PUT /mockserver/asyncapi`.

<!-- tabs -->

**Java**

```java
MockServerClient client = new MockServerClient("localhost", 1080);

String status = client.loadAsyncApi("{\n" +
    "  \"spec\": {\n" +
    "    \"asyncapi\": \"2.6.0\",\n" +
    "    \"info\": { \"title\": \"Orders API\", \"version\": \"1.0.0\" },\n" +
    "    \"channels\": {\n" +
    "      \"orders\": {\n" +
    "        \"publish\": {\n" +
    "          \"message\": {\n" +
    "            \"payload\": {\n" +
    "              \"type\": \"object\",\n" +
    "              \"properties\": {\n" +
    "                \"orderId\": { \"type\": \"integer\" },\n" +
    "                \"status\": { \"type\": \"string\", \"enum\": [\"pending\", \"shipped\"] }\n" +
    "              },\n" +
    "              \"required\": [\"orderId\"]\n" +
    "            }\n" +
    "          }\n" +
    "        }\n" +
    "      }\n" +
    "    }\n" +
    "  },\n" +
    "  \"brokerConfig\": {\n" +
    "    \"kafkaBootstrapServers\": \"localhost:9092\",\n" +
    "    \"publishOnLoad\": true,\n" +
    "    \"consume\": true\n" +
    "  }\n" +
    "}");
```

**JavaScript**

```javascript
const body = {
    "spec": {
        "asyncapi": "2.6.0",
        "info": { "title": "Orders API", "version": "1.0.0" },
        "channels": {
            "orders": {
                "publish": {
                    "message": {
                        "payload": {
                            "type": "object",
                            "properties": {
                                "orderId": { "type": "integer" },
                                "status": { "type": "string", "enum": ["pending", "shipped"] }
                            },
                            "required": ["orderId"]
                        }
                    }
                }
            }
        }
    },
    "brokerConfig": {
        "kafkaBootstrapServers": "localhost:9092",
        "publishOnLoad": true,
        "consume": true
    }
};

await fetch("http://localhost:1080/mockserver/asyncapi", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});
```

**Python**

```python
import json
import urllib.request

body = {
    "spec": {
        "asyncapi": "2.6.0",
        "info": {"title": "Orders API", "version": "1.0.0"},
        "channels": {
            "orders": {
                "publish": {
                    "message": {
                        "payload": {
                            "type": "object",
                            "properties": {
                                "orderId": {"type": "integer"},
                                "status": {"type": "string", "enum": ["pending", "shipped"]}
                            },
                            "required": ["orderId"]
                        }
                    }
                }
            }
        }
    },
    "brokerConfig": {
        "kafkaBootstrapServers": "localhost:9092",
        "publishOnLoad": True,
        "consume": True
    }
}

req = urllib.request.Request(
    "http://localhost:1080/mockserver/asyncapi",
    data=json.dumps(body).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="PUT"
)
urllib.request.urlopen(req)
```

**Ruby**

```ruby
require 'net/http'
require 'json'
require 'uri'

body = {
    "spec" => {
        "asyncapi" => "2.6.0",
        "info" => { "title" => "Orders API", "version" => "1.0.0" },
        "channels" => {
            "orders" => {
                "publish" => {
                    "message" => {
                        "payload" => {
                            "type" => "object",
                            "properties" => {
                                "orderId" => { "type" => "integer" },
                                "status" => { "type" => "string", "enum" => ["pending", "shipped"] }
                            },
                            "required" => ["orderId"]
                        }
                    }
                }
            }
        }
    },
    "brokerConfig" => {
        "kafkaBootstrapServers" => "localhost:9092",
        "publishOnLoad" => true,
        "consume" => true
    }
}

uri = URI('http://localhost:1080/mockserver/asyncapi')
request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
request.body = body.to_json
Net::HTTP.start(uri.hostname, uri.port) { |http| http.request(request) }
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
    "spec": {
        "asyncapi": "2.6.0",
        "info": { "title": "Orders API", "version": "1.0.0" },
        "channels": {
            "orders": {
                "publish": {
                    "message": {
                        "payload": {
                            "type": "object",
                            "properties": {
                                "orderId": { "type": "integer" },
                                "status": { "type": "string", "enum": ["pending", "shipped"] }
                            },
                            "required": ["orderId"]
                        }
                    }
                }
            }
        }
    },
    "brokerConfig": {
        "kafkaBootstrapServers": "localhost:9092",
        "publishOnLoad": true,
        "consume": true
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/asyncapi",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""spec"": {
        ""asyncapi"": ""2.6.0"",
        ""info"": { ""title"": ""Orders API"", ""version"": ""1.0.0"" },
        ""channels"": {
            ""orders"": {
                ""publish"": {
                    ""message"": {
                        ""payload"": {
                            ""type"": ""object"",
                            ""properties"": {
                                ""orderId"": { ""type"": ""integer"" },
                                ""status"": { ""type"": ""string"", ""enum"": [""pending"", ""shipped""] }
                            },
                            ""required"": [""orderId""]
                        }
                    }
                }
            }
        }
    },
    ""brokerConfig"": {
        ""kafkaBootstrapServers"": ""localhost:9092"",
        ""publishOnLoad"": true,
        ""consume"": true
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/asyncapi",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "spec": {
        "asyncapi": "2.6.0",
        "info": { "title": "Orders API", "version": "1.0.0" },
        "channels": {
            "orders": {
                "publish": {
                    "message": {
                        "payload": {
                            "type": "object",
                            "properties": {
                                "orderId": { "type": "integer" },
                                "status": { "type": "string", "enum": ["pending", "shipped"] }
                            },
                            "required": ["orderId"]
                        }
                    }
                }
            }
        }
    },
    "brokerConfig": {
        "kafkaBootstrapServers": "localhost:9092",
        "publishOnLoad": true,
        "consume": true
    }
}"#;
client.put("http://localhost:1080/mockserver/asyncapi")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
$json = <<<'JSON'
{
    "spec": {
        "asyncapi": "2.6.0",
        "info": { "title": "Orders API", "version": "1.0.0" },
        "channels": {
            "orders": {
                "publish": {
                    "message": {
                        "payload": {
                            "type": "object",
                            "properties": {
                                "orderId": { "type": "integer" },
                                "status": { "type": "string", "enum": ["pending", "shipped"] }
                            },
                            "required": ["orderId"]
                        }
                    }
                }
            }
        }
    },
    "brokerConfig": {
        "kafkaBootstrapServers": "localhost:9092",
        "publishOnLoad": true,
        "consume": true
    }
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/asyncapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

This request connects to the Kafka broker it names, so it is not run by the example check.

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/asyncapi" \
  -H "Content-Type: application/json" \
  -d '{
    "spec": {
      "asyncapi": "2.6.0",
      "info": { "title": "Orders API", "version": "1.0.0" },
      "channels": {
        "orders": {
          "publish": {
            "message": {
              "payload": {
                "type": "object",
                "properties": {
                  "orderId": { "type": "integer" },
                  "status": { "type": "string", "enum": ["pending", "shipped"] }
                },
                "required": ["orderId"]
              }
            }
          }
        }
      }
    },
    "brokerConfig": {
      "kafkaBootstrapServers": "localhost:9092",
      "publishOnLoad": true,
      "consume": true
    }
  }'
```

<!-- /tabs -->

#### Broker configuration options

The [API reference](api.md) has the full JSON schema.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `kafkaBootstrapServers` | string | null | Kafka bootstrap servers (e.g. `localhost:9092`) |
| `kafkaGroupId` | string | `mockserver-async-consumer` | Consumer group ID for Kafka subscribers |
| `mqttBrokerUrl` | string | null | MQTT broker URL (e.g. `tcp://localhost:1883`) |
| `amqpUri` | string | null | AMQP/RabbitMQ connection URI (e.g. `amqp://guest:guest@localhost:5672`). Supports publish *and* subscribe. Channels publish/consume via the binding's exchange using the channel name (or an explicit `routingKey`) as the routing key; with no exchange named, the default exchange is used. A message that reaches no queue is reported as an error rather than being silently discarded by the broker. This uses publisher confirms, which are a RabbitMQ extension: **RabbitMQ is the supported broker**. Against an AMQP 0-9-1 broker without publisher confirms the server falls back to publishing without them — unroutable messages then cannot be detected — but that fallback is not covered by a live-broker test. |
| `mqttClientId` | string | `mockserver-mqtt-pub` / `mockserver-mqtt-sub` | MQTT client ID prefix. When set, `-pub` and `-sub` suffixes are appended for the publisher and subscriber connections respectively. When unset, the defaults `mockserver-mqtt-pub` (publisher) and `mockserver-mqtt-sub` (subscriber) are used. |
| `mqttQos` | int | 1 | MQTT QoS level (0, 1, or 2) |
| `mqttProtocolVersion` | int | 3 | MQTT protocol version: `3` (3.1.1) or `5`. MQTT 5 additionally delivers message headers (e.g. correlation IDs) as user properties, which MQTT 3 cannot carry. |
| `kafkaValueFormat` | string | `json` | Kafka message value format: `json` or `avro`. With `avro`, the server publishes/consumes in the Confluent Schema Registry wire format so it interoperates with real Confluent Avro clients. |
| `kafkaSchemaRegistryUrl` | string | null | Confluent Schema Registry URL (Avro only). When set, the schema is registered on publish and resolved by id on consume. When omitted, the server runs registry-less using `avroSchema` and `avroSchemaId`. |
| `avroSchema` | string or object | null | Inline Avro schema (Avro only) used to encode published payloads and to decode consumed payloads in registry-less mode. May be a JSON string or an inline JSON object. |
| `avroSchemaId` | int | 1 | Schema id used for registry-less Avro (ignored when `kafkaSchemaRegistryUrl` is set). It is embedded in published messages *and* required on consumed messages: `avroSchema` describes only this one schema id, so a consumed message carrying a different id is recorded as raw text with a warning rather than decoded. Avro data carries no field names, so decoding it with the wrong schema would not fail — it would silently record the wrong values. Set this to match the id your producer writes. |
| `publishOnLoad` | boolean | true | Publish example messages immediately when spec is loaded. If that first publish fails (for example an AMQP message that reaches no queue), the spec still loads and the failure is reported under `validationIssues` in the response — so a consumer that binds its queue after the server starts is not locked out. |
| `publishIntervalMillis` | long | 0 (disabled) | Publish examples periodically at this interval. A cycle that fails is logged and the schedule continues, so publishing resumes by itself once the cause clears. |
| `consume` | boolean | false | Subscribe to channels and record incoming messages |
| `kafkaSecurity` | object | null | Security settings applied to Kafka broker connections: `securityProtocol` (`PLAINTEXT`, `SSL`, `SASL_PLAINTEXT` or `SASL_SSL`), `saslMechanism` (`GSSAPI`, `PLAIN`, `SCRAM-SHA-256`, `SCRAM-SHA-512` or `OAUTHBEARER`), and SSL truststore/keystore location and password. Any other field is rejected with a `400`. The SASL JAAS configuration (username and password) cannot be sent here: set it when the server starts with [`mockserver.asyncKafkaSaslJaasConfig`](configuration.md#kafka-sasl-jaas-configuration), and the server uses it for a request whose `securityProtocol` is `SASL_PLAINTEXT` or `SASL_SSL`. Every `SASL_PLAINTEXT` or `SASL_SSL` request, with or without this property, must leave out `kafkaBootstrapServers` or give the same brokers as `mockserver.asyncKafkaBootstrapServers`, which must be set at startup; otherwise it gets a `400`, so a SASL login held by the server only goes to brokers you chose when it started. |
| `mqttSecurity` | object | null | Security settings applied to MQTT broker connections: `username`, `password`, and an `sslProperties` map for TLS |

### Check status: `GET /mockserver/asyncapi`

Returns the loaded spec info, active channels, publisher/subscriber counts, and recorded messages (including per-message
schema validation). MockServer's Java client exposes a typed `asyncApiStatus()` helper; every other language issues a
plain `GET /mockserver/asyncapi`.

<!-- tabs -->

**Java**

```java
MockServerClient client = new MockServerClient("localhost", 1080);

String currentStatus = client.asyncApiStatus();
```

**JavaScript**

```javascript
const response = await fetch("http://localhost:1080/mockserver/asyncapi", {
    method: "GET"
});
const currentStatus = await response.text();
```

**Python**

```python
import urllib.request

req = urllib.request.Request(
    "http://localhost:1080/mockserver/asyncapi",
    method="GET"
)
current_status = urllib.request.urlopen(req).read().decode("utf-8")
```

**Ruby**

```ruby
require 'net/http'
require 'uri'

uri = URI('http://localhost:1080/mockserver/asyncapi')
current_status = Net::HTTP.get(uri)
```

**Go**

```go
package main

import (
    "io"
    "net/http"
)

func main() {
    resp, _ := http.Get("http://localhost:1080/mockserver/asyncapi")
    defer resp.Body.Close()
    currentStatus, _ := io.ReadAll(resp.Body)
    _ = currentStatus
}
```

**.NET**

```csharp
using System.Net.Http;

using var httpClient = new HttpClient();
var currentStatus = await httpClient.GetStringAsync(
    "http://localhost:1080/mockserver/asyncapi"
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let current_status = client.get("http://localhost:1080/mockserver/asyncapi")
    .send()
    .unwrap()
    .text()
    .unwrap();
```

**PHP**

```php
$ch = curl_init('http://localhost:1080/mockserver/asyncapi');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
]);
$currentStatus = curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X GET "http://localhost:1080/mockserver/asyncapi"
```

<!-- /tabs -->

### Verify recorded messages: `PUT /mockserver/asyncapi/verify`

Verify that messages recorded by subscribers match given criteria. This mirrors the semantics of `PUT
/mockserver/verify` for HTTP requests.

The request body is a JSON object with the following fields:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `channel` | string | yes | The channel or topic to check for messages |
| `payloadSubstring` | string | no | The message payload must contain this substring |
| `payloadJsonPath` | string | no | Dot-notation JSON path to extract from the payload (e.g. `user.name`) |
| `expectedValue` | string | no | Expected value at the JSON path (used together with `payloadJsonPath`) |
| `count` | object | no | Count constraints: `{atLeast, atMost, exactly}`, each a whole number of at least 0. Default: `{atLeast: 1}` |

Any other field is refused with a 400 error naming it, so a typo cannot quietly turn your check into the default "at
least one message". Count constraints always go inside `count`: `{"channel": "orders", "count": {"atMost": 0}}`, not
`{"channel": "orders", "atMost": 0}`.

#### Responses

| Status | Meaning |
| --- | --- |
| 202 Accepted | Verification passed |
| 406 Not Acceptable | Verification failed (body contains a human-readable failure reason) |
| 400 Bad Request | Malformed request (missing channel, invalid JSON, an unknown field, or a count that is not a whole number) — the body is `{"error": "..."}` saying what is wrong |
| 501 Not Implemented | MockServer only, started without its `mockserver-async` module: the response body tells you which artifact to add. This server always has AsyncAPI support, so it never answers `501` here |

MockServer's Java client exposes a typed `verifyAsyncMessage(...)` helper that throws an `AssertionError` when
verification fails; every other language sends the same JSON over raw HTTP to `PUT /mockserver/asyncapi/verify` and
checks for a `202 Accepted` response.

#### Example: verify a message with a specific field value

<!-- tabs -->

**Java**

```java
MockServerClient client = new MockServerClient("localhost", 1080);

// throws AssertionError if verification fails
client.verifyAsyncMessage("{\"channel\":\"orders\", \"payloadJsonPath\":\"user.name\", \"expectedValue\":\"Alice\", \"count\":{\"atLeast\":1}}");
```

**JavaScript**

```javascript
const body = {
    "channel": "orders",
    "payloadJsonPath": "user.name",
    "expectedValue": "Alice",
    "count": { "atLeast": 1 }
};

const response = await fetch("http://localhost:1080/mockserver/asyncapi/verify", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});
// 202 Accepted = verification passed
console.log(response.status);
```

**Python**

```python
import json
import urllib.request

body = {
    "channel": "orders",
    "payloadJsonPath": "user.name",
    "expectedValue": "Alice",
    "count": {"atLeast": 1}
}

req = urllib.request.Request(
    "http://localhost:1080/mockserver/asyncapi/verify",
    data=json.dumps(body).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="PUT"
)
# 202 Accepted = verification passed
response = urllib.request.urlopen(req)
print(response.status)
```

**Ruby**

```ruby
require 'net/http'
require 'json'
require 'uri'

body = {
    "channel" => "orders",
    "payloadJsonPath" => "user.name",
    "expectedValue" => "Alice",
    "count" => { "atLeast" => 1 }
}

uri = URI('http://localhost:1080/mockserver/asyncapi/verify')
request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
request.body = body.to_json
response = Net::HTTP.start(uri.hostname, uri.port) { |http| http.request(request) }
# 202 Accepted = verification passed
puts response.code
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
    "channel": "orders",
    "payloadJsonPath": "user.name",
    "expectedValue": "Alice",
    "count": { "atLeast": 1 }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/asyncapi/verify",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    // 202 Accepted = verification passed
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""channel"": ""orders"",
    ""payloadJsonPath"": ""user.name"",
    ""expectedValue"": ""Alice"",
    ""count"": { ""atLeast"": 1 }
}";
// 202 Accepted = verification passed
var response = await httpClient.PutAsync(
    "http://localhost:1080/mockserver/asyncapi/verify",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "channel": "orders",
    "payloadJsonPath": "user.name",
    "expectedValue": "Alice",
    "count": { "atLeast": 1 }
}"#;
// 202 Accepted = verification passed
client.put("http://localhost:1080/mockserver/asyncapi/verify")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
$json = <<<'JSON'
{
    "channel": "orders",
    "payloadJsonPath": "user.name",
    "expectedValue": "Alice",
    "count": { "atLeast": 1 }
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/asyncapi/verify');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
// 202 Accepted = verification passed
curl_exec($ch);
curl_close($ch);
```

**REST API**

With no broker subscribed, as when the example check runs it, this answers `406` (no message found).

```bash status=406
curl -v -X PUT "http://localhost:1080/mockserver/asyncapi/verify" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "orders",
    "payloadJsonPath": "user.name",
    "expectedValue": "Alice",
    "count": { "atLeast": 1 }
}'
# 202 Accepted = verification passed
```

<!-- /tabs -->

#### Example: verify no error messages were published (negative assertion)

<!-- tabs -->

**Java**

```java
MockServerClient client = new MockServerClient("localhost", 1080);

// throws AssertionError if any message was recorded on the "errors" channel
client.verifyAsyncMessage("{\"channel\":\"errors\", \"count\":{\"exactly\":0}}");
```

**JavaScript**

```javascript
const body = {
    "channel": "errors",
    "count": { "exactly": 0 }
};

const response = await fetch("http://localhost:1080/mockserver/asyncapi/verify", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});
// 202 Accepted = verification passed
console.log(response.status);
```

**Python**

```python
import json
import urllib.request

body = {
    "channel": "errors",
    "count": {"exactly": 0}
}

req = urllib.request.Request(
    "http://localhost:1080/mockserver/asyncapi/verify",
    data=json.dumps(body).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="PUT"
)
# 202 Accepted = verification passed
response = urllib.request.urlopen(req)
print(response.status)
```

**Ruby**

```ruby
require 'net/http'
require 'json'
require 'uri'

body = {
    "channel" => "errors",
    "count" => { "exactly" => 0 }
}

uri = URI('http://localhost:1080/mockserver/asyncapi/verify')
request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
request.body = body.to_json
response = Net::HTTP.start(uri.hostname, uri.port) { |http| http.request(request) }
# 202 Accepted = verification passed
puts response.code
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
    "channel": "errors",
    "count": { "exactly": 0 }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/asyncapi/verify",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    // 202 Accepted = verification passed
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""channel"": ""errors"",
    ""count"": { ""exactly"": 0 }
}";
// 202 Accepted = verification passed
var response = await httpClient.PutAsync(
    "http://localhost:1080/mockserver/asyncapi/verify",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "channel": "errors",
    "count": { "exactly": 0 }
}"#;
// 202 Accepted = verification passed
client.put("http://localhost:1080/mockserver/asyncapi/verify")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
$json = <<<'JSON'
{
    "channel": "errors",
    "count": { "exactly": 0 }
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/asyncapi/verify');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
// 202 Accepted = verification passed
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/asyncapi/verify" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "errors",
    "count": { "exactly": 0 }
}'
# 202 Accepted = verification passed
```

<!-- /tabs -->

### Generate HTTP expectations: `PUT /mockserver/asyncapi/http`

Convert an AsyncAPI spec's channels into plain HTTP expectations instead of connecting to a live broker — useful when a
test only needs a channel's example payload available over HTTP, with no broker client to set up. For each channel in
the spec, one `GET` expectation is created that responds `200` with the same schema-aware example payload the broker
publisher would send. The path is derived from the channel name (dots become slashes, e.g. channel `orders.created` →
path `/orders/created`); a collision is disambiguated with a numeric suffix.

The request body is either a plain AsyncAPI document (JSON or YAML), or a wrapper object that also sets a path prefix:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/asyncapi/http \
  -H 'Content-Type: application/json' \
  -d '{
    "spec": "asyncapi: 3.0.0\nchannels:\n  orders.created:\n    messages:\n      orderCreated:\n        payload:\n          type: object\n          properties:\n            orderId:\n              type: string",
    "channelPathPrefix": "/mocked"
  }'
```

This responds `201 Created` with the created expectations (the standard expectation JSON array, same shape as `PUT
/mockserver/expectation` returns). A spec with no channels, or a body that is empty or cannot be parsed, responds `400
Bad Request`. Unlike `PUT /mockserver/asyncapi`, this endpoint does not connect to a broker, so it works even without a
`brokerConfig` and when no broker is reachable. (MockServer started without its optional `mockserver-async` module
answers `501 Not
Implemented` here; this server always has it.)

### Reset

All async mocking state (publishers, subscribers, and recorded messages) is cleared when you call `PUT
/mockserver/reset`, and when the server stops.

Resetting or stopping closes the broker connections but waits for them for at most 5 seconds, so a broker that is slow
to answer a disconnect cannot hold up your tests' teardown; any connection still closing then logs one warning and
finishes closing in the background. The next spec you load, even on a server restarted in the same process, waits up to
30 seconds for those connections to close before connecting again, so a new MQTT client never collides with an old one
using the same client id. The same applies when a new spec replaces one that is loaded: its old connections are closed
first. If they still have not closed by then, the server logs a warning and connects the new spec anyway. Resetting or
stopping the server while a load is waiting cancels that load.

## Supported AsyncAPI versions

| Version | Channel structure | Example resolution |
| --- | --- | --- |
| AsyncAPI 2.x | `channels.<name>.publish` or `.subscribe` `.message.payload` | Inline `payload.example` or `message.examples[].payload` |
| AsyncAPI 3.x | `channels.<name>.messages.<msgName>.payload` | `examples[].payload`; basic `$ref` to `#/components/messages/<name>` |

Both JSON and YAML spec formats are accepted. Missing or incomplete structures are tolerated gracefully.

## Schema validation

When a channel's message definition includes a JSON Schema (`payload`), the server validates:

- **Generated examples** before publishing — warnings are logged and reported if a generated example does not conform to
  the schema
- **Recorded messages** from subscriptions — each recorded message in the status response includes a `schemaValid` field
  and any `schemaErrors`

Schema validation supports JSON Schema Draft 4 through Draft 2019-09, including constraints like `required`, `enum`,
`minimum`/`maximum`, `pattern`, and `format`.

## Java usage

> [!WARNING]
> **Not in this server.** This section uses MockServer's `mockserver-async` Java library in your own JVM: it talks to
> the broker directly and never to a server, so this server neither provides nor replaces it. To drive a broker from
> this server, use the [REST control plane](#rest-control-plane) above.

Add the `mockserver-async` dependency to your project, then wire the components together:

```java
import org.mockserver.async.AsyncApiMockOrchestrator;
import org.mockserver.async.asyncapi.AsyncApiParser;
import org.mockserver.async.asyncapi.AsyncApiSpec;
import org.mockserver.async.publish.KafkaMessagePublisher;

// 1. Parse your AsyncAPI spec (from a string, file, or resource)
String specYaml = Files.readString(Path.of("asyncapi.yaml"));
AsyncApiSpec spec = new AsyncApiParser().parse(specYaml);

// 2. Create a publisher pointed at your test broker
KafkaMessagePublisher publisher = new KafkaMessagePublisher("localhost:9092");

// 3. Create the orchestrator and publish once
AsyncApiMockOrchestrator orchestrator = new AsyncApiMockOrchestrator(spec, publisher);
orchestrator.publishAll();

// Or publish repeatedly on a schedule (e.g. every 500 ms)
orchestrator.startPublishing(500);
// ... run your consumer tests ...
orchestrator.stop();

// Always close the publisher to release broker connections
publisher.close();
```

For subscribing to record messages:

```java
import org.mockserver.async.subscribe.KafkaMessageSubscriber;
import org.mockserver.async.subscribe.RecordedMessage;

KafkaMessageSubscriber subscriber = new KafkaMessageSubscriber("localhost:9092", "test-group");
subscriber.subscribe("orders");

// ... wait for messages ...

List<RecordedMessage> messages = subscriber.getRecordedMessages("orders");
for (RecordedMessage msg : messages) {
    System.out.println("Key: " + msg.getKey() + ", Payload: " + msg.getPayload());
}

subscriber.close();
```

## Supported brokers

| Broker | Publish | Subscribe | Features |
| --- | --- | --- | --- |
| Kafka | Yes | Yes | Record keys, headers, consumer group |
| MQTT | Yes | Yes | QoS 0/1/2, binary payloads |
| AMQP / RabbitMQ | Yes | Yes | Exchange and queue bindings (`exchange.name`/`type`/`durable`, `queue.name`/`durable`, explicit `routingKey`); idempotent exchange declaration |

## Configuration properties

These properties provide server-wide defaults for async messaging. Per-request `brokerConfig` values override them.

| Property | Env Variable | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `mockserver.asyncKafkaBootstrapServers` | `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS` | string | `""` (unset) | Default Kafka bootstrap servers used when the per-request `brokerConfig` does not include `kafkaBootstrapServers`. These are the only brokers a `SASL_PLAINTEXT` or `SASL_SSL` request may use, so they can only be set at startup. |
| `mockserver.asyncMqttBrokerUrl` | `MOCKSERVER_ASYNC_MQTT_BROKER_URL` | string | `""` (unset) | Default MQTT broker URL used when the per-request `brokerConfig` does not include `mqttBrokerUrl`. |
| `mockserver.asyncAmqpUri` | `MOCKSERVER_ASYNC_AMQP_URI` | string | `""` (unset) | Default AMQP/RabbitMQ connection URI used when the per-request `brokerConfig` does not include `amqpUri`. |
| `mockserver.asyncRecordedMessageMaxEntries` | `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES` | int | `1000` | Maximum number of recorded messages retained per channel. When the cap is reached, the oldest messages are evicted (FIFO). |

See [Async messaging configuration](configuration.md#async-messaging-configuration) for the full four-form reference
(Java code, system property, environment variable, property file).

## Java client helpers

MockServer's Java client's `MockServerClient` class provides three convenience methods that wrap the AsyncAPI
control-plane endpoints:

- `loadAsyncApi(...)` — load an AsyncAPI spec and start mocking (`PUT /mockserver/asyncapi`)
- `asyncApiStatus()` — check the current async mocking status (`GET /mockserver/asyncapi`)
- `verifyAsyncMessage(...)` — verify recorded messages, throwing an `AssertionError` on failure (`PUT
  /mockserver/asyncapi/verify`)

See the per-language tabs under [REST control-plane](#rest-control-plane) above for the Java helper alongside the
equivalent raw-HTTP call in JavaScript, Python, Ruby, Go, .NET, Rust, PHP, and curl.

The AsyncAPI broker state is visible in MockServer's dashboard's AsyncAPI (**Async**) view, reachable from the
dashboard's top toolbar. It shows the loaded spec's channels, a publisher/subscriber summary, and messages recorded from
broker subscriptions.

## Not yet supported

- **Advanced AsyncAPI bindings** — some channel-specific binding configurations are not yet supported (e.g. Kafka
  partition assignment, Kafka topic-config bindings). Note: MQTT QoS, MQTT retain, and Kafka message key bindings *are*
  parsed and applied — see [Also supported](#also-supported) below
- **Security schemes** — security scheme definitions declared in the AsyncAPI spec document are not auto-applied to
  broker connections. Broker security itself *is* supported: configure it explicitly via the `kafkaSecurity` and
  `mqttSecurity` broker-configuration options above (SASL, TLS truststore/keystore, username/password)

## Also supported

- **Multi-message channels** — *all* message definitions in a channel are published, not just the first. AsyncAPI 3.x
  channels with multiple `messages` and AsyncAPI 2.x `oneOf` message variants each result in one publish call per
  message.
- **Correlation IDs** — AsyncAPI `correlationId` definitions (inline or via `$ref` to
  `#/components/correlationIds/<name>`) are parsed. At publish time the server generates a unique correlation ID and
  injects it at the message's `location` — either as a message header (`$message.header#/…`) or into the payload at the
  given JSON Pointer (`$message.payload#/…`). Note: header-location correlation IDs are delivered over Kafka headers but
  not over MQTT (which has no per-message headers); payload-location correlation IDs are injected for both brokers.

---

*Derived from MockServer's documentation, [AsyncAPI Broker
Mocking](https://www.mock-server.com/mock_server/asyncapi_messaging.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
