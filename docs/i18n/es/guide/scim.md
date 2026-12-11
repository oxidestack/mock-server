# Simular un servicio SCIM

<!-- languages:begin -->
[English](../../../guide/scim.md) · [Русский](../../ru/guide/scim.md) · [中文](../../zh/guide/scim.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/scim.md: 08a94ce7d63d -->

SCIM 2.0 ([RFC 7644](https://datatracker.ietf.org/doc/html/rfc7644)) es la API con la que un proveedor de identidad o un
sistema de recursos humanos crea, actualiza y elimina los usuarios y grupos de una aplicación. Una sola petición,
`PUT /mockserver/scim`, da a mock-server esa API: guarda usuarios y grupos en memoria, y los crea, lee, lista, filtra,
ordena, reemplaza, modifica con parches y elimina como lo hace un servicio SCIM, con los documentos de descubrimiento que
un cliente lee primero.

Úsalo para probar el código que aprovisiona usuarios: un trabajo de sincronización de directorio, un conector, la
integración SCIM saliente de un proveedor de identidad. Tu código envía peticiones SCIM reales y recibe respuestas SCIM
reales, y después preguntas al servidor qué dejó tu código.

```mermaid
sequenceDiagram
    accTitle: Un trabajo de sincronización aprovisiona a una nueva empleada con la API SCIM simulada
    accDescr: El trabajo busca al usuario, lo crea, lo añade a un grupo y más tarde lo desactiva.
    participant J as Tu trabajo de sincronización
    participant M as mock-server
    J->>M: GET /scim/v2/Users?filter=userName eq "ada@example.com"
    M-->>J: 200, totalResults 0
    J->>M: POST /scim/v2/Users
    M-->>J: 201, el usuario con su id
    J->>M: PATCH /scim/v2/Groups/g-eng (add member)
    M-->>J: 200, el grupo con el miembro
    J->>M: PATCH /scim/v2/Users/{id} (active false)
    M-->>J: 200, el usuario desactivado
```

Los ejemplos de esta página simulan la API SCIM de un servicio de chat de equipo. El código bajo prueba es el trabajo que
mantiene los usuarios del chat en línea con el directorio de la empresa: descubre que falta la nueva empleada Ada, la
crea y la añade al grupo Engineering, donde ya está su colega Grace.

## Crear el servicio SCIM

Envía la configuración del servicio. Todos los campos son opcionales: un cuerpo vacío da un servicio en `/scim/v2` sin
usuarios ni grupos. Este exige el token que envía el trabajo de sincronización y arranca con un usuario y un grupo:

<!-- tabs -->

**Java**

```java
import java.util.List;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.mockserver.client.MockServerClient;
import org.mockserver.scim.ScimProviderConfiguration;

MockServerClient mockServer = new MockServerClient("localhost", 1080);
ObjectMapper json = new ObjectMapper();

mockServer.mockScimProvider(
    new ScimProviderConfiguration()
        .setRequireBearerToken(true)
        .setExpectedBearerToken("sync-token")
        .setInitialUsers(List.of((ObjectNode) json.readTree(
            "{\"id\": \"u-grace\", \"userName\": \"grace@example.com\", \"active\": true,"
                + " \"name\": {\"givenName\": \"Grace\", \"familyName\": \"Hopper\"}}")))
        .setInitialGroups(List.of((ObjectNode) json.readTree(
            "{\"id\": \"g-eng\", \"displayName\": \"Engineering\","
                + " \"members\": [{\"value\": \"u-grace\", \"display\": \"grace@example.com\"}]}")))
);
```

**JavaScript**

```javascript
// mockserver-client no tiene llamada para el servicio: envía la configuración por HTTP
await fetch('http://localhost:1080/mockserver/scim', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    requireBearerToken: true,
    expectedBearerToken: 'sync-token',
    initialUsers: [{
      id: 'u-grace', userName: 'grace@example.com', active: true,
      name: { givenName: 'Grace', familyName: 'Hopper' },
    }],
    initialGroups: [{
      id: 'g-eng', displayName: 'Engineering',
      members: [{ value: 'u-grace', display: 'grace@example.com' }],
    }],
  }),
});
```

**Python**

```python
import requests

# el cliente de Python no tiene llamada para el servicio: envía la configuración por HTTP
requests.put(
    "http://localhost:1080/mockserver/scim",
    json={
        "requireBearerToken": True,
        "expectedBearerToken": "sync-token",
        "initialUsers": [{
            "id": "u-grace", "userName": "grace@example.com", "active": True,
            "name": {"givenName": "Grace", "familyName": "Hopper"},
        }],
        "initialGroups": [{
            "id": "g-eng", "displayName": "Engineering",
            "members": [{"value": "u-grace", "display": "grace@example.com"}],
        }],
    },
).raise_for_status()
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/scim -d '{
  "requireBearerToken": true,
  "expectedBearerToken": "sync-token",
  "initialUsers": [{
    "id": "u-grace", "userName": "grace@example.com", "active": true,
    "name": { "givenName": "Grace", "familyName": "Hopper" }
  }],
  "initialGroups": [{
    "id": "g-eng", "displayName": "Engineering",
    "members": [{ "value": "u-grace", "display": "grace@example.com" }]
  }]
}'
```

<!-- /tabs -->

El servidor responde `201 Created` con las quince expectativas (expectations) que añadió, bajo la ruta base `/scim/v2`; el
cliente Java las devuelve como un `Expectation[]`. Sus ids empiezan por `scim` y la ruta base, con puntos en lugar de
barras: `scim.scim.v2.Users.list`, `scim.scim.v2.Users.create`, y así sucesivamente.

| Peticiones | Qué hacen |
| --- | --- |
| `GET`, `POST /scim/v2/Users` | listan usuarios; crean uno |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Users/{id}` | leen, reemplazan, modifican con parche, eliminan un usuario |
| `GET`, `POST /scim/v2/Groups` | listan grupos; crean uno |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Groups/{id}` | leen, reemplazan, modifican con parche, eliminan un grupo |
| `GET /scim/v2/ServiceProviderConfig` | las funciones que admite el servicio |
| `GET /scim/v2/ResourceTypes` | los tipos de recurso `User` y `Group` y sus endpoints |
| `GET /scim/v2/Schemas` | los esquemas `User` y `Group` |

Apunta el código bajo prueba a `http://localhost:1080/scim/v2` y dale el token.

## Aprovisionar un usuario

Una petición sin el token correcto recibe `401` y un error SCIM:

```bash status=401
curl -s http://localhost:1080/scim/v2/Users
```

```text
{
  "schemas" : [ "urn:ietf:params:scim:api:messages:2.0:Error" ],
  "detail" : "Unauthorized",
  "status" : "401"
}
```

Con él, el trabajo de sincronización busca a Ada por su nombre de usuario, no encuentra a nadie y la crea:

```bash status=200,201
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=userName eq "ada@example.com"' | jq -c '{totalResults, Resources}'

curl -s -i -X POST http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  -H 'Content-Type: application/scim+json' -d '{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User"],
  "userName": "ada@example.com",
  "name": { "givenName": "Ada", "familyName": "Lovelace" },
  "emails": [{ "value": "ada@example.com", "primary": true }],
  "active": true
}'
```

```text
{"totalResults":0,"Resources":[]}
HTTP/1.1 201 Created
content-type: application/scim+json
Location: http://localhost:1080/scim/v2/Users/5ae79d0d-a8fd-4d02-9791-24e435b51313
connection: keep-alive
content-length: 592

{
  "schemas" : [ "urn:ietf:params:scim:schemas:core:2.0:User" ],
  "userName" : "ada@example.com",
  "name" : {
    "givenName" : "Ada",
    "familyName" : "Lovelace"
  },
  "emails" : [ {
    "value" : "ada@example.com",
    "primary" : true
  } ],
  "active" : true,
  "meta" : {
    "created" : "2026-12-01T22:03:36.866093Z",
    "resourceType" : "User",
    "lastModified" : "2026-12-01T22:03:36.866109Z",
    "location" : "http://localhost:1080/scim/v2/Users/5ae79d0d-a8fd-4d02-9791-24e435b51313",
    "version" : "W/\"89c15fea\""
  },
  "id" : "5ae79d0d-a8fd-4d02-9791-24e435b51313"
}
```

El servidor conserva todos los atributos que recibe y añade `id` y `meta`; un `id` en la petición se ignora. Un usuario
necesita `userName` y un grupo `displayName`: sin él la respuesta es `400` con `scimType` `invalidValue`.

Después el trabajo añade a Ada a Engineering con un `PatchOp` que agrega a los `members` del grupo:

```bash
ADA=$(curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=userName eq "ada@example.com"' | jq -r '.Resources[0].id')

curl -s -X PATCH http://localhost:1080/scim/v2/Groups/g-eng -H 'Authorization: Bearer sync-token' -d '{
  "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [{
    "op": "add", "path": "members",
    "value": [{ "value": "'"$ADA"'", "display": "ada@example.com" }]
  }]
}' | jq -c '[.members[].display]'
```

```text
["grace@example.com","ada@example.com"]
```

Cuando Ada se va, el trabajo la desactiva en lugar de eliminarla:

```bash
ADA=$(curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=userName eq "ada@example.com"' | jq -r '.Resources[0].id')

curl -s -X PATCH "http://localhost:1080/scim/v2/Users/$ADA" -H 'Authorization: Bearer sync-token' -d '{
  "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [{ "op": "replace", "path": "active", "value": false }]
}' | jq -c '{userName, active}'
```

```text
{"userName":"ada@example.com","active":false}
```

## Comprobar lo que dejó tu código

El almacén es la evidencia: cuando el código bajo prueba ha terminado, léelo de nuevo y haz aserciones sobre él. Son
lecturas SCIM corrientes, así que las mismas peticiones sirven desde cualquier código de prueba:

```bash
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=active eq "false"' | jq -c '[.Resources[].userName]'

curl -s http://localhost:1080/scim/v2/Groups/g-eng -H 'Authorization: Bearer sync-token' \
  | jq -c '{displayName, members: [.members[].display]}'
```

```text
["ada@example.com"]
{"displayName":"Engineering","members":["grace@example.com","ada@example.com"]}
```

El servidor también registra cada petición, así que una [verificación](../../../guide/verification.md) puede comprobar cómo llegó el
código hasta ahí, por ejemplo que envió exactamente un `POST /scim/v2/Users`.

## Filtrar, ordenar y paginar listas

Una petición de lista, `GET .../Users` o `GET .../Groups`, admite los parámetros de consulta de RFC 7644 y los aplica en
este orden:

```mermaid
flowchart TD
    accTitle: Cómo responde el servicio SCIM a una petición de lista
    R[GET /scim/v2/Users?...] --> F{filter?}
    F -->|sí| K[conservar los recursos que coinciden]
    F -->|no| S
    K --> S{sortBy?}
    S -->|sí| O[ordenarlos, sortOrder ascendente o descendente]
    S -->|no| P
    O --> P[saltar hasta startIndex, tomar count]
    P --> L[200, una ListResponse]
```

- **`filter`** es una comparación sobre un atributo de primer nivel: `attribute eq "value"`, `co` (contiene), `sw`
  (empieza por) o `attribute pr` (presente y no vacío). Las comparaciones ignoran mayúsculas y minúsculas, el valor va
  siempre entre comillas (`active eq "false"`) y un atributo que ningún recurso tiene no coincide con nada. Cualquier
  otra cosa, `and`, `or`, `not`, `gt`, un subatributo (`name.familyName eq "Hopper"`) o un valor sin comillas, responde
  `400` con `scimType` `invalidFilter`.
- **`sortBy`** es un atributo, o un subatributo como `name.familyName`; **`sortOrder`** es `ascending`, el valor por
  defecto, o `descending`. El orden ignora mayúsculas y minúsculas, y los recursos sin el atributo quedan al final en
  cualquiera de los dos órdenes. Una ruta de atributo que no es un nombre, u otro `sortOrder`, responde `400` con
  `invalidValue`.
- **`startIndex`** (desde 1, el valor por defecto) y **`count`** (todos, por defecto) seleccionan una página.

```bash
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'sortBy=name.familyName' --data-urlencode 'sortOrder=descending' --data-urlencode 'count=1' \
  | jq -c '{totalResults, startIndex, itemsPerPage, users: [.Resources[].userName]}'
```

```text
{"totalResults":2,"startIndex":1,"itemsPerPage":1,"users":["ada@example.com"]}
```

`totalResults` cuenta los recursos que coincidieron; `itemsPerPage`, los de la página.

## Reemplazar, modificar con parche y eliminar

- **`PUT .../Users/{id}`** reemplaza el recurso con el cuerpo. El `id` sigue siendo el de la ruta y `meta.created` sigue
  siendo el original.
- **`PATCH .../Users/{id}`** aplica en orden las `Operations` de un `PatchOp`, todas o ninguna:

  | `op` | Con `path` | Sin `path` |
  | --- | --- | --- |
  | `add` | agrega al atributo si es un array (un valor array agrega cada elemento); si no, lo establece | combina los atributos del valor con el recurso |
  | `replace` | establece el atributo | combina los atributos del valor con el recurso |
  | `remove` | elimina el atributo | `400` |

  Un `path` es un atributo (`active`) o un nivel por debajo (`name.familyName`); las rutas con filtro, como
  `members[value eq "u-grace"]`, no se admiten. Las operaciones sobre `id`, `meta` y `schemas` se ignoran. Otro `op`,
  una ruta más profunda o un cuerpo sin array `Operations` responde `400` con `scimType` `invalidSyntax`.
- **`DELETE .../Users/{id}`** responde `204 No Content`. El servidor no quita al usuario de los grupos que lo listan: los
  `members` de un grupo contienen lo que puso tu código.

Un recurso que no existe responde `404` a las tres, y a `GET`.

## Probar un servicio al que le falta una función

Los servicios SCIM reales difieren en lo que admiten, y un cliente debe saber arreglárselas. Dos ajustes desactivan
funciones:

- `enforceFilter: false`: una petición de lista con `filter` responde `501`, y `ServiceProviderConfig` indica
  `"filter": {"supported": false}`;
- `enforcePatch: false`: todo `PATCH` responde `501`, y `ServiceProviderConfig` indica
  `"patch": {"supported": false}`.

```bash status=201,501
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/scim -d '{"basePath": "/basic/scim", "enforceFilter": false}'

curl -s -G http://localhost:1080/basic/scim/Users --data-urlencode 'filter=userName eq "ada@example.com"'
```

```text
{
  "schemas" : [ "urn:ietf:params:scim:api:messages:2.0:Error" ],
  "detail" : "filtering is not supported",
  "status" : "501"
}
```

Las operaciones en bloque, las etiquetas de entidad y los cambios de contraseña no se admiten, y `ServiceProviderConfig`
lo indica; la ordenación sí, con cualquier ajuste.

## Cómo funciona el servicio

### Varios servicios, uno por ruta base

Cada `PUT /mockserver/scim` crea un servicio en su `basePath`, con su propio almacén. Los servicios en rutas base
distintas funcionan en paralelo (el de arriba funciona en `/basic/scim` junto a `/scim/v2`); una segunda llamada con la
misma ruta base reemplaza ese servicio, datos incluidos. Una petición va al servicio con la ruta base más larga bajo la
que cae. Un [reinicio](clearing-and-resetting.md) elimina todos los servicios, sus datos y sus expectativas.

### Ids

`idStrategy` decide los ids de los recursos creados: `UUID`, el valor por defecto, da una cadena UUID aleatoria;
`AUTO_INCREMENT` da números, `1`, `2`, `3`, continuando después del id numérico más alto entre los recursos iniciales.
Un recurso inicial conserva el `id` que se le da; uno sin `id` se omite. El nombre se lee sin distinguir mayúsculas
(`auto_increment` funciona), y un valor que no nombra ninguno no se rechaza: el servicio usa `UUID`.

### Qué lleva un recurso

Todo recurso que devuelve el servidor tiene `schemas` (el esquema base `User` o `Group`, cuando se envió sin uno), `id` y
`meta` con `resourceType`, `created`, `location`, `lastModified` y `version`. `location` se construye con la cabecera
`Host` de la petición. `lastModified` y `version` se calculan cada vez que se devuelve el recurso, así que cambian de una
lectura a la siguiente y no dicen nada sobre si cambió. Las listas llegan en una `ListResponse`; los errores son un
`Error` SCIM con `status`, `detail` y, donde SCIM define uno, `scimType`; toda respuesta tiene el tipo de contenido
`application/scim+json`.

Cada servicio guarda como máximo 10 000 usuarios y 10 000 grupos; crear uno más allá de eso responde `500`.

### El token bearer

Con `requireBearerToken`, toda petición a usuarios y grupos necesita `Authorization: Bearer` con el
`expectedBearerToken`; cualquier otra responde `401` con `WWW-Authenticate: Bearer`. Sin `expectedBearerToken` no se
acepta ningún token, así que configura ambos. Los documentos de descubrimiento se responden sin token.

## Configuración

El cuerpo de `PUT /mockserver/scim`; todos los campos son opcionales. La [referencia de la API](api.md) tiene el esquema.

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `basePath` | `/scim/v2` | dónde están los endpoints del servicio; empieza por `/`, se descarta una `/` final y no puede ser `/mockserver` ni estar bajo él (`400`) |
| `idStrategy` | `UUID` | los ids de los recursos creados: `UUID` o `AUTO_INCREMENT`, en cualquier caso; cualquier otro valor se lee como `UUID` |
| `initialUsers` | ninguno | usuarios con los que arranca el servicio, cada uno con su `id` |
| `initialGroups` | ninguno | grupos con los que arranca el servicio, cada uno con su `id` |
| `enforceFilter` | `true` | aplicar `filter`; `false` responde `501` a una lista filtrada |
| `enforcePatch` | `true` | aplicar `PATCH`; `false` le responde `501` |
| `requireBearerToken` | `false` | exigir un token bearer en usuarios y grupos |
| `expectedBearerToken` | ninguno | el token que acepta `requireBearerToken` |

## Adónde ir después

| Para | Lee |
| --- | --- |
| comprobar las peticiones que envió tu código y cuántas veces | [Verificación](../../../guide/verification.md) |
| simular el proveedor de identidad con el que inician sesión los usuarios | [Simular un proveedor de OpenID Connect](oidc-provider.md), [SAML](saml.md) |
| crear el servicio desde el panel | [Panel](dashboard.md) |
| almacenar y servir otros recursos del mismo modo, a partir de tu propia definición | [Almacén de datos CRUD](crud-data-store.md) |
