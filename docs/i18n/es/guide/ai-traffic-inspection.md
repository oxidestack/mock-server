# Inspección del tráfico de agentes

<!-- languages:begin -->
[English](../../../guide/ai-traffic-inspection.md) · [Русский](../../ru/guide/ai-traffic-inspection.md) · [中文](../../zh/guide/ai-traffic-inspection.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-traffic-inspection.md: 67d515eed888 -->

Un agente de programación con IA, o un agente que usted haya construido, habla con su proveedor de modelos y con sus
servidores MCP por HTTPS, y usted no ve nada de ello: ni el prompt que realmente envió, ni las herramientas que ofreció,
ni los tokens que gastó. Coloque el servidor entre el agente y el proveedor como proxy HTTPS y cada intercambio quedará
registrado, incluidas las respuestas en streaming, sin cambiar el código del agente. Después puede leer las
conversaciones en el panel, exportarlas y convertirlas en fixtures que reproducen al proveedor en sus pruebas.

```mermaid
sequenceDiagram
    accTitle: Una llamada de un agente a su proveedor a través del servidor
    participant A as Agente
    participant M as mock-server
    participant P as api.anthropic.com
    A->>M: CONNECT api.anthropic.com:443
    Note over A,M: TLS con un certificado firmado por la CA del servidor
    A->>M: POST /v1/messages
    M->>P: POST /v1/messages
    P-->>M: respuesta en streaming
    M-->>A: cada evento a medida que llega
    Note over M: el intercambio se registra
```

El servidor descifra el tráfico que hace pasar por proxy presentando, para cada host, un certificado firmado por su
propia autoridad de certificación (CA). El agente debe confiar en esa CA; el resto es configurar el proxy.

## Iniciar el servidor

Cualquier servidor hace de proxy, en el mismo puerto que sus mocks. Inícielo con `--proxy-setup` para que genere una CA
propia para esta máquina:

```sh
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.4.0 --proxy-setup
```

o, con el binario compilado a partir de este repositorio ([Instalación](installation.md)):

```sh
target/release/mock-server run -p 1080 --proxy-setup
```

Está listo cuando responde su estado:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

[Ejecución del servidor](running.md) trata de las demás formas de ejecutarlo, entre ellas en Kubernetes y desde las
pruebas.

## Confiar en su autoridad de certificación

Pídale al servidor su CA y las opciones que la usan. Como texto plano, listo para pegar:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration -H 'Accept: text/plain'
```

```text
MockServer proxy setup
======================
CA certificate: /work/mockserver-ca.pem
HTTPS proxy:    http://localhost:1080

export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem

Note: containerised clients must replace "localhost" with a host reachable from the container (e.g. host.docker.internal).
```

Aquí el servidor se ejecuta en `/work`: al arrancar escribe la CA en `mockserver-ca.pem` en su directorio de trabajo,
registra dónde e imprime el mismo bloque. Como JSON, el endpoint da `caCertificatePath`, `caCertificatePem` (el propio
certificado), `httpsProxy`, `environmentVariables` (para `unix` y `powershell`), `usingDefaultCa` y un `warning`
mientras se usa la CA predeterminada. Desde un contenedor, tome el certificado del JSON, ya que la imagen no tiene shell
con la que copiar el archivo:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

> [!CAUTION]
> Sin `--proxy-setup`, el servidor usa una CA predeterminada cuya clave privada es pública. Cualquiera que pueda llegar
> al proxy podría entonces suplantar cualquier sitio HTTPS ante un cliente que confíe en esa CA. Use la CA
> predeterminada solo en su propia máquina, con el puerto cerrado a los demás; `usingDefaultCa` indica qué CA se está
> usando. [TLS](tls.md) trata la CA, y cómo añadirla a los almacenes de confianza, con todo detalle.

## Encaminar su agente por el servidor

Hay dos formas de entrar:

- **Por el proxy.** `HTTPS_PROXY` y la CA, definidos en el entorno del agente. Funciona con cualquier agente sin
  cambiar código, y las llamadas siguen llegando al proveedor real, de modo que registra tráfico real.
- **Por la URL base.** Donde el SDK permita fijar su URL base, apúntela a `http://localhost:1080`. HTTP simple hacia el
  servidor, sin necesidad de CA. El servidor responde en lugar del proveedor: desde mocks
  ([Simulación de respuestas de LLM](llm-response-mocking.md)), o reenviando al proveedor con una expectativa de
  reenvío.

### Claude Code y OpenCode

Ambos son programas de Node.js: siguen `HTTPS_PROXY`, y `NODE_EXTRA_CA_CERTS` añade la CA a las que Node.js ya
reconoce. Con la ruta que imprimió el servidor:

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
claude        # or: opencode
```

Ahora cada llamada a `api.anthropic.com` (o al proveedor que use OpenCode) y a servidores MCP por HTTP pasa por el
servidor. Las respuestas en streaming se transmiten evento a evento, así que el agente sigue respondiendo igual de
rápido que antes. Ponga los dos export en el perfil de su shell para conservarlos.

### SDK de Python, LangChain y LangGraph

Los SDK de Python de Anthropic y OpenAI usan `httpx`, que sigue `HTTPS_PROXY` y `SSL_CERT_FILE`; `requests` lee
`REQUESTS_CA_BUNDLE`:

```sh
export HTTPS_PROXY=http://localhost:1080
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem
```

LangChain, LangGraph y otros frameworks de Python usan esos SDK por debajo, así que basta con el entorno. Un cliente
que construya usted mismo recibe el proxy y la CA directamente:

```python
import anthropic
import httpx

client = anthropic.Anthropic(
    http_client=httpx.Client(proxy="http://localhost:1080", verify="/work/mockserver-ca.pem"),
)
```

`openai.OpenAI(http_client=httpx.Client(...))` acepta el mismo cliente.

### LlamaIndex

LlamaIndex toma su modelo de `Settings`. Désele uno cuya URL base sea el servidor:

```python
from llama_index.core import Settings
from llama_index.llms.openai import OpenAI

Settings.llm = OpenAI(model="gpt-4o", api_base="http://localhost:1080/v1", api_key="sk-test")
```

o defina `OPENAI_BASE_URL=http://localhost:1080/v1` antes de que arranque el proceso. Para los modelos de Anthropic
(`llama_index.llms.anthropic`), la base es `http://localhost:1080`. Un proveedor simulado no comprueba la clave.

### OpenAI Agents SDK

`set_default_openai_client` sustituye el cliente que usan todos los agentes:

```python
from openai import AsyncOpenAI
from agents import Agent, Runner, set_default_openai_client

set_default_openai_client(AsyncOpenAI(base_url="http://localhost:1080/v1", api_key="sk-test"))

agent = Agent(name="stock-assistant", instructions="Answer in one sentence.", model="gpt-4o")
result = await Runner.run(agent, "How many of item 42 are in stock?")
```

`OPENAI_BASE_URL` funciona aquí también, a través de la biblioteca `openai` que hay debajo.

### Servidores MCP

Un servidor MCP al que se accede por HTTP o Streamable HTTP se registra como cualquier otra llamada HTTPS. Uno por
**stdio** no puede: habla con el agente a través de las tuberías de un proceso local, sin tráfico de red que
interceptar. Para ver el tráfico MCP, use un servidor que hable HTTP.

## Leer las conversaciones

El panel, en `http://localhost:1080/mockserver/dashboard`, muestra lo registrado ([Panel](dashboard.md)):

- **Traffic** enumera cada solicitud con su respuesta, simulada o reenviada. Seleccione una para abrir sus detalles.
  Para una llamada a un modelo, una franja sobre los detalles muestra el proveedor, el modelo, los tokens de entrada y
  de salida, el coste estimado y el motivo de parada.
- Los detalles dependen de lo que fuera la llamada:

  | Llamada | Pestañas |
  | --- | --- |
  | Anthropic, OpenAI (Chat Completions y Responses), Gemini u Ollama | **Messages** (prompt de sistema, mensajes, herramientas), **Conversation**, **SSE Timeline** para una respuesta en streaming, **Scripted Turns** mientras haya expectativas de conversación activas, **Raw JSON** |
  | MCP (JSON con un campo `jsonrpc`) | **MCP** (método, id, parámetros, resultado o error), **Raw JSON** |
  | cualquier otra cosa | **Raw JSON** |

- **Conversation** muestra el intercambio como un chat: el prompt de sistema como un banner, sus mensajes a la
  izquierda, los del modelo a la derecha, cada llamada a herramienta y cada resultado de herramienta en su propia
  burbuja etiquetada.
- **SSE Timeline** enumera cada evento de una respuesta en streaming con el tiempo transcurrido desde el primero, lo que
  muestra dónde se atascó un flujo, y el mensaje que suman.
- **Sessions** agrupa las llamadas de las conversaciones aisladas por sesión en carriles, uno por sesión
  (`stock-agent / agent-A`), con una ficha por turno. Las llamadas sin sesión se reúnen bajo **Unscoped requests**. Los
  carriles necesitan expectativas de conversación con una clave de aislamiento
  ([`create_llm_conversation`](mcp-tools.md)).
- **Library**, y luego **Export**, descarga las solicitudes registradas o las expectativas como el JSON del servidor,
  HAR, OpenAPI 3, una colección de Postman 2.1 o una colección de Bruno.

[Optimización de agentes](ai-optimisation.md) lee las mismas grabaciones en busca de problemas de coste y de diseño, y
las exporta como conjuntos de datos de evaluación y de ajuste fino.

## Exportar el tráfico

El endpoint de recuperación da los intercambios registrados en los mismos formatos, para herramientas y scripts:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o traffic.har
```

| `format` | Qué obtiene |
| --- | --- |
| `JSON` (el predeterminado) | los intercambios tal como los almacena el servidor, para recargarlos o procesarlos con `jq` |
| `HAR` | un HTTP Archive, para las herramientas de desarrollo del navegador y visores de HAR |
| `OPENAPI` | un documento OpenAPI 3 inferido del tráfico |
| `POSTMAN` | una colección de Postman 2.1, cada solicitud un elemento con su respuesta como ejemplo |
| `BRUNO` | un zip de una colección de Bruno: archivos `.bru` y `bruno.json` |

Las mayúsculas y minúsculas de `format` no importan, y `type=ACTIVE_EXPECTATIONS` exporta las expectativas en los mismos
formatos. Las respuestas en streaming aparecen como texto legible en todos los formatos. Un matcher de solicitud en el
cuerpo acota la exportación, aquí a las llamadas a un solo host:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{"headers": {"Host": ["api.anthropic.com"]}}'
```

## Ejecutarlo sin una persona

En CI, o en una máquina remota, la misma captura se ejecuta como un script: iniciar el servidor, esperarlo, ejecutar el
agente una vez a través del proxy, recoger el tráfico y detener el servidor, incluso cuando un paso falla. Este
ejecuta OpenCode sin interfaz; cualquier agente con un modo no interactivo encaja en su lugar.

```sh nocheck
#!/usr/bin/env bash
# capture.sh: ejecuta un agente a través de mock-server y conserva lo que envió.
# Usage: ./capture.sh "Which files in this repository define HTTP handlers?"
set -euo pipefail

PROMPT="${1:-Summarise the files in this directory.}"
OUT="${OUT:-./capture}"
PORT="${PORT:-1080}"
SERVER="${SERVER:-mock-server}"
mkdir -p "$OUT"

PID=""
stop() {
  if [ -n "$PID" ]; then
    curl -sf -X PUT "http://localhost:$PORT/mockserver/stop" >/dev/null 2>&1 || kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
}
trap stop EXIT

# Una CA propia de esta máquina; las grabaciones también van a un archivo NDJSON a medida que ocurren.
"$SERVER" run -p "$PORT" --proxy-setup -l WARN \
  -Dmockserver.persistRecordedRequestsToDisk=true \
  -Dmockserver.persistedRecordedRequestsPath="$OUT/recordedRequests.ndjson" \
  -Dmockserver.maxEventLogSizeInBytes=268435456 \
  -Dmockserver.maxSocketTimeoutInMillis=300000 \
  -Dmockserver.forwardProxyHttp2Upgrade=true \
  -Dmockserver.redactSecretsInLog=true \
  > "$OUT/server.log" 2>&1 &
PID=$!

until curl -sf -X PUT "http://localhost:$PORT/mockserver/status" >/dev/null; do sleep 1; done

curl -sf "http://localhost:$PORT/mockserver/proxyConfiguration" | jq -r .caCertificatePem > "$OUT/mock-server-ca.pem"

# Una ejecución fallida también deja su tráfico para recoger.
HTTPS_PROXY="http://localhost:$PORT" HTTP_PROXY="http://localhost:$PORT" NODE_USE_ENV_PROXY=1 \
NODE_EXTRA_CA_CERTS="$OUT/mock-server-ca.pem" SSL_CERT_FILE="$OUT/mock-server-ca.pem" \
  opencode run "$PROMPT" || echo "the agent failed; collecting what it sent"

curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON" -o "$OUT/capture.json"
curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o "$OUT/capture.har"
ls -l "$OUT"
```

Necesita el agente, la clave de su proveedor y la red, que la comprobación de ejemplos no tiene. Lo que deja en
`capture/`:

| Archivo | Cuándo se escribe | Para qué sirve |
| --- | --- | --- |
| `recordedRequests.ndjson` | al terminar cada intercambio, un objeto JSON por línea | el registro que sobrevive a un fallo, a un registro lleno o a una exportación fallida; procéselo con `jq` |
| `capture.json` | al final | recarga, `jq`, fixtures |
| `capture.har` | al final | herramientas de desarrollo del navegador y visores de HAR |
| `server.log` | durante todo el proceso, advertencias y errores | por qué falló el servidor o un reenvío |
| `mock-server-ca.pem` | al principio | la CA en la que confió la ejecución |

Las opciones del script mantienen completas las ejecuciones largas: un registro de 256 MB, un tiempo de espera de
socket de cinco minutos para las respuestas lentas, HTTP/2 hacia los proveedores que lo ofrecen y credenciales
enmascaradas en el registro.

### Cargar un archivo de nuevo

El archivo NDJSON guarda cada intercambio registrado, simulado o reenviado, incluso después de que el registro en
memoria haya descartado los antiguos (`maxLogEntries`, `maxEventLogSizeInBytes`) o de que el servidor se reiniciara
([persistencia de las solicitudes registradas](configuration.md)). Impórtelo y los intercambios pueden recuperarse de
nuevo como si acabaran de registrarse:

```sh nocheck
# the archive this server writes to (persistedRecordedRequestsPath)
curl -X PUT "http://localhost:1080/mockserver/import?format=recording&source=disk"

# or an archive file of your own
curl -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @capture/recordedRequests.ndjson
```

Estos necesitan un servidor que escriba un archivo, que la comprobación de ejemplos no inicia. Cada importación
responde `201` con los intercambios que cargó. Los intercambios cargados no se vuelven a escribir en el archivo, así
que importar un archivo dos veces no lo hace crecer. Los secretos se enmascaran al importar; `&redactSensitiveData=false`
conserva los valores.

### En una máquina remota

Ejecute el script en el host remoto, por SSH o como paso de CI, y copie `capture/` de vuelta después. Para mirar
mientras se ejecuta, llegue al servidor mediante un túnel SSH, `ssh -L 1080:localhost:1080 user@build-host`, y use el
panel o las llamadas de recuperación desde su máquina.

> [!CAUTION]
> No abra nunca el puerto del servidor a una red que no controle: quien llegue a él puede leer el tráfico registrado,
> cambiar los mocks y pasar por él como proxy. Manténgalo en `localhost` o en una interfaz privada, y use siempre
> `--proxy-setup` en un host compartido. [Configuración de proxy](configuration.md) enumera las opciones relacionadas.

## Respuestas en streaming

Las API de modelos transmiten sus respuestas como server-sent events. El servidor pasa cada evento al agente en el
momento en que llega y conserva hasta 256 KB del flujo en la grabación. Un flujo más largo se registra truncado, con la
cabecera `x-mockserver-stream-truncated: true`; el agente sigue recibiéndolo entero.

La grabación guarda además cuándo llegó cada fragmento y cuántos bytes llevaba, en las cabeceras solo de registro
`x-mockserver-chunk-delays-ms` y `x-mockserver-chunk-sizes-bytes`; nunca llegan a un cliente y no aparecen en los
fixtures. Un fixture reproduce cada evento cuando llegó el fragmento que lo completó: los eventos que llegaron juntos se
reproducen juntos, y un evento que llegó en partes espera a la última. Los trailers que cierran un flujo chunked o
HTTP/2 se pasan al agente y se graban como trailers de la respuesta; se envían después de las cabeceras solo de registro.
Un flujo sin `charset` se lee como UTF-8, y uno en una codificación de contenido que el servidor no sabe decodificar se
graba y se reproduce como sus bytes originales.

Una respuesta se transmite en streaming cuando su `Content-Type` es `text/event-stream`,
`application/vnd.amazon.eventstream` (Bedrock) o `application/x-ndjson` (Ollama). Cuando el proveedor no envía ninguno
de estos, decide la solicitud: una cabecera `Accept: text/event-stream`, `"stream": true` en su cuerpo o una llamada
`:streamGenerateContent` de Gemini. Esto vale para toda respuesta que pase por el proxy desde cualquier host, y tanto
si el agente habla HTTP/1.1 como HTTP/2 con el servidor, por `HTTPS_PROXY` o por SOCKS. Las demás respuestas, con
chunked o sin él, se recogen enteras como de costumbre.

| Propiedad | Valor predeterminado | Significado |
| --- | --- | --- |
| [`streamingResponsesEnabled`](configuration.md) | `true` | transmitir los flujos evento a evento |
| [`maxStreamingCaptureBytes`](configuration.md) | `262144` | cuánto de un flujo se registra |
| [`streamIdleTimeoutSeconds`](configuration.md) | `60` | cuánto puede pausarse un flujo entre eventos |
| [`forwardProxyHttp2Upgrade`](configuration.md) | `false` | hablar HTTP/2 con los proveedores que lo ofrecen |

## Registrar una vez, reproducir en las pruebas

Una conversación registrada se convierte en un fixture de prueba: las respuestas del proveedor, reproducidas por el
servidor, sin clave, sin red, sin coste y con la misma respuesta cada vez.

1. **Registrar.** Ejecute el agente a través del servidor, como arriba, contra el proveedor real.
2. **Guardar.** Pida a su asistente que la guarde, o llame usted mismo a
   [`record_llm_fixtures`](mcp-tools.md). El fixture es un array JSON de expectativas. Las
   respuestas en streaming se convierten en respuestas en streaming que se reproducen evento a evento, con 50 ms de
   separación; un flujo que se registró truncado se convierte en una respuesta simple, con una cabecera de
   advertencia.

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "requestPath": "/v1/messages" }
   ```

   `host` lo limita a un proveedor, `redactBodyFields` enmascara más campos del cuerpo. El archivo debe estar dentro del
   directorio de trabajo del servidor o de su directorio temporal.
3. **Revisar y confirmar.** Mire el archivo antes de confirmarlo en el repositorio (más abajo).
4. **Reproducir.** Inicie el servidor para las pruebas con el fixture cargado:

   ```sh
   target/release/mock-server run -p 1080 --init ./fixtures/stock-agent.json
   ```

   (`initializationJsonPath` es la propiedad, `--init` su opción), o cárguelo en un servidor en ejecución con
   [`load_expectations_from_file`](mcp-tools.md):

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "strict": true, "normalizeRequestBodyFields": ["metadata"] }
   ```

   Con `strict`, una solicitud con la que no coincide ningún intercambio registrado recibe `599` y un mensaje que nombra
   la ruta, en lugar de pasar al proveedor real o a un `404`, de modo que una prueba que pregunta algo nuevo falla de
   forma ruidosa. `normalizeRequestBodyFields` elimina de los cuerpos registrados los campos que cambian en cada
   ejecución (una marca de tiempo, un id de solicitud); el resto de cada cuerpo coincide entonces con lo que lleve la
   solicitud.

**Qué se enmascara.** Los valores de `Authorization`, `x-api-key`, `api-key`, `Cookie`, `Set-Cookie` y
`Proxy-Authorization` pasan a ser `***REDACTED***` en solicitudes y respuestas. Los cuerpos se conservan tal como eran,
salvo los campos que nombre en `redactBodyFields` o en [`fixtureBodyRedactFields`](configuration.md).

> [!WARNING]
> Un fixture conserva lo que contuvieran los cuerpos. Si su aplicación envía una credencial en un cuerpo (una carga de
> inicio de sesión, una respuesta con token OAuth), estará en el fixture a menos que haya nombrado su campo. Lea el
> archivo antes de confirmarlo.

Cada solicitud registrada se compara tal como se registró, cabeceras incluidas, con los valores secretos como
`***REDACTED***`. Donde las pruebas envíen otras cabeceras que la grabación (una clave real, otro `Host`), quite esas
cabeceras del `httpRequest` del fixture, o conserve solo `method`, `path` y `body`.

Cuando el proveedor cambia la forma de sus respuestas, un fixture queda obsoleto.
[`detect_llm_drift`](mcp-tools.md) reproduce un fixture contra el proveedor real e informa de los
campos que aparecieron, desaparecieron o cambiaron de tipo; llama al proveedor, así que ejecútelo de forma programada
en lugar de en cada commit.

## Generar un stub para una solicitud

Cuando una solicitud no coincidió con nada, `PUT /mockserver/generateExpectation` sugiere una expectativa para ella. Sin
un LLM configurado, la sugerencia sale de la forma de la solicitud: un estado acorde con el método y un cuerpo JSON
pequeño:

<!-- example-env: OPENAI_API_KEY= ANTHROPIC_API_KEY= GEMINI_API_KEY= OLLAMA_HOST= -->

```bash
curl -s -X PUT http://localhost:1080/mockserver/generateExpectation -d '{
  "request": { "method": "POST", "path": "/inventory/42/reservations" },
  "preview": true
}' | jq '{confidence, explanation, response: .suggestions[0].httpResponse}'
```

```json
{
  "confidence": 0.5,
  "explanation": "Generated from request pattern (no LLM backend configured)",
  "response": {
    "statusCode": 201,
    "body": {
      "type": "STRING",
      "string": "{\"status\":\"ok\"}",
      "rawBytes": "eyJzdGF0dXMiOiJvayJ9",
      "contentType": "application/json; charset=utf-8"
    }
  }
}
```

| Campo | Significado | Valor predeterminado |
| --- | --- | --- |
| `request` | la solicitud para la que sugerir una expectativa | obligatorio |
| `preview` | solo sugerir; `false` añade la sugerencia como expectativa | `true` |
| `limit` | cuántas sugerencias, como máximo `5` | `1` |

Con un LLM configurado, mediante `llmProvider` y `llmApiKey`, o la clave de un proveedor en el entorno
(`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` u `OLLAMA_HOST`), el servidor consulta a ese modelo, dándole
las expectativas existentes como ejemplos del estilo de la API. Esa llamada va al proveedor y cuesta dinero. El prompt
que envía se enmascara antes, siempre y diga lo que diga `redactSecretsInLog`: cabeceras secretas, parámetros de
consulta y campos de cuerpo configurados, tokens con forma de JWT, credenciales en URL y pares `key=value`. La
solicitud, el registro y la propia sugerencia se dejan tal cual.

## Comparar dos solicitudes

`PUT /mockserver/diff` compara dos solicitudes campo a campo: lo que una prueba envió ayer y hoy, o lo que quería la
expectativa y lo que llegó.

```bash
curl -s -X PUT http://localhost:1080/mockserver/diff -d '{
  "expected": { "method": "GET", "path": "/inventory/42", "headers": { "Accept": ["application/json"] } },
  "actual": { "method": "GET", "path": "/inventory/42/", "headers": { "Accept": ["text/html"] } }
}'
```

```json
{
  "diffCount" : 2,
  "identical" : false,
  "diffs" : [ {
    "actualValue" : "/inventory/42/",
    "diffType" : "CHANGED",
    "expectedValue" : "/inventory/42",
    "field" : "path"
  }, {
    "actualValue" : "text/html",
    "diffType" : "CHANGED",
    "expectedValue" : "application/json",
    "field" : "header.accept"
  } ]
}
```

Cada diferencia es `ADDED` (solo en `actual`), `REMOVED` (solo en `expected`) o `CHANGED`; los campos que coinciden se
omiten. Se comparan el método, la ruta, los parámetros de consulta, las cabeceras, las cookies y el cuerpo.
