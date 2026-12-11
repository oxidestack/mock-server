# HTTP/3

<!-- languages:begin -->
[English](../../../guide/http3.md) · [Русский](../../ru/guide/http3.md) · [中文](../../zh/guide/http3.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/http3.md: 42acf3fd96f9 -->

mock-server puede responder a peticiones HTTP/3, transportadas sobre QUIC en un puerto UDP, con las mismas expectativas (expectations) que responden a HTTP/1.1 y HTTP/2 en su puerto TCP. Actívalo cuando el código bajo prueba sea un cliente HTTP/3, o cuando deba descubrir HTTP/3 mediante una cabecera `Alt-Svc` y pasarse a él. La compatibilidad con HTTP/3 es **experimental**: está desactivada hasta que le des un puerto, y sus ajustes aún pueden cambiar entre versiones.

<!-- example-env: MOCKSERVER_HTTP3_PORT=8443 -->

```mermaid
flowchart TD
    accTitle: Un único almacén de expectativas atiende el puerto TCP y el puerto HTTP/3
    accDescr: Un cliente llama primero al puerto TCP, lee la cabecera alt-svc y luego envía sus siguientes peticiones por QUIC al puerto UDP; ambos puertos usan las mismas expectativas y peticiones registradas.
    C[Cliente HTTP] -->|"GET /prices/42 por TCP, puerto 1080"| T[Listener TCP: HTTP/1.1, HTTP/2]
    T -->|"200 OK, alt-svc: h3=&quot;:8443&quot;"| C
    C -->|"GET /prices/42 por QUIC, puerto UDP 8443"| Q[Listener HTTP/3]
    T --> E[Expectativas, peticiones registradas]
    Q --> E
```

Los ejemplos de esta página simulan un servicio de precios que un cliente lee por HTTP/3: `GET /prices/42` responde el precio del artículo 42.

## Activar HTTP/3

Establece `http3Port` con un puerto UDP. Con la imagen, publica ese puerto como UDP junto al puerto TCP:

```sh
docker run --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 quay.io/oxidestack/mock-server:9.2.1
```

Con el binario, establece la misma variable de entorno o pasa la propiedad en la línea de comandos; desde Java, establece `http3Port` en la `Configuration` con la que el [lanzador de Java](../../../java-launcher.md) arranca el servidor ([Configuración](configuration.md) enumera todas las maneras de establecer una propiedad):

```sh
target/release/mock-server run -p 1080 -Dmockserver.http3Port=8443
```

El listener HTTP/3 arranca con el servidor y se detiene con él. Pregunta al servidor si está activo:

```bash
curl -s http://localhost:1080/mockserver/http3status
```

```text
{"enabled":true,"port":8443,"activeConnections":0}
```

`enabled` es `true` una vez enlazado el puerto UDP, y `activeConnections` cuenta las conexiones QUIC abiertas. Con HTTP/3 desactivado, la respuesta es `{"enabled":false,"port":-1,"activeConnections":0}`. El endpoint forma parte del plano de control, así que necesita credenciales cuando la [autenticación del plano de control](control-plane-auth.md) está activada.

No existe un valor «elegir un puerto libre»: `0`, el valor por defecto, significa que HTTP/3 está desactivado.

## Responder a una petición por HTTP/3

Nada de una expectativa es específico de HTTP/3. Créala como en cualquier otra página y responderá en ambos puertos:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/prices/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"price\": 1999}"
  }
}'
```

Un cliente con compatibilidad con HTTP/3 (curl 8 con `--http3-only`, por ejemplo) obtiene ahora el precio por QUIC. El servidor usa un certificado que genera él mismo, así que el cliente debe confiar en la CA del servidor u omitir la verificación (`-k`):

```sh nocheck
curl -k --http3-only https://localhost:8443/prices/42
```

La petición se registra como cualquier otra, de modo que la [verificación](../../../guide/verification.md) y el [panel](dashboard.md) la ven.

## Dejar que el cliente descubra HTTP/3

Mientras HTTP/3 está activado, cada respuesta del puerto TCP lleva una cabecera `Alt-Svc` que nombra el puerto UDP. Un cliente con compatibilidad con HTTP/3 la lee en su primera respuesta y envía las peticiones posteriores por QUIC, y vuelve a TCP si QUIC está bloqueado por el camino:

```bash
curl -si http://localhost:1080/prices/42 | grep -i alt-svc
```

```text
alt-svc: h3=":8443"; ma=86400
```

`ma` es cuántos segundos puede recordar el cliente el anuncio, `http3AltSvcMaxAge`. Establece `http3AdvertiseAltSvc` en `false` para mantener abierto el puerto HTTP/3 sin anunciarlo, por ejemplo para probar un cliente que debe configurarse explícitamente para HTTP/3.

## Cuando el servidor no arranca

Si no se puede enlazar el puerto UDP, el servidor no arranca sin HTTP/3: cierra los puertos TCP que había abierto y registra una línea que nombra el puerto y la causa:

```text
HTTP/3 is enabled (http3Port=8443) but UDP port 8443 could not be bound, so MockServer cannot start: free the port if another application holds it, choose a different http3Port, or remove http3Port to run without HTTP/3 (underlying error: BindException: Address already in use)
```

`Address already in use` suele significar que otro servidor arrancado con la misma configuración tiene el puerto: forks de prueba en paralelo que comparten un mismo `mockserver.http3Port`, o varias instancias en un host. Da a cada una su propio puerto, o establécelo solo en una instancia. `Permission denied` significa que el proceso no puede enlazar ese puerto; en Linux, usa un puerto de 1024 o superior.

El binario y la imagen terminan con un estado distinto de cero, así que un contenedor se detiene (en Kubernetes se reinicia y luego muestra `CrashLoopBackOff`). Un servidor arrancado desde pruebas Java mediante el [lanzador de Java](../../../java-launcher.md) falla al arrancar con el mismo mensaje, como ocurre con un puerto TCP en uso.

## TLS y certificados de cliente

QUIC siempre va cifrado. El listener HTTP/3 usa el certificado y la clave del listener HTTPS: los generados por defecto, o los que nombran `privateKeyPath` y `x509CertificatePath` ([HTTPS y TLS](../../../guide/tls.md)).

Con TLS mutuo configurado (`tlsMutualAuthenticationRequired` o `tlsMutualAuthenticationCertificateChain`), los certificados de cliente del handshake QUIC se adjuntan a la petición, de modo que las expectativas y las verificaciones pueden compararlos como lo hacen sobre TCP.

## Qué funciona sobre HTTP/3

Todo lo del camino de la petición que no depende de TCP:

- la comparación de peticiones, todas las acciones (respuestas, plantillas, reenvíos, callbacks, retardos), el registro y la verificación;
- los [puntos de interrupción](interactive-breakpoints.md) de petición y respuesta, y los perfiles de [caos](chaos-testing.md) a nivel HTTP: latencia, respuestas de error, rampas de degradación;
- las respuestas en stream: `sseResponse` y `llmResponse` en stream envían sus cabeceras de inmediato y cada evento como su propio marco DATA de HTTP/3, y un evento retrasado solo retiene su propio stream. Una respuesta en stream de un reenvío se retransmite fragmento a fragmento;
- el reenvío de peticiones no comparadas cuando el servidor actúa como [proxy](../../../guide/proxy.md);
- las llamadas [gRPC](grpc.md) unarias, con streaming del servidor y con streaming bidireccional, con `grpc-status` en los trailers;
- [MCP](mcp-setup.md) sobre Streamable HTTP, con las mismas reglas de autenticación y CORS que sobre TCP;
- el contexto de traza W3C: `traceparent` y `tracestate` se leen para establecer el span padre; `otelPropagateTraceContext` los copia a la respuesta y `otelGenerateTraceId` crea uno para una petición que no lo trae, como sobre TCP ([Observabilidad](../../../guide/observability.md)).

Lo que no funciona:

- **WebSockets.** Un WebSocket sobre HTTP/3 necesita el CONNECT extendido de la RFC 9220, que el servidor no implementa. Una expectativa `webSocketResponse` comparada por HTTP/3 responde `501 Not Implemented` con un mensaje que lo indica, y registra una advertencia; los callbacks WebSocket y las actualizaciones en vivo del panel usan TCP. Envía las peticiones WebSocket por HTTP/1.1.
- **Caos a nivel TCP.** QUIC no tiene reinicio TCP, FIN ni cierre lento, así que esos fallos no tienen equivalente en HTTP/3.
- **Detalle por conexión en el panel.** El panel muestra el puerto HTTP/3 y el número de conexiones abiertas, no la dirección, los streams ni la antigüedad de cada conexión.

## Retransmitir UDP a través del servidor (CONNECT-UDP)

Con `http3ConnectUdpEnabled` en `true`, el listener HTTP/3 es también un relé CONNECT-UDP (RFC 9298, el proxy UDP de MASQUE): anuncia CONNECT extendido, y una petición CONNECT extendida con `:protocol` `connect-udp` abre un socket UDP hacia el destino de `:authority` y retransmite datagramas en ambos sentidos, un marco DATA de HTTP/3 por datagrama. Las demás peticiones HTTP/3 se atienden como antes.

```mermaid
sequenceDiagram
    accTitle: Un túnel CONNECT-UDP a través de mock-server
    participant C as Cliente HTTP/3
    participant M as mock-server, UDP 8443
    participant D as Destino UDP, dns.example.com:53
    C->>M: CONNECT, :protocol connect-udp, :authority dns.example.com:53
    M->>M: comprobar http3ConnectUdpAllowedTargets y las reglas de destino de reenvío
    M-->>C: 200, el túnel está abierto
    C->>M: marco DATA con un datagrama
    M->>D: datagrama UDP
    D-->>M: datagrama UDP
    M-->>C: marco DATA con la respuesta
```

Un destino se comprueba antes de abrir el socket. `http3ConnectUdpAllowedTargets` es una lista de permitidos separada por comas de entradas `host` o `host:port` (los literales IPv6 entre corchetes, `[::1]:53`), comparadas exactamente y sin distinguir mayúsculas de minúsculas; un host sin puerto se permite en cualquier puerto. Cuando la lista está establecida, un destino fuera de ella se rechaza con `403`. También se aplican las reglas de destino de reenvío del proxy, entre ellas `forwardProxyBlockPrivateNetworks`. Un destino que no se resuelve se rechaza con `403`; una petición sin `:authority` o con uno mal formado recibe `400`; un socket que no se puede abrir, `502`. El motivo del rechazo va al registro, no al cliente.

El registro y el registro del panel muestran cada túnel abierto (`INFO`) y cada rechazo o fallo de retransmisión (`WARN`, `ERROR`); que un cliente cierre su túnel se registra en `DEBUG`.

> [!CAUTION]
> Con CONNECT-UDP activado y sin lista de permitidos, el servidor retransmite UDP a cualquier dirección que pueda alcanzar: otros hosts de su red privada, su interfaz loopback, un endpoint de metadatos de la nube como `169.254.169.254`. Actívalo solo en una red de pruebas, establece `http3ConnectUdpAllowedTargets` con los destinos que necesita la prueba y no expongas nunca el puerto a clientes no confiables.

## Respuestas grandes desde un host Linux

El socket HTTP/3 pide un búfer de recepción UDP de 4 MiB, y Linux no concede más de `net.core.rmem_max`. En un host donde ese límite es pequeño, los paquetes que un cliente envía de vuelta mientras descarga una respuesta grande pueden descartarse; la mayoría de los clientes se recuperan, pero algunos se atascan con una respuesta de varios megabytes.

Para ver si se descartan paquetes, lee `RcvbufErrors`, el quinto número de la segunda línea `Udp:` de `/proc/net/snmp`, en el espacio de nombres de red del servidor; sube mientras se pierden paquetes. La imagen no tiene shell, así que léelo desde un contenedor que comparta la red del servidor:

```sh
docker run --rm --network container:<mock-server container> alpine grep Udp: /proc/net/snmp
```

Para un servidor que se ejecuta directamente en el host, ejecuta allí `grep Udp: /proc/net/snmp`.

Para arreglarlo, sube el límite en el host y consérvalo en un archivo de `/etc/sysctl.d/` para que sobreviva a los reinicios:

```sh
sysctl -w net.core.rmem_max=4194304
```

Un contenedor o un pod no puede cambiar este valor; en Kubernetes, establécelos en el nodo.

## Referencia

Cada propiedad es también una variable de entorno: `http3MaxIdleTimeout` es `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT`, y así sucesivamente. [Configuración](configuration.md) describe cada una por completo.

| Propiedad | Por defecto | Qué establece |
| --- | --- | --- |
| `http3Port` | `0` (desactivado) | el puerto UDP del listener HTTP/3 |
| `http3MaxIdleTimeout` | `5000` | milisegundos sin tráfico antes de cerrar una conexión QUIC |
| `http3InitialMaxData` | `10000000` | el límite de control de flujo de la conexión, en bytes |
| `http3InitialMaxStreamDataBidirectional` | `1000000` | el límite de control de flujo de cada stream, en bytes |
| `http3InitialMaxStreamsBidirectional` | `100` | el máximo de streams bidireccionales abiertos a la vez en una conexión |
| `http3QpackMaxTableCapacity` | `0` | la capacidad de la tabla dinámica de cabeceras QPACK, en bytes |
| `http3AdvertiseAltSvc` | `true` | si las respuestas TCP llevan la cabecera `Alt-Svc` |
| `http3AltSvcMaxAge` | `86400` | el `ma` de la cabecera, en segundos |
| `http3ConnectUdpEnabled` | `false` | el relé CONNECT-UDP |
| `http3ConnectUdpAllowedTargets` | vacío (cualquier destino) | los destinos a los que puede llegar el relé |

| Endpoint | Respuesta |
| --- | --- |
| `GET /mockserver/http3status` | `enabled`, `port` (`-1` si está desactivado) y `activeConnections` |
