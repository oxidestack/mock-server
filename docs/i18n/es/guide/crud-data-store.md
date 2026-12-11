# Almacén de datos CRUD

<!-- languages:begin -->
[English](../../../guide/crud-data-store.md) · [Русский](../../ru/guide/crud-data-store.md) · [中文](../../zh/guide/crud-data-store.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/crud-data-store.md: e359c8610962 -->

Algunos servicios a los que llama tu código son simples almacenes de registros: crea un pedido, lo lee de vuelta, lo
cambia, lo borra. Escribir una expectativa para cada paso de esa conversación es lento, y las expectativas no recuerdan
lo que se creó. Un **recurso CRUD** lo hace por ti: una petición al plano de control registra una ruta base, y el
servidor responde después a las peticiones de crear, leer, actualizar y borrar en ella desde un pequeño almacén en
memoria.

Los ejemplos de esta página simulan la API de pedidos de una tienda: el código bajo prueba lista pedidos, hace uno,
cambia su cantidad y lo cancela, todo bajo `/orders`.

```mermaid
sequenceDiagram
    accTitle: Un recurso CRUD guarda los pedidos que crea el código bajo prueba
    accDescr: La prueba registra /orders una vez; el código bajo prueba crea, lee y borra después un pedido, y el servidor responde a cada petición desde su almacén.
    participant T as Tu prueba
    participant M as mock-server
    participant C as Código bajo prueba
    T->>M: PUT /mockserver/crud {"basePath": "/orders"}
    M-->>T: 201 Created
    C->>M: POST /orders {"item": "42", "qty": 1}
    M-->>C: 201 {"item": "42", "qty": 1, "id": 8}
    C->>M: GET /orders/8
    M-->>C: 200 el pedido almacenado
    C->>M: DELETE /orders/8
    M-->>C: 204 No Content
```

## Registrar un recurso

Envía la ruta base y, si la prueba lo necesita, los registros con los que empieza el almacén. El pedido 7 ya está cuando
arranca el código bajo prueba:

<!-- tabs -->

**Java**

```java
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import org.mockserver.client.MockServerClient;
import org.mockserver.model.CrudExpectationsDefinition;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

ObjectNode order7 = new ObjectMapper().createObjectNode()
    .put("id", 7)
    .put("item", "42")
    .put("qty", 2);

mockServer.crud(
    new CrudExpectationsDefinition()
        .withBasePath("/orders")
        .withInitialData(List.of(order7))
);
```

**JavaScript**

```javascript
// el cliente de Node no tiene llamada para recursos CRUD: envía la petición tú mismo
await fetch('http://localhost:1080/mockserver/crud', {
  method: 'PUT',
  body: JSON.stringify({
    basePath: '/orders',
    initialData: [{ id: 7, item: '42', qty: 2 }],
  }),
});
```

**Python**

```python
# el cliente de Python no tiene llamada para recursos CRUD: envía la petición tú mismo
import requests

requests.put(
    "http://localhost:1080/mockserver/crud",
    json={
        "basePath": "/orders",
        "initialData": [{"id": 7, "item": "42", "qty": 2}],
    },
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/crud -d '{
  "basePath": "/orders",
  "initialData": [
    { "id": 7, "item": "42", "qty": 2 }
  ]
}'
```

<!-- /tabs -->

El servidor responde `201 Created` con la definición que registró, con los valores por defecto rellenados:

```text
{
  "basePath" : "/orders",
  "idField" : "id",
  "idStrategy" : "AUTO_INCREMENT",
  "itemCount" : 1
}
```

## Trabajar con los registros

A partir de ahora el servidor responde por sí mismo a estas peticiones en `/orders`. El código bajo prueba hace un
pedido; el servidor le da el siguiente id después del más alto que tiene, 8, y responde con el registro tal como quedó
almacenado:

```bash status=201
curl -i -X POST http://localhost:1080/orders -d '{ "item": "42", "qty": 1 }'
```

```text
HTTP/1.1 201 Created
content-type: application/json; charset=utf-8
connection: keep-alive
content-length: 28

{"item":"42","qty":1,"id":8}
```

Listar devuelve todos los registros, en el orden en que se añadieron:

```bash
curl -s http://localhost:1080/orders
```

```text
[{"id":7,"item":"42","qty":2},{"item":"42","qty":1,"id":8}]
```

`PATCH` cambia solo los campos que envía; el id sigue siendo el de la ruta, aunque el cuerpo nombre otro:

```bash
curl -s -X PATCH http://localhost:1080/orders/8 -d '{ "qty": 5 }'
```

```text
{"item":"42","qty":5,"id":8}
```

`PUT` sustituye el registro entero, así que un campo que el cuerpo omite desaparece. `DELETE` lo elimina, y desde
entonces el registro es desconocido:

```bash status=200,204,404
curl -s -X PUT http://localhost:1080/orders/8 -d '{ "item": "43", "qty": 1 }'
curl -i -X DELETE http://localhost:1080/orders/8
curl -i http://localhost:1080/orders/8
```

Un registro que no existe responde `404` con un cuerpo JSON breve, `{"error":"not found"}`.

## Filtrar, ordenar y paginar la lista

La lista admite parámetros de consulta, de modo que el código bajo prueba puede pedir los pedidos de un cliente, los más
nuevos primero, una página cada vez. Con cualquiera de ellos, la respuesta lleva el recuento antes de paginar en
`X-Total-Count`, la página en `X-Page` y, si se pidió, el tamaño de página en `X-Page-Size`:

```bash
curl -i "http://localhost:1080/orders?filterField=item&filterValue=42&sortBy=qty&sortOrder=desc&size=10"
```

| Parámetro | Qué hace |
| --- | --- |
| `filterField`, `filterValue` | conserva los registros cuyo campo es igual al valor, sin distinguir mayúsculas; se dan juntos o ninguno. Un nombre con puntos (`customer.country`) entra en un objeto anidado |
| `sortBy` | ordena por este campo, comparado como texto sin distinguir mayúsculas (así `10` va antes que `9`); los registros que no lo tienen van al final |
| `sortOrder` | `asc` (por defecto) o `desc`, también `ascending` y `descending`; necesita `sortBy` |
| `size` | registros por página; ninguno, o `0`, devuelve todos |
| `page` | la página que se devuelve, desde `0` |

Un parámetro que el servidor no puede leer (un `page` que no es un entero, un `sortOrder` sin `sortBy`) responde `400`
con el motivo como `{"error": …}`.

## Cómo funciona

- **Antes que las expectativas.** Una petición se ofrece primero a los recursos registrados; solo cuando ninguno la
  toma empieza la coincidencia con expectativas. El recurso toma `GET` y `POST` en la ruta base, y `GET`, `PUT`,
  `PATCH` y `DELETE` en la ruta base más un segmento. Cualquier otra petición, `DELETE /orders` o `GET /orders/8/lines`
  por ejemplo, sigue hacia las expectativas, de modo que las expectativas pueden añadir lo que el recurso no responde.
- **Registradas como cualquier petición.** Las peticiones que responde un recurso se registran con las respuestas que
  dio, así que una [verificación](../../../guide/verification.md) las cuenta y [recuperar](../../../guide/verification.md) las muestra.
- **Ids.** `AUTO_INCREMENT` da el id numérico más alto visto hasta ahora más uno, empezando en `1` en un almacén
  vacío; los registros iniciales con ids numéricos adelantan ese contador. `UUID` da un UUID aleatorio como cadena. Un
  registro inicial sin el campo id se deja fuera del almacén.
- **Varios recursos** conviven, cada uno en su propia ruta base. Registrar de nuevo una ruta base sustituye el recurso
  que hay allí, registros incluidos.
- **Un [reinicio](clearing-and-resetting.md) elimina todos los recursos**, no solo sus registros: regístralos de nuevo
  después. Limpiar expectativas deja los recursos en paz.
- **Límites.** Un almacén guarda como máximo 10 000 registros; un `POST` más allá responde
  `507 Insufficient Storage`.

## Referencia

### Registrar: `PUT /mockserver/crud`

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `basePath` | obligatorio | la ruta del recurso, como `/orders`; debe empezar por `/`, no ser `/` mismo, ni contener `..`, ni estar bajo `/mockserver`. Una `/` final se ignora |
| `idField` | `id` | el campo de cada registro que guarda su id |
| `idStrategy` | `AUTO_INCREMENT` | cómo crea un id `POST`: `AUTO_INCREMENT` o `UUID`; cualquier otro valor se lee como el valor por defecto |
| `initialData` | ninguno | los registros con los que empieza el almacén, un array de objetos JSON |

La respuesta es `201` con la definición registrada e `itemCount`, el número de registros con los que empieza el
almacén. Una definición que el servidor rechaza responde `400` con el motivo como texto, como `basePath is required` o
`failed to register CRUD resource: basePath must not overlap with the /mockserver control plane`.

### Las peticiones que responde un recurso

| Petición | Respuesta |
| --- | --- |
| `GET <basePath>` | `200`, los registros como array JSON, filtrados, ordenados y paginados como se ha descrito |
| `POST <basePath>` | `201`, el registro nuevo con el id que le dio el servidor; `507` cuando el almacén está lleno |
| `GET <basePath>/<id>` | `200`, el registro |
| `PUT <basePath>/<id>` | `200`, el cuerpo almacenado como registro, con el id de la ruta |
| `PATCH <basePath>/<id>` | `200`, el registro con los campos de primer nivel del cuerpo reemplazados o añadidos; el campo id no cambia |
| `DELETE <basePath>/<id>` | `204`, sin cuerpo |

Un id desconocido responde `404`; un cuerpo ausente o que no es un objeto JSON responde `400`. Toda respuesta con cuerpo
es `application/json`.

## Adónde ir después

- Registros que necesitan más que un almacén, como un pedido cuyo estado avanza con cada petición:
  [Escenarios con estado](../../../guide/stateful-scenarios.md).
- Archivos de datos que la prueba sube al servidor: [Almacenamiento de archivos](../../../guide/file-storage.md).
