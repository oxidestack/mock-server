# Simular DNS

<!-- languages:begin -->
[English](../../../guide/dns.md) · [Русский](../../ru/guide/dns.md) · [中文](../../zh/guide/dns.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/dns.md: 5d7ec6f58b9d -->

mock-server puede responder consultas DNS en un puerto UDP, a partir de expectativas que creas y verificas con la misma
API que las HTTP. Úsalo cuando el código bajo prueba resuelve nombres por sí mismo: para apuntar un nombre de host a un
doble de prueba, para servir los registros MX o SRV que consulta un cliente, o para hacer que una resolución falle y
ver qué hace el código.

<!-- example-env: MOCKSERVER_DNS_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: Una prueba simula una resolución DNS y la verifica
    participant T as Tu prueba
    participant M as mock-server
    participant C as Código bajo prueba
    T->>M: PUT /mockserver/expectation, dnsName inventory.example.com
    M-->>T: 201 Created
    T->>C: ejecutar el escenario
    C->>M: consulta UDP: inventory.example.com, tipo A
    M-->>C: inventory.example.com A 10.0.0.42
    T->>M: PUT /mockserver/verify, dnsName inventory.example.com
    M-->>T: 202 Accepted
```

Los ejemplos de esta página siguen un único escenario: el código bajo prueba encuentra su servicio de inventario
resolviendo `inventory.example.com`, y la prueba apunta ese nombre a `10.0.0.42`.

## Activar DNS

El listener DNS está desactivado por defecto. Pon `dnsEnabled` en `true` y `dnsPort` en el puerto UDP en el que debe
escuchar. Con la imagen, publica ese puerto como UDP:

```sh
docker run --rm -p 1080:1080 -p 5053:5053/udp \
  -e MOCKSERVER_DNS_ENABLED=true -e MOCKSERVER_DNS_PORT=5053 \
  quay.io/oxidestack/mock-server:9.2.1
```

Desde pruebas Java, configura ambos en el `Configuration` con el que el [lanzador Java](../../../java-launcher.md)
inicia el servidor:

```java
import static org.mockserver.configuration.Configuration.configuration;

ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    configuration().dnsEnabled(true).dnsPort(5053)
);
```

Si `dnsPort` se deja en `0`, el servidor elige un puerto libre. Léelo del estado del servidor:

```bash
curl -s -X PUT http://localhost:1080/mockserver/status | jq .dnsPort
```

La respuesta de estado incluye `dnsPort` solo mientras DNS está activado. El log de arranque también nombra el puerto:
`DNS mock server started on port: 53053`. Con el lanzador Java, `getDnsPort()` no puede leer el puerto (el servidor se
ejecuta como un proceso propio) y lanza `UnsupportedOperationException`: lee el estado, o fija un `dnsPort`.

El listener DNS se enlaza a la dirección que indica `localBoundIP`, igual que el puerto HTTP, o a todas las direcciones
si no está definida. Atiende solo UDP.

## Responder una resolución

El matcher de una expectativa DNS tiene un `dnsName` y, opcionalmente, un `dnsType` y un `dnsClass`; su acción es un
`dnsResponse` con los registros a responder. Esta responde la consulta `A` de `inventory.example.com`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.DnsRecord.aRecord;
import static org.mockserver.model.DnsRecordType.A;
import static org.mockserver.model.DnsRequestDefinition.dnsRequest;
import static org.mockserver.model.DnsResponse.dnsResponse;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(dnsRequest("inventory.example.com", A))
    .respondWithDns(
        dnsResponse()
            .withAnswerRecord(aRecord("inventory.example.com", "10.0.0.42"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.respondWithDns(
  { dnsName: 'inventory.example.com', dnsType: 'A' },
  { answerRecords: [{ name: 'inventory.example.com', type: 'A', value: '10.0.0.42' }] },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import MockServerClient, DnsRecord, DnsRequestDefinition, DnsResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    DnsRequestDefinition.dns_request("inventory.example.com", dns_type="A")
).respond_with_dns(
    DnsResponse(answer_records=[DnsRecord.a_record("inventory.example.com", "10.0.0.42")])
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com", "dnsType": "A" },
  "dnsResponse": {
    "answerRecords": [
      { "name": "inventory.example.com", "type": "A", "value": "10.0.0.42" }
    ]
  }
}'
```

<!-- /tabs -->

El matcher va bajo `httpRequest`, como todo matcher de peticiones: un `dnsName` en él es lo que lo convierte en un
matcher DNS. Los métodos `respondWith…` del cliente Node responden una sola vez salvo que se les dé un `times`, de ahí
el `{ unlimited: true }`; cualquier otra vía omite `times` y la expectativa responde a toda consulta que coincida.

Consulta al listener, aquí en el puerto 5053:

```sh nocheck
dig @127.0.0.1 -p 5053 inventory.example.com A +noall +answer
```

```text
inventory.example.com.	300	IN	A	10.0.0.42
```

Cómo se compara una consulta:

- `dnsName` se compara sin distinguir mayúsculas y se ignora un punto final en cualquiera de los lados: la consulta
  `INVENTORY.example.com.` coincide.
- `dnsType` y `dnsClass`, cuando se definen, deben ser iguales a los de la consulta; si se omiten, coincide cualquier
  tipo o clase.
- `"not": true` en el matcher lo invierte, como en un matcher HTTP.
- Solo se responde la primera pregunta de una consulta.
- Una consulta que ninguna expectativa cumple se responde con `NXDOMAIN`; también la consulta `AAAA` de un nombre cuya
  única expectativa es para `A`.

Las prioridades, `times` y `timeToLive` funcionan como en cualquier expectativa
([Crear expectativas](creating-expectations.md)).

## Apuntar el código bajo prueba

El código bajo prueba tiene que enviar sus consultas al listener:

- un resolvedor que tu código o su biblioteca te deje configurar: un resolvedor personalizado en Java o Go,
  `dns.setServers(['127.0.0.1:5053'])` en Node.js;
- en un contenedor, el listener en el puerto 53 y `/etc/resolv.conf` con su dirección, ya que `resolv.conf` no puede
  nombrar un puerto (consulta [Puertos por debajo de 1024](#puertos-por-debajo-de-1024) para ejecutarlo en el 53).

## Servir otros registros

Un `dnsResponse` tiene tres listas de registros, `answerRecords`, `authorityRecords` y `additionalRecords`, y un
`responseCode`, `NOERROR` si se omite. Cada registro tiene un `name`, un `type`, un `dnsClass` (`IN` si se omite), un
`ttl` en segundos (`300` si se omite) y los campos de su tipo:

| `type` | Campos | Factoría Java |
| --- | --- | --- |
| `A` | `value`: una dirección IPv4 | `DnsRecord.aRecord(name, ip)` |
| `AAAA` | `value`: una dirección IPv6 | `DnsRecord.aaaaRecord(name, ip)` |
| `CNAME` | `value`: el nombre canónico | `DnsRecord.cnameRecord(name, cname)` |
| `MX` | `priority`, `value`: el intercambiador de correo | `DnsRecord.mxRecord(name, priority, exchange)` |
| `SRV` | `priority`, `weight`, `port`, `value`: el destino | `DnsRecord.srvRecord(name, priority, weight, port, target)` |
| `TXT` | `value`: el texto | `DnsRecord.txtRecord(name, text)` |
| `PTR` | `value`: el nombre al que apunta | `DnsRecord.ptrRecord(name, pointer)` |

El servicio de inventario publica también un registro SRV, que indica en qué puerto escucha; el registro `A` del
destino va en la sección adicional, de modo que el cliente no necesita una segunda consulta:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "_inventory._tcp.example.com", "dnsType": "SRV" },
  "dnsResponse": {
    "answerRecords": [
      { "name": "_inventory._tcp.example.com", "type": "SRV",
        "priority": 10, "weight": 5, "port": 8080, "value": "inventory.example.com" }
    ],
    "additionalRecords": [
      { "name": "inventory.example.com", "type": "A", "value": "10.0.0.42", "ttl": 30 }
    ]
  }
}'
```

```sh nocheck
dig @127.0.0.1 -p 5053 _inventory._tcp.example.com SRV +noall +answer +additional
```

```text
_inventory._tcp.example.com. 300 IN	SRV	10 5 8080 inventory.example.com.
inventory.example.com.	30	IN	A	10.0.0.42
```

Un valor TXT de más de 255 bytes, como una clave DKIM, se divide en varias cadenas de caracteres, como exige DNS; los
resolvedores las vuelven a unir.

## Hacer que una resolución falle

Pon `responseCode` en el fallo que debe ver el código bajo prueba: `NXDOMAIN` (el nombre no existe), `SERVFAIL`,
`REFUSED`, `NOTIMP` o `FORMERR`. Para probar qué ocurre cuando el nombre del servicio de inventario deja de resolverse:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com" },
  "dnsResponse": { "responseCode": "SERVFAIL" },
  "priority": 10,
  "times": { "remainingTimes": 1 }
}'
```

Con una prioridad mayor y un solo uso, esto responde `SERVFAIL` a la siguiente resolución, y las posteriores obtienen
de nuevo la dirección: se puede comprobar que el código bajo prueba reintenta.

Una expectativa cuyos registros no se pueden escribir como DNS también responde `SERVFAIL`, y el motivo va al log: una
dirección IP que no se interpreta, un registro `A` con una dirección IPv6, una etiqueta de más de 63 bytes, un nombre
de más de 255. Un error en un registro nunca se convierte en una respuesta que parezca correcta.

## Verificar las resoluciones

El servidor registra cada consulta DNS, así que una verificación puede contarlas. El matcher es el de la expectativa:

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationTimes.atLeast;

mockServer.verify(dnsRequest("inventory.example.com", A), atLeast(1));
```

**JavaScript**

```javascript
// at least once
await mockServer.verify({ dnsName: 'inventory.example.com', dnsType: 'A' }, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    DnsRequestDefinition.dns_request("inventory.example.com", dns_type="A"),
    VerificationTimes.at_least(1),
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "dnsName": "inventory.example.com", "dnsType": "A" },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

La comprobación de la página no ejecuta el ejemplo REST, ya que no puede enviar antes una consulta DNS. Para ver las
propias consultas, recupéralas con un matcher DNS; una recuperación sin matcher lista solo peticiones HTTP:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "dnsName": "inventory.example.com" }'
```

```text
[ {
  "dnsClass" : "IN",
  "dnsName" : "inventory.example.com.",
  "dnsType" : "A"
} ]
```

## Respuestas grandes

El listener responde solo por UDP. Una respuesta mayor que el límite UDP del cliente, 512 bytes o el tamaño mayor que
el cliente ofrece mediante EDNS(0) (normalmente 4096), se envía con tantos registros completos como quepan y la marca
TC (truncated) activada. Un resolvedor reintenta una respuesta truncada por TCP, que el servidor no atiende, así que el
reintento falla. Mantén la respuesta por debajo del límite, o usa un cliente que ofrezca EDNS(0).

## Cuando el servidor no arranca

Si DNS está activado y el puerto UDP no puede enlazarse, el servidor no arranca sin DNS: cierra el puerto HTTP que
había abierto y registra una línea que nombra el puerto y la causa:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: BindException: Address already in use)
```

El texto posterior a `underlying error:` depende de la plataforma; busca `Address already in use` o
`Permission denied`. Un `dnsPort` que no es en absoluto un número de puerto, por ejemplo mayor que 65535, falla del
mismo modo, con `its server could not start on UDP port …`.

El binario y la imagen terminan con un estado distinto de cero, así que un contenedor se detiene (en Kubernetes se
reinicia y luego muestra `CrashLoopBackOff`). Un servidor iniciado desde pruebas Java mediante el lanzador Java falla
al arrancar con `org.mockserver.netty.dns.DnsStartupException`, con el mismo mensaje.

### El puerto está en uso

- **Los servicios DNS propios del host.** El puerto 53 suele estar ocupado por el resolvedor del host (systemd-resolved,
  dnsmasq). El puerto 5353 es mDNS: está en uso en macOS y en los hosts Linux que ejecutan Avahi.
- **Una aplicación que escucha solo en IPv4, en macOS.** macOS permitiría al servidor enlazar el puerto junto a ella,
  pero las consultas a `127.0.0.1` llegarían a esa aplicación, así que el servidor rechaza el puerto; el error nombra el
  conflicto y da un comando `lsof` que encuentra la aplicación.
- **Otro servidor de la misma configuración**: forks de pruebas en paralelo que comparten un mismo
  `mockserver.dnsPort`, o varias instancias en un host. Todos menos el primero fallan. Da a cada uno su propio puerto, o
  usa `0`.

### Puertos por debajo de 1024

En Linux, solo root puede enlazar un puerto por debajo de 1024, como el 53, salvo que
`net.ipv4.ip_unprivileged_port_start` lo permita. La imagen se ejecuta como un usuario distinto de root. Docker pone ese
límite en `0` dentro de un contenedor, así que el puerto 53 normalmente funciona allí; falla con `--network host`, o
donde el límite sea 1024. El error lo dice entonces y enumera las salidas:

- escuchar en un puerto de 1024 o superior y publicarlo como el puerto que quieras: `dnsPort=5053` con `-p 53:5053/udp`;
- ejecutar como root: `--user 0`;
- bajar el límite: `--sysctl net.ipv4.ip_unprivileged_port_start=53`.

Añadir la capacidad `NET_BIND_SERVICE` con `--cap-add` no ayuda: Docker no la concede a un usuario distinto de root.

## Referencia

| Propiedad | Valor por defecto | Qué establece |
| --- | --- | --- |
| `dnsEnabled` | `false` | si el listener DNS se ejecuta |
| `dnsPort` | `0` (un puerto libre) | su puerto UDP |

Cada una es también una variable de entorno (`MOCKSERVER_DNS_ENABLED`, `MOCKSERVER_DNS_PORT`), una propiedad del
sistema (`-Dmockserver.dnsEnabled=true`) y una línea del archivo de propiedades ([Configuración](configuration.md)).

| Campo del matcher | Significado |
| --- | --- |
| `dnsName` | el nombre consultado, comparado sin distinguir mayúsculas ni el punto final; obligatorio |
| `dnsType` | `A`, `AAAA`, `CNAME`, `MX`, `SRV`, `TXT` o `PTR`; cualquiera si se omite |
| `dnsClass` | `IN`, `CH`, `HS` o `ANY`; cualquiera si se omite |
| `not` | `true` invierte la coincidencia |

| Campo de `dnsResponse` | Significado |
| --- | --- |
| `answerRecords`, `authorityRecords`, `additionalRecords` | los registros de cada sección, como en [Servir otros registros](#servir-otros-registros) |
| `responseCode` | `NOERROR` (por defecto), `FORMERR`, `SERVFAIL`, `NXDOMAIN`, `NOTIMP` o `REFUSED` |

El JSON completo de una expectativa está en la [referencia de la API](api.md).
