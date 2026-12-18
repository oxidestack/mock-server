# Depurar el tráfico con proxy

<!-- languages:begin -->
[English](../../../guide/debugging-proxied-traffic.md) · [Русский](../../ru/guide/debugging-proxied-traffic.md) · [中文](../../zh/guide/debugging-proxied-traffic.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/debugging-proxied-traffic.md: 1a1bc6e8feb7 -->

Un proxy que lo registra todo es la forma más rápida de ver qué hace de verdad un sistema en la red: qué llamadas
hace tu código, en qué orden, con qué cabeceras y cuerpos, y qué responden los servicios. Esta página muestra cómo
leer ese tráfico, en vivo en el panel o exportado mediante la API, y cómo usarlo para responder a las preguntas
habituales. Sigue el servicio de pedidos de [Primeros pasos con el proxy](proxy.md), cuyas llamadas al servicio de
inventario pasan por mock-server.

Para convertir el mismo tráfico en expectativas, consulta [Grabar y reproducir](record-and-replay.md).

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## Verlo en el panel

Abre `http://localhost:1080/mockserver/dashboard` mientras se ejecuta el código. Se sirve en el mismo puerto que el
proxy y se actualiza a medida que pasan las peticiones:

- **Requests**: cada petición, con proxy o simulada, según llega. Ábrela para ver su línea de petición, cabeceras y
  cuerpo junto al estado, las cabeceras y el cuerpo de la respuesta.
- **Log**: cada decisión que tomó el servidor, como qué petición reenvió y adónde, y qué volvió, en orden, de modo que
  puedas seguir un flujo de varios pasos llamada a llamada.
- **Sessions**: peticiones relacionadas agrupadas, de modo que un flujo se lee como una sola interacción y no como una
  lista plana; para el tráfico de herramientas de IA, con el grafo de llamadas.
- **Library → Export**: descarga el tráfico sin salir del navegador. Elige el ámbito *Recorded requests* y un formato:
  JSON, entradas de log, HAR o cURL.

La página [Panel](dashboard.md) describe cada vista.

## Exportarlo mediante la API

`PUT /mockserver/retrieve` devuelve el mismo tráfico para un script, un compañero u otra herramienta. `type` elige qué
se devuelve, `format` cómo, y un matcher de peticiones en el cuerpo lo acota:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/.*" }'
```

| `format` | `type` | Qué obtienes |
| --- | --- | --- |
| `JSON` (por defecto) | `REQUESTS`, `REQUEST_RESPONSES` | las peticiones registradas, o cada petición con su respuesta, para leerlas o procesarlas en un script |
| `LOG_ENTRIES` | `REQUESTS`, `REQUEST_RESPONSES` | las entradas de log del servidor para ese tráfico: cada una contiene la petición y la respuesta, con cuerpos, en `httpRequest` y `httpResponse`, y un `message` que las nombra por método y ruta o estado; una respuesta reenviada incluye su `timing` ([Latencia de red](network-latency.md)) |
| `HAR` | `REQUEST_RESPONSES` | un archivo [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) para las herramientas de desarrollo del navegador y de análisis HTTP |
| `CURL` | `REQUESTS`, `REQUEST_RESPONSES` | un comando `curl` por petición, para volver a enviarla a mano |
| formatos de código (`JAVA`, `PYTHON`, ...) | `RECORDED_EXPECTATIONS` | las peticiones con proxy y sus respuestas como expectativas, en forma de código ([Grabar y reproducir](record-and-replay.md)); con `REQUESTS`, `JAVA` devuelve JSON |

Guarda un archivo HAR para abrirlo en las herramientas de desarrollo o adjuntarlo a un informe de error:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o order-flow.har
```

Obtén cada petición como un comando `curl`:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=CURL" -d '{ "path": "/inventory/42" }'
```

```text
curl -v 'http://localhost:8081/inventory/42' -H 'Host: localhost:8081' -H 'User-Agent: curl/8.7.1' -H 'Accept: */*' -H 'Proxy-Connection: Keep-Alive' -H 'content-length: 0'
```

El comando llama a la dirección de la cabecera `Host` de la petición. En una petición con proxy es el servicio real,
así que el comando esquiva mock-server; añade `-x http://localhost:1080` para enviarlo de nuevo a través del proxy.

La [referencia de la API](api.md) enumera todos los `type` y `format`, y el servidor sirve el documento OpenAPI de su
API en `GET /mockserver/openapi.yaml`.

## Llamadas que parecen la API del propio servidor

Una petición que un cliente envía a través del proxy a otro host es tráfico, sea cual sea su ruta. Un
`PUT http://upstream/mockserver/clear` enviado a través del proxy, o un `PUT /clear` dentro de un túnel `CONNECT` o SOCKS
hacia otro host, se compara con sus expectativas y, si ninguna coincide, se reenvía a ese host; nunca borra ni
reconfigura el proxy. Las peticiones dirigidas al propio servidor se atienden como antes: una petición a la dirección
del propio servidor, a un puerto en el que el servidor escucha, a un puerto añadido con `/bind` o a loopback en
cualquier puerto. El servidor distingue otro host de sí mismo solo con pruebas positivas: un puerto al que no está
vinculado ninguno de sus oyentes, o una dirección IP que no es suya en un puerto de escucha. Un nombre en un puerto de
escucha se toma por el propio servidor.

Una petición con proxy que el plano de control atendería lleva además `x-forwarded-by: MockServer_proxied` al
reenviarse, y ningún servidor atiende una petición que otro servidor reenvió como proxy (su `x-forwarded-by` empieza
por `MockServer_`): una petición así a una ruta del plano de control recibe `404`, incluidos el endpoint MCP y las
actualizaciones a WebSocket. `x-forwarded-by` no aparece en las expectativas grabadas, como las demás cabeceras que
describen la conexión.

## Preguntas que el tráfico responde

| Pregunta | Dónde mirar |
| --- | --- |
| ¿Qué envía realmente mi código? | La petición registrada: método, ruta, query, cabeceras y cuerpo, incluido lo que añadió un framework, un SDK o un interceptor. |
| ¿Qué responde realmente el servicio? | La respuesta registrada: el estado, las cabeceras y el cuerpo exactos, incluidas las respuestas de error difíciles de provocar a demanda. |
| ¿En qué orden ocurren las llamadas? | La lista de peticiones, o el log, en orden de llegada: ahí aparecen las llamadas redundantes, los reintentos que faltan y las ramificaciones inesperadas. |
| ¿Por qué no coincide mi expectativa? | Pon la petición registrada junto a la expectativa; [Diagnóstico de coincidencias](troubleshooting-matching.md) muestra las razones del propio servidor, campo por campo. |
| ¿En qué se va el tiempo? | El `timing` de cada respuesta reenviada y las métricas de latencia, en [Latencia de red](network-latency.md). |
| ¿Cómo comparto lo que vi? | Un archivo HAR o la exportación JSON es el intercambio completo, listo para adjuntar a un informe de error. |
| ¿Cómo lo convierto en una prueba? | [Grabar y reproducir](record-and-replay.md) lo convierte en expectativas; [Verificar peticiones con proxy](proxy-verification.md) hace aserciones sobre él. |
