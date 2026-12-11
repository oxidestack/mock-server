# Simular brokers de mensajes con AsyncAPI

<!-- languages:begin -->
[English](../../../guide/asyncapi.md) · [Русский](../../ru/guide/asyncapi.md) · [中文](../../zh/guide/asyncapi.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/asyncapi.md: ff27cc0ac8b8 -->

Cuando el código bajo prueba habla con Kafka, MQTT o RabbitMQ, mock-server puede hacer de la otra parte de la
conversación a partir de un documento AsyncAPI: publica mensajes de ejemplo de cada canal en un broker real, para que un
consumidor tenga algo que leer, y se suscribe a los canales y registra lo que publica tu código, para que una prueba
pueda verificarlo. El mismo documento también puede convertirse en expectativas HTTP normales, una por canal, cuando no
interviene ningún broker.

```mermaid
sequenceDiagram
    accTitle: mock-server publica en un broker de mensajes y registra de él para una prueba
    participant T as Tu prueba
    participant M as mock-server
    participant B as Broker
    participant C as Código bajo prueba
    T->>M: PUT /mockserver/asyncapi (spec, brokerConfig)
    M->>B: publica un ejemplo en orders.created
    M->>B: se suscribe a orders.created
    M-->>T: 201 Created
    B->>C: el mensaje de ejemplo
    C->>B: publica un evento de pedido
    B->>M: el evento de pedido, registrado
    T->>M: PUT /mockserver/asyncapi/verify
    M-->>T: 202 Accepted
```

El broker lo pones tú: un clúster de Kafka, un broker MQTT o RabbitMQ, normalmente arrancado en un contenedor junto al
servidor. mock-server se conecta a él como cliente. Los ejemplos de esta página siguen los eventos de pedido de una
pequeña tienda en línea: cuando un cliente hace un pedido, el servicio de pedidos lo publica en el canal
`orders.created`, y el servicio de almacén lo consume.

## Cargar una especificación

Envía el documento AsyncAPI, 2.x o 3.x, en YAML o JSON, a `PUT /mockserver/asyncapi`. Sin ningún ajuste de broker, el
servidor lee el documento e informa de lo que encontró, lo que es una forma rápida de comprobar una especificación antes
de conectar un broker:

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

Solo se carga una especificación a la vez: cargar otra reemplaza a la anterior y cierra sus conexiones. Un documento que
no se puede interpretar recibe `400` con el mensaje del intérprete y no deja ninguna especificación cargada.

## Publicar mensajes de ejemplo en un broker

Para alimentar a un consumidor, envuelve la especificación en un objeto con un `brokerConfig` que nombre el broker. El
servidor se conecta, publica un mensaje de ejemplo en cada canal y mantiene la conexión abierta. Esto carga la misma
especificación contra un broker MQTT en `localhost:1883`:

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

Estos ejemplos necesitan un broker, por lo que la comprobación de ejemplos de la página no los ejecuta. `spec` contiene
el documento como un objeto JSON (las pestañas de Java y de la API REST) o como una cadena de YAML o JSON (las pestañas
de JavaScript y Python leen la especificación de [Cargar una especificación](#cargar-una-especificación), guardada como
`order-events.yaml`). La respuesta ahora cuenta las conexiones:

```text
  "publishers" : 1,
  "subscribers" : 0
```

Un consumidor suscrito a `orders.created` recibe el ejemplo:

```text
orders.created {"orderId":"order-7","sku":"42","quantity":2}
```

Para publicar de nuevo mientras se ejecuta la prueba, fija `publishIntervalMillis`: el servidor publica entonces los
ejemplos de cada canal a ese intervalo hasta que se reemplace la especificación o se reinicie el servidor. Fija
`publishOnLoad` a `false` para conectar sin publicar al cargar.

Para usar Kafka o RabbitMQ en su lugar, nómbralos en `brokerConfig`; una configuración puede nombrar varios brokers, y el
servidor publica entonces en cada uno:

```json
{
  "kafkaBootstrapServers": "localhost:9092",
  "amqpUri": "amqp://guest:guest@localhost:5672",
  "mqttBrokerUrl": "tcp://localhost:1883"
}
```

Cuando el servidor no puede conectar, la carga falla con `500 Internal Server Error`, la causa va al registro del
servidor (`Failed to connect to MQTT broker: tcp://localhost:1883`) y no queda ninguna especificación cargada. Cuando
conecta pero falla una publicación, por ejemplo un mensaje de RabbitMQ que no llega a ninguna cola, la especificación se
carga igualmente y la respuesta lleva el fallo en `validationIssues`, con el contexto `publish_on_load`.

## Registrar y verificar lo que publica tu código

Fija `"consume": true` en `brokerConfig` y el servidor también se suscribe a todos los canales de la especificación,
guardando cada mensaje que llega: su carga útil, clave y cabeceras, la hora de llegada y si encaja con el esquema del
canal.

```json
{ "mqttBrokerUrl": "tcp://localhost:1883", "consume": true }
```

Después ejecuta el código bajo prueba. Aquí lo sustituyen dos eventos de pedido, publicados con el cliente de línea de
comandos de Mosquitto; el primero tiene una cantidad que el esquema no permite:

```bash nocheck
mosquitto_pub -t orders.created -m '{"orderId":"order-8","sku":"42","quantity":0}'
mosquitto_pub -t orders.created -m '{"orderId":"order-9","sku":"17","quantity":1}'
```

### Verificar que se publicó un mensaje

`PUT /mockserver/asyncapi/verify` cuenta los mensajes registrados de un canal que cumplen los criterios que des. Responde
`202 Accepted` cuando la cuenta es la que pediste, y `406 Not Acceptable` con el motivo como texto cuando no lo es. Esto
comprueba que se publicó exactamente un pedido del producto 42:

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

Los criterios, todos opcionales salvo `channel`:

- `payloadSubstring` cuenta los mensajes cuya carga útil contiene el texto.
- `payloadJsonPath` con `expectedValue` cuenta los mensajes cuya carga útil JSON tiene ese valor en esa ruta. La ruta son
  nombres de campo unidos por puntos (`customer.address.city`); el valor se compara como texto, de modo que un número se
  escribe como cadena (`"quantity"` con `"2"`). Una ruta sin `expectedValue` no filtra.
- `count` contiene `atLeast`, `atMost` o `exactly`, cada uno un número entero desde 0; si hay varios, se comprueban
  juntos. Sin `count`, la comprobación es `atLeast: 1`.

Una verificación fallida dice qué buscaba y qué encontró:

```text
expected at least 1 message(s) matching channel 'orders.created' with payload containing 'order-10' but found 0
```

### Verificar que no se publicó nada

Una cuenta de cero comprueba que un mensaje no salió, por ejemplo que un pago cancelado no publica ningún pedido:

```json
{ "channel": "orders.created", "payloadJsonPath": "orderId", "expectedValue": "order-10", "count": { "exactly": 0 } }
```

### Errores en una verificación

El servidor rechaza una verificación que no puede leer con `400 Bad Request` y un `error` JSON que nombra el problema, en
lugar de comprobar algo distinto de lo que querías. Una cuenta fuera de `count` es uno de esos errores:

```bash status=400
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/verify -d '{"channel": "orders.created", "atMost": 0}'
```

```text
{"error":"'atMost' must be inside \"count\", e.g. {\"channel\":\"orders\",\"count\":{\"atMost\":1}}"}
```

Un campo desconocido, un cuerpo sin `channel` y una cuenta que no es un número entero desde 0 se rechazan de la misma
forma.

### Qué se registra

El servidor se suscribe después de haber publicado al cargar. Que registre o no sus propios ejemplos depende por tanto
del broker: los suscriptores de MQTT y RabbitMQ solo ven lo que llega después de suscribirse, de modo que los ejemplos
del momento de la carga no se registran, mientras que el suscriptor de Kafka, un grupo de consumidores nuevo, lee cada
topic desde su offset más antiguo y los registra, junto con cualquier otra cosa que el topic ya contuviera. Los ejemplos
publicados por `publishIntervalMillis` después de la suscripción se registran en todos los brokers. Verifica con
criterios que distingan los mensajes de tu código de los ejemplos (`payloadJsonPath` sobre un campo que el ejemplo no
comparta), o deja `consume` desactivado en los brokers que solo alimentas.

Cada canal conserva sus últimos 1000 mensajes y descarta los más antiguos; la propiedad del servidor
[`asyncRecordedMessageMaxEntries`](configuration.md) cambia el número.

## Ver lo que se registró

`GET /mockserver/asyncapi` muestra la especificación cargada, sus conexiones y cada mensaje registrado, cada uno
comprobado contra el esquema de su canal. Tras los dos eventos de pedido de arriba:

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

Un mensaje registrado lleva también `key` (Kafka) y `headers` cuando los tiene. Desde Java, `asyncApiStatus()` devuelve el
mismo documento como cadena. El [panel](../../../guide/dashboard.md) lo muestra como la vista **Async**.

## Servir ejemplos de canales por HTTP

Cuando una prueba solo necesita las cargas de ejemplo, sin ningún broker, `PUT /mockserver/asyncapi/http` convierte cada
canal en una expectativa: un `GET` sobre una ruta formada con el nombre del canal, con los puntos convertidos en barras,
que responde `200` con el ejemplo del canal como JSON. `channelPathPrefix` pone las rutas bajo un prefijo:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/asyncapi/http -d '{
  "spec": "asyncapi: 3.0.0\nchannels:\n  orders.created:\n    messages:\n      orderCreated:\n        payload:\n          type: object\n          properties:\n            orderId: { type: string }\n            quantity: { type: integer, minimum: 1 }\n            placedAt: { type: string, format: date-time }\n",
  "channelPathPrefix": "/events"
}'
```

El servidor responde `201 Created` con las expectativas que creó, y el ejemplo queda a una petición de distancia:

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

El cuerpo también puede ser el documento a secas, sin prefijo. Dos canales que obtendrían la misma ruta se distinguen
con `/2`, `/3` y así sucesivamente. Un documento sin canales, o que no se puede interpretar, recibe `400` con un `error`
JSON. Son expectativas normales, independientes de la especificación cargada con `PUT /mockserver/asyncapi`, y un reinicio
las borra como a cualquier otra.

## Cómo se crean los mensajes de ejemplo

Para cada mensaje de un canal, el servidor toma el primer ejemplo que da el documento:

| AsyncAPI | Dónde se leen los ejemplos |
| --- | --- |
| 2.x | la operación `publish` del canal, si no su operación `subscribe`: `message.payload.example`, luego `message.examples[].payload`; cada variante de `message.oneOf` es un mensaje propio |
| 3.x | cada mensaje bajo `channels.<name>.messages`, siguiendo un `$ref` local (`#/components/messages/orderCreated`): `examples[].payload` |

A un mensaje sin ejemplo se le construye uno a partir de su esquema de carga útil:

| Esquema | Valor |
| --- | --- |
| `default`, si no el primero de `enum`, si no `const` | ese valor |
| `object` (o un esquema con `properties`) | cada propiedad, construida de la misma forma |
| `array` | un elemento, o `minItems` elementos |
| `string` con `format` | `date-time` `2024-01-01T00:00:00Z`, `date` `2024-01-01`, `time` `00:00:00Z`, `email` `user@example.com`, `uri` o `url` `https://example.com`, `uuid` `00000000-0000-0000-0000-000000000000`, `ipv4` `127.0.0.1`, `ipv6` `::1` |
| `string` con `pattern` | `user@example.com` cuando el patrón contiene `@`, `12345` cuando contiene `\d` o `^[0-9]` |
| otra `string` | `"string"`, o `s` repetida `minLength` veces cuando eso es más largo |
| `integer` | `minimum`, o uno por encima de `exclusiveMinimum`; si no, `0` |
| `number` | `minimum`, o `0.1` por encima de `exclusiveMinimum`; si no, `0.0` |
| `boolean` | `false` |
| sin `type` | `{}` |

Un `$ref` dentro de un esquema de carga útil no se sigue. Un mensaje sin ejemplo ni esquema se publica como `{}`.

### Comprobaciones de esquema

Cuando un canal tiene un esquema de carga útil, el servidor comprueba sus mensajes contra él como JSON Schema (draft 7, o
el draft que nombre el `$schema` del esquema: 4, 6 o 2019-09):

- al cargar, el ejemplo que publicará y el primer ejemplo de cada mensaje: un fallo se lista en `validationIssues` en la
  respuesta, con el contexto `generated_example` o `first_message_example`, y la especificación se carga igualmente;
- cada mensaje registrado: `schemaValid`, y `schemaErrors` cuando es `false`, en el estado.

## Brokers

### Kafka

- Un canal es un topic; el productor del servidor lo crea en la primera publicación cuando el broker lo permite.
- El binding de mensaje `bindings.kafka.key` fija la clave del registro: una cadena o un número, o un esquema cuyo
  `const`, `example` o primera entrada de `examples` es la clave. Los registros con clave van a la partición a la que
  la clave se asigna por hash.
- El suscriptor se une al grupo de consumidores `kafkaGroupId` (por defecto `mockserver-async-consumer`) y lee desde el
  offset más antiguo.
- **Avro.** Con `"kafkaValueFormat": "avro"` el servidor escribe y lee valores en el formato de cable de Confluent (un
  byte mágico y el id del esquema antes de los datos Avro), y registra los valores consumidos decodificados a JSON. Con
  `kafkaSchemaRegistryUrl` registra el esquema al publicar y busca los esquemas por id al consumir. Sin registro usa
  `avroSchema`, enviado en línea, con el id `avroSchemaId` (por defecto `1`); un mensaje consumido con otro id se
  registra como texto en bruto con una advertencia en el registro, ya que datos Avro decodificados con el esquema
  equivocado darían valores erróneos sin ningún error.
- **Seguridad.** `kafkaSecurity` fija `securityProtocol` (`PLAINTEXT`, `SSL`, `SASL_PLAINTEXT`, `SASL_SSL`),
  `saslMechanism` (`GSSAPI`, `PLAIN`, `SCRAM-SHA-256`, `SCRAM-SHA-512`, `OAUTHBEARER`) y los almacenes de claves:
  `sslTruststoreLocation`, `sslTruststorePassword`, `sslKeystoreLocation`, `sslKeystorePassword`, `sslKeyPassword`.
  Cualquier otro campo se rechaza con `400`. El inicio de sesión SASL no se acepta por el plano de control: se fija al
  arrancar el servidor ([Configuración SASL JAAS de Kafka](configuration.md)), y una petición SASL debe usar los brokers
  fijados al arrancar, omitiendo `kafkaBootstrapServers` o nombrando los mismos.

### MQTT

- Un canal es un topic. El esquema de la URL es `tcp`, `ssl`, `ws` o `wss`.
- `mqttProtocolVersion` es `3` (MQTT 3.1.1, el valor por defecto) o `5`. Solo MQTT 5 lleva cabeceras de mensaje, como
  propiedades de usuario, y registra las que recibe como `headers`.
- Los mensajes se publican con `mqttQos` (por defecto `1`), salvo que el `bindings.mqtt.qos` del canal diga otra cosa;
  `bindings.mqtt.retain: true` los publica retenidos.
- Los ids de cliente son `mqttClientId` con `-pub` y `-sub` añadidos; por defecto `mockserver-mqtt-pub` y
  `mockserver-mqtt-sub`.
- `mqttSecurity` contiene `username`, `password` y `sslProperties`, un mapa de ajustes TLS cuyas claves son
  `com.ibm.ssl.` seguido de `protocol`, `keyStore`, `keyStorePassword`, `keyStoreType`, `trustStore`,
  `trustStorePassword`, `trustStoreType`, `enabledCipherSuites`, `clientAuthentication` y similares
  (`{"com.ibm.ssl.trustStore": "/certs/broker.jks", "com.ibm.ssl.trustStorePassword": "changeit"}`). Cualquier otra
  clave hace fallar la carga.
- El `channel` de una verificación puede ser un filtro de topics: `orders/+` o `orders/#` cuenta los mensajes
  registrados en cada topic con el que coincide.
- Una conexión perdida no se restablece: carga la especificación de nuevo.

### RabbitMQ (AMQP 0-9-1)

Adónde van los mensajes de un canal y de dónde se leen depende del `bindings.amqp` del canal:

| Binding del canal | Se publica en | Se consume de |
| --- | --- | --- |
| ninguno | el exchange por defecto, routing key = nombre del canal | la cola con el nombre del canal, declarada duradera |
| `is: queue` | el exchange por defecto, routing key = `queue.name` (o el nombre del canal), con la cola declarada | esa cola, duradera salvo `queue.durable: false` |
| `is: routingKey`, con `exchange.name` | ese exchange (declarado con `exchange.type`, por defecto `direct`, duradero salvo `exchange.durable: false`), routing key = `routingKey` o el nombre del canal | una cola privada que el servidor declara y enlaza al exchange con esa clave |
| `is: routingKey`, sin exchange | el exchange por defecto, routing key = `routingKey` o el nombre del canal | la cola de ese nombre |

- Las publicaciones usan confirmaciones del publicador (publisher confirms) y son `mandatory`, de modo que un mensaje que
  no llega a ninguna cola se informa como fallo en lugar de descartarse. Es una extensión de RabbitMQ a AMQP, y RabbitMQ
  es el broker contra el que se prueba el servidor.
- Los URI `amqps://` usan TLS con el almacén de confianza por defecto del servidor, con el nombre de host comprobado.
- Una conexión perdida se recupera cada 5 segundos.

### Ids de correlación

Un mensaje cuyo `correlationId` (en línea, o un `$ref` a `#/components/correlationIds/...`) tiene un `location` recibe un
UUID nuevo en cada publicación:

- `$message.payload#/meta/correlationId` lo fija en la carga útil en ese JSON Pointer, creando los objetos por el
  camino: `{"orderId":"order-7","meta":{"correlationId":"020fc98e-a394-48ee-8ccf-263275c8ba23"}}`.
- `$message.header#/correlationId` lo envía como cabecera con ese nombre, en Kafka, RabbitMQ y MQTT 5.

## Reiniciar y recargar

`PUT /mockserver/reset` descarga la especificación, deja de publicar, cierra todas las conexiones con brokers y descarta
los mensajes registrados; lo mismo hace detener el servidor. Un reinicio espera como máximo 5 segundos a que se cierren
las conexiones, de modo que un broker lento no retrase el desmontaje de una prueba; el resto se cierran en segundo plano.
La siguiente carga, o una carga que reemplaza una especificación, espera primero hasta 30 segundos a que las conexiones
antiguas terminen de cerrarse, para que un cliente MQTT nuevo nunca choque con uno antiguo que use el mismo id de
cliente.

## Referencia

### `brokerConfig`

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `kafkaBootstrapServers` | la propiedad `asyncKafkaBootstrapServers` | Brokers de Kafka, `host:port[,host:port]` |
| `kafkaGroupId` | `mockserver-async-consumer` | El grupo de consumidores al que se une el suscriptor |
| `kafkaValueFormat` | `json` | `json` o `avro` |
| `kafkaSchemaRegistryUrl` | ninguno | Confluent Schema Registry, para `avro` |
| `avroSchema` | ninguno | El esquema Avro, una cadena o un objeto JSON, para `avro` sin registro |
| `avroSchemaId` | `1` | El id de esquema que se escribe y se espera sin registro |
| `kafkaSecurity` | ninguno | Véase [Kafka](#kafka) |
| `mqttBrokerUrl` | la propiedad `asyncMqttBrokerUrl` | URL `tcp://`, `ssl://`, `ws://` o `wss://` |
| `mqttClientId` | ninguno: los ids son `mockserver-mqtt-pub` y `mockserver-mqtt-sub` | Prefijo de los ids de cliente, con `-pub` y `-sub` añadidos |
| `mqttQos` | `1` | `0`, `1` o `2` |
| `mqttProtocolVersion` | `3` | `3` (3.1.1) o `5` |
| `mqttSecurity` | ninguno | Véase [MQTT](#mqtt) |
| `amqpUri` | la propiedad `asyncAmqpUri` | `amqp://user:password@host:5672/vhost` o `amqps://…` |
| `publishOnLoad` | `true` | Publicar los ejemplos de cada canal al cargar la especificación |
| `publishIntervalMillis` | `0` (desactivado) | Publicarlos de nuevo a este intervalo; un ciclo fallido se registra y el siguiente se ejecuta |
| `consume` | `false` | Suscribirse a cada canal y registrar lo que llega |

Las tres direcciones de broker recurren a propiedades del servidor fijadas al arrancar
([Configuración de la mensajería asíncrona](configuration.md)) cuando `brokerConfig` las omite; una especificación a
secas, sin envoltorio, no conecta con ningún broker. Un valor no admitido (`mqttProtocolVersion: 4`,
`kafkaValueFormat: protobuf`) recibe `400`.

### Endpoints

| Petición | Respuesta |
| --- | --- |
| `PUT /mockserver/asyncapi` | `201` y un resumen de la especificación y sus conexiones; `400` para un documento o configuración inutilizables, con un `error` JSON; `500` cuando no se puede llegar a un broker |
| `GET /mockserver/asyncapi` | `200` y el estado: especificación, canales con `exampleCount`, conexiones, `recordedMessages`, `validationIssues` y `lastPublishFailure` cuando falló una publicación; `{"loaded": false, ...}` cuando no hay especificación cargada |
| `PUT /mockserver/asyncapi/verify` | `202` verificado; `406` no, con el motivo como texto; `400` para una verificación que no puede leer |
| `PUT /mockserver/asyncapi/http` | `201` y las expectativas creadas; `400` con un `error` JSON |
| `PUT /mockserver/reset` | borra todo lo anterior |

El cliente de Java envuelve los tres primeros como `loadAsyncApi(String)`, `asyncApiStatus()` y
`verifyAsyncMessage(String)`, que lanza un `AssertionError` ante un `406`. Los demás clientes envían las peticiones como
se muestra en sus pestañas.

### Verificación

| Campo | Significado |
| --- | --- |
| `channel` | Obligatorio. El canal; para MQTT, también un filtro de topics |
| `payloadSubstring` | Contar solo las cargas que contienen este texto |
| `payloadJsonPath` | Ruta separada por puntos dentro de una carga JSON, usada con `expectedValue` |
| `expectedValue` | El valor en `payloadJsonPath`, como texto |
| `count` | `atLeast`, `atMost`, `exactly`: números enteros desde 0; por defecto `{"atLeast": 1}` |

### Lo que no se lee de una especificación

- Esquemas de seguridad: fija las credenciales del broker en `kafkaSecurity` y `mqttSecurity`.
- Bindings de Kafka distintos de la clave del mensaje, como las particiones y la configuración del topic.
- Un `$ref` dentro de un esquema de carga útil, y las referencias a otros archivos.
- Cargas Protobuf: `kafkaValueFormat` es `json` o `avro`.

La simulación de brokers se ejecuta dentro del servidor, dirigida por el plano de control; no hay una biblioteca de ella
que incrustar en un proceso de prueba.

## Adónde ir después

| Para | Lee |
| --- | --- |
| simular las API HTTP junto a los brokers | [OpenAPI y WSDL](../../../guide/openapi.md), [GraphQL](../../../guide/graphql.md) |
| arrancar el servidor y un broker en cada ejecución de pruebas | [Testcontainers](../../../guide/testcontainers.md) |
| fijar los valores por defecto de los brokers y el límite de mensajes registrados al arrancar | [Configuración de la mensajería asíncrona](configuration.md) |
| ver en vivo la especificación y los mensajes registrados | [Panel](../../../guide/dashboard.md) |
