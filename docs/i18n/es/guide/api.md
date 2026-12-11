# Referencia de la API

<!-- languages:begin -->
[English](../../../guide/api.md) · [Русский](../../ru/guide/api.md) · [中文](../../zh/guide/api.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/api.md: 1b19cae45cc0 -->

El servidor tiene dos caras en un mismo puerto. El **plano de control** (control plane), todas las rutas bajo
`/mockserver/`, es la API REST que usan las pruebas y las herramientas para crear expectativas, verificar peticiones y
leer el registro. El **plano de datos** (data plane) es el resto de las peticiones, que se responden a partir de las
expectativas. Esta página lista las operaciones del plano de control; el contrato completo es un documento OpenAPI, que
se conserva en el repositorio como `spec/mockserver/mockserver-openapi.yaml` y que sirve el propio servidor:

```bash
curl -s -o mockserver-openapi.yaml http://localhost:1080/mockserver/openapi.yaml
head -3 mockserver-openapi.yaml
```

```text
openapi: 3.0.0
servers:
  - url: 'http://localhost:1080/'
```

Los cuerpos de las peticiones se validan con los esquemas JSON de `spec/mockserver/schema/`; la que no encaja recibe
`400` con lo que está mal. Cada operación también responde en su ruta sin `/mockserver` (`PUT /expectation`,
`PUT /reset`), que usan los clientes antiguos. Las bibliotecas cliente ([Clientes](clients.md)) envuelven estas llamadas.

```mermaid
flowchart LR
    accTitle: El plano de control y el plano de datos comparten un puerto
    T["Su prueba"] -- "PUT /mockserver/expectation, /verify, /retrieve" --> CP["Plano de control /mockserver/*"]
    A["Código bajo prueba"] -- "GET /inventory/42" --> DP["Plano de datos: cualquier otra ruta"]
    CP --> S[("Expectativas y registro de eventos")]
    DP --> S
```

## Crear expectativas

`PUT /mockserver/expectation` recibe una expectativa o un arreglo y responde `201` con ellas tal como quedan
almacenadas, con el id, la prioridad, las veces y el tiempo de vida ya rellenados:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"}
}'
```

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku":"42","inStock":7}
```

Los criterios de petición, las acciones (respuesta, reenvío, callback, error), las veces, la prioridad y los demás
campos se describen en [Crear expectativas](creating-expectations.md), y su esquema es
`spec/mockserver/schema/expectation.json`. Las expectativas también pueden venir de un documento OpenAPI o Swagger
(`PUT /mockserver/openapi`, [OpenAPI](openapi.md)), de HAR, Postman, WireMock, Mountebank, Mockoon o de tráfico
grabado (`PUT /mockserver/import`, [Importar expectativas](importing-expectations.md)), y al arrancar, de archivos
(`--init`, `--openapi`, [`initializationJsonPath`](configuration.md),
[`initializationOpenAPIPath`](configuration.md)).

## Verificar, recuperar, borrar

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "times": {"atLeast": 1}
}'
```

| Operación | Petición | Qué hace |
| --- | --- | --- |
| Verificar un conteo | `PUT /mockserver/verify` | `202` si las peticiones se recibieron tantas veces como se pidió, `406` con la diferencia en caso contrario ([Verificación](verification.md)) |
| Verificar un orden | `PUT /mockserver/verifySequence` | lo mismo, para peticiones en un orden dado |
| Recuperar | `PUT /mockserver/retrieve?type=...` | `requests` (por defecto), `request_responses`, `recorded_expectations`, `active_expectations`, `logs`, `metrics`; `format=` `json` (por defecto), `log_entries`, `har`, o un generador de código o una exportación |
| Borrar | `PUT /mockserver/clear?type=...` | `all` (por defecto), `log` o `expectations`, de las peticiones que coinciden con el criterio del cuerpo ([Borrado y reinicio](clearing-and-resetting.md)) |
| Reiniciar | `PUT /mockserver/reset` | elimina todas las expectativas y las peticiones registradas |
| Lint | `PUT /mockserver/lint` | informa de las expectativas que nunca pueden coincidir, como hace `mock-server lint` |

## Ejecutar el servidor

| Operación | Petición | Qué hace |
| --- | --- | --- |
| Estado | `PUT /mockserver/status` | `200` con la versión y los puertos enlazados |
| Disponibilidad | `GET /mockserver/ready` | `200` con `{"status":"READY"}` cuando los inicializadores han terminado, `503` antes |
| Enlazar | `PUT /mockserver/bind` | escucha en más puertos |
| Configuración | `GET`, `PUT /mockserver/configuration` | lee o cambia la configuración mientras el servidor funciona ([Configuración](configuration.md)) |
| Configuración efectiva | `GET /mockserver/config` | cada propiedad con su valor y su origen ([Configuración](configuration.md)) |
| Métricas | `GET /mockserver/metrics` | texto de Prometheus, con [`metricsEnabled`](configuration.md); `PUT /mockserver/retrieve?type=METRICS` da los mismos conteos ([Observabilidad](observability.md)) |
| Panel | `GET /mockserver/dashboard` | el panel web, integrado en el binario ([Panel](dashboard.md)) |
| Detener | `PUT /mockserver/stop` | cierra los oyentes; las peticiones en curso terminan durante un máximo de [`stopDrainMillis`](configuration.md) |

## Más operaciones

Cada una tiene su página y sus rutas en el documento OpenAPI:

| Área | Rutas | Página |
| --- | --- | --- |
| gRPC | `/mockserver/grpc/*` | [gRPC](grpc.md) |
| Brokers AsyncAPI | `/mockserver/asyncapi` | [AsyncAPI](asyncapi.md) |
| Caos | `/mockserver/serviceChaos`, `/mockserver/tcpChaos`, `/mockserver/grpcChaos` | [Pruebas de caos](chaos-testing.md) |
| Almacenes de datos CRUD | `/mockserver/crud` | [Almacén de datos CRUD](crud-data-store.md) |
| Almacenamiento de archivos | `/mockserver/files/*` | [Almacenamiento de archivos](../../../guide/file-storage.md) |
| Reloj | `/mockserver/clock` | [Control del reloj](clock-control.md) |
| Deriva | `/mockserver/drift` | [Detección de deriva](../../../guide/drift-detection.md) |
| Escenarios | `/mockserver/scenario` | [Escenarios con estado](stateful-scenarios.md) |
| MCP | `/mockserver/mcp` | [Configuración de MCP](mcp-setup.md) |

Además de HTTP/1.1, el mismo puerto habla HTTP/2, TLS y protocolos binarios; HTTP/3
([`http3Port`](configuration.md))
y DNS ([`dnsEnabled`](configuration.md)) tienen puertos propios. Las operaciones que responde el servidor
están listadas en `src/control.rs` (`OPERATIONS`); `docs/coverage.md` y [`docs/divergences.md`](../../../divergences.md)
indican dónde un comportamiento aún se está completando.

Un callback de clase (`httpResponseClassCallback`, `httpForwardClassCallback`) nombra una clase que el servidor
encuentra entre sus [plugins de callback](../../../callback-plugins.md).
