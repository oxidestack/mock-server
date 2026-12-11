# Postman y Bruno

<!-- languages:begin -->
[English](../../../guide/api-collections.md) · [Русский](../../ru/guide/api-collections.md) · [中文](../../zh/guide/api-collections.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/api-collections.md: f9dd45a42103 -->

[Postman](https://www.postman.com/) y [Bruno](https://www.usebruno.com/) pueden manejar a mano el plano de control de
mock-server: crear expectativas, verificar solicitudes, ver el tráfico registrado, inyectar caos, avanzar por
escenarios y restablecer el servidor, una solicitud cada vez, desde una colección. Esta página le da una colección así
y muestra también el sentido contrario: sus expectativas exportadas como una colección de las solicitudes que
responden.

## Una colección del plano de control

### Desde el documento OpenAPI del servidor

El servidor describe su propia API en un documento OpenAPI y lo sirve:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-api.yaml
```

Ambas herramientas generan una colección a partir de él, con una solicitud por endpoint, con sus parámetros y cuerpos
de ejemplo:

- **Postman**: **Import** y elija `mock-server-api.yaml`.
- **Bruno**: **Import Collection**, elija *OpenAPI V3 Spec* y luego el archivo.

El documento indica `http://localhost:1080/` como servidor; cambie la URL base de la colección para llegar a un
servidor en otro lugar. La [Referencia de la API](api.md) explica cada endpoint, y el mismo documento está en este
repositorio, en `spec/mockserver/mockserver-openapi.yaml`.

### Colecciones ya preparadas

Las colecciones generadas a partir del mismo documento, con un cuerpo de ejemplo y una descripción en cada solicitud,
están en el repositorio `mock-server/mockserver-monorepo` de GitHub:

- Postman: el archivo de colección en
  [`examples/postman`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/postman). Descárguelo y
  después use **Import** en Postman. Su variable de colección `baseUrl` es `http://localhost:1080`.
- Bruno: [`examples/bruno`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno), una carpeta
  de archivos `.bru` sencillos que puede guardar en git junto a sus pruebas, sin cuenta. Clone el repositorio, elija
  **Open Collection** en Bruno y seleccione la carpeta, y luego el entorno **Local**, cuyo `baseUrl` es
  `http://localhost:1080`.

Sus solicitudes están organizadas en carpetas por área:

| Carpeta | Solicitudes |
| --- | --- |
| expectation | crear expectativas desde JSON, un documento OpenAPI o Swagger o un WSDL; sugerirlas a partir de solicitudes sin coincidencia |
| verify | verificar una solicitud o una secuencia; comparar dos solicitudes campo a campo |
| control | limpiar, restablecer, recuperar, estado, enlazar puertos, configuración, el reloj, el modo de operación, cassettes, reproducción, puntos de interrupción |
| troubleshooting | por qué las solicitudes no coincidieron, por expectativa |
| chaos | caos de servicio, TCP y gRPC, cambiado mientras se ejecuta, y experimentos programados |
| scenario | listar, leer, establecer y disparar el estado de escenarios con estado |
| drift | leer y borrar la deriva registrada |
| files, crud, import | el almacén de archivos, almacenes de datos CRUD, importación de HAR y Postman |
| oidc, saml, scim, asyncapi, grpc, wasm, pact | el proveedor OIDC, SAML, SCIM, brokers AsyncAPI, descriptores y health de gRPC, reglas WASM, exportación y verificación de Pact |
| loadgen, slo, contract, llm, mcp, cluster, metrics, audit | inyección de carga, SLO, pruebas de contrato, simulación de LLM y MCP, el clúster, métricas, el registro de auditoría |

Cada solicitud recibe la respuesta de este servidor, que describe la página de la guía dedicada a esa función.

## Una primera ejecución

Inicie el servidor:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Después envíe, en orden, las solicitudes que hace una primera prueba; aquí están con `curl`, y en las colecciones ya
preparadas son **expectation → create expectation**, **verify → verify a request has been received**, **control →
retrieve recorded requests** y **control → clears all expectations and recorded requests**:

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -s http://localhost:1080/inventory/42
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1 }
}'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"
curl -s -X PUT http://localhost:1080/mockserver/clear
```

## Sus mocks como colección

En sentido contrario, el servidor escribe sus expectativas activas como una colección: una solicitud por expectativa,
la que describe su matcher, dirigida a `{{baseUrl}}`. Entréguela a quien quiera probar la API simulada sin leer
expectativas:

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
-->

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=POSTMAN" -o inventory.postman_collection.json
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=BRUNO" -o inventory-bruno.zip
```

El formato Postman es una colección de la versión 2.1; el formato Bruno es un zip de una carpeta de colección, con un
entorno `local` y un archivo `.bru` por solicitud (`get-inventory-42.bru`). Los detalles finos de un matcher, como un
valor negado o una expresión regular para un cuerpo, no pasan a las solicitudes. `format=OPENAPI` escribe las mismas
expectativas como un documento OpenAPI.
