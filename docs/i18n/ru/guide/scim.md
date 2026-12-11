# Имитация сервиса SCIM

<!-- languages:begin -->
[English](../../../guide/scim.md) · **Русский** · [中文](../../zh/guide/scim.md) · [Español](../../es/guide/scim.md)
<!-- languages:end -->
<!-- translation of docs/guide/scim.md: 08a94ce7d63d -->

SCIM 2.0 ([RFC 7644](https://datatracker.ietf.org/doc/html/rfc7644)) — это API, через которое провайдер удостоверений
или кадровая система создаёт, обновляет и удаляет пользователей и группы приложения. Один запрос,
`PUT /mockserver/scim`, даёт mock-server такое API: пользователей и группы он хранит в памяти и создаёт, читает,
перечисляет, фильтрует, сортирует, заменяет, изменяет патчем и удаляет так, как это делает сервис SCIM, а вместе с ними
отдаёт документы обнаружения, которые клиент читает первыми.

Используйте это, чтобы проверять код, который заводит пользователей: задачу синхронизации каталога, коннектор,
исходящую SCIM-интеграцию провайдера удостоверений. Ваш код шлёт настоящие запросы SCIM и получает настоящие ответы
SCIM, а потом вы спрашиваете у сервера, что после себя оставил код.

```mermaid
sequenceDiagram
    accTitle: Задача синхронизации заводит нового сотрудника через имитацию SCIM API
    accDescr: Задача ищет пользователя, создаёт его, добавляет в группу, а позже деактивирует.
    participant J as Ваша задача синхронизации
    participant M as mock-server
    J->>M: GET /scim/v2/Users?filter=userName eq "ada@example.com"
    M-->>J: 200, totalResults 0
    J->>M: POST /scim/v2/Users
    M-->>J: 201, пользователь с его id
    J->>M: PATCH /scim/v2/Groups/g-eng (add member)
    M-->>J: 200, группа с новым участником
    J->>M: PATCH /scim/v2/Users/{id} (active false)
    M-->>J: 200, деактивированный пользователь
```

Примеры на этой странице имитируют SCIM API сервиса командного чата. Тестируемый код — задача, которая держит
пользователей чата в соответствии с корпоративным каталогом: она обнаруживает, что нового сотрудника Ады в чате нет,
создаёт её и добавляет в группу Engineering, где уже состоит её коллега Грейс.

## Создайте сервис SCIM

Отправьте конфигурацию сервиса. Все поля необязательны: пустое тело даёт сервис по адресу `/scim/v2` без пользователей и
групп. Этот сервис требует токен, который шлёт задача синхронизации, и стартует с одним пользователем и одной группой:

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
// в mockserver-client нет вызова для сервиса: отправьте конфигурацию по HTTP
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

# в клиенте Python нет вызова для сервиса: отправьте конфигурацию по HTTP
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

Сервер отвечает `201 Created` и возвращает пятнадцать добавленных ожиданий по базовому пути `/scim/v2`; клиент Java
отдаёт их как `Expectation[]`. Их id начинаются с `scim` и базового пути, где точки заменяют косые черты:
`scim.scim.v2.Users.list`, `scim.scim.v2.Users.create` и так далее.

| Запросы | Что они делают |
| --- | --- |
| `GET`, `POST /scim/v2/Users` | перечисляют пользователей; создают одного |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Users/{id}` | читают, заменяют, патчат, удаляют одного пользователя |
| `GET`, `POST /scim/v2/Groups` | перечисляют группы; создают одну |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Groups/{id}` | читают, заменяют, патчат, удаляют одну группу |
| `GET /scim/v2/ServiceProviderConfig` | возможности, которые поддерживает сервис |
| `GET /scim/v2/ResourceTypes` | типы ресурсов `User` и `Group` и их конечные точки |
| `GET /scim/v2/Schemas` | схемы `User` и `Group` |

Направьте тестируемый код на `http://localhost:1080/scim/v2` и дайте ему токен.

## Заведите пользователя

Запрос без правильного токена получает `401` и ошибку SCIM:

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

С токеном задача синхронизации ищет Аду по имени пользователя, никого не находит и создаёт её:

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

Сервер сохраняет каждый присланный атрибут и добавляет `id` и `meta`; `id` из запроса игнорируется. Пользователю нужен
`userName`, группе — `displayName`: без него ответ `400` с `scimType` `invalidValue`.

Затем задача добавляет Аду в Engineering с помощью `PatchOp`, который дописывает в `members` группы:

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

Когда Ада уходит, задача деактивирует её, а не удаляет:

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

## Проверьте, что оставил ваш код

Хранилище — это улика: после того как тестируемый код отработал, прочитайте его обратно и проверьте. Это обычные чтения
SCIM, поэтому те же запросы работают из любого тестового кода:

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

Сервер также записывает каждый запрос, поэтому [проверка](../../../guide/verification.md) может подтвердить, как код к этому пришёл,
например что он отправил ровно один `POST /scim/v2/Users`.

## Фильтрация, сортировка и постраничный вывод списков

Запрос списка, `GET .../Users` или `GET .../Groups`, принимает параметры запроса из RFC 7644 и применяет их в таком
порядке:

```mermaid
flowchart TD
    accTitle: Как сервис SCIM отвечает на запрос списка
    R[GET /scim/v2/Users?...] --> F{filter?}
    F -->|да| K[оставить подходящие ресурсы]
    F -->|нет| S
    K --> S{sortBy?}
    S -->|да| O[упорядочить, sortOrder по возрастанию или по убыванию]
    S -->|нет| P
    O --> P[пропустить до startIndex, взять count]
    P --> L[200, ListResponse]
```

- **`filter`** — одно сравнение по атрибуту верхнего уровня: `attribute eq "value"`, `co` (содержит), `sw` (начинается
  с) или `attribute pr` (присутствует и не пуст). Сравнения не учитывают регистр, значение всегда в кавычках
  (`active eq "false"`), а атрибут, которого нет ни у одного ресурса, не совпадает ни с чем. Всё остальное — `and`,
  `or`, `not`, `gt`, податрибут (`name.familyName eq "Hopper"`) или значение без кавычек — даёт `400` с `scimType`
  `invalidFilter`.
- **`sortBy`** — атрибут или податрибут, например `name.familyName`; **`sortOrder`** — `ascending` (по умолчанию) или
  `descending`. Порядок не учитывает регистр, а ресурсы без атрибута идут последними при любом порядке. Путь атрибута,
  не являющийся именем, или другое значение `sortOrder` даёт `400` с `invalidValue`.
- **`startIndex`** (с 1, по умолчанию) и **`count`** (по умолчанию все) выбирают страницу.

```bash
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'sortBy=name.familyName' --data-urlencode 'sortOrder=descending' --data-urlencode 'count=1' \
  | jq -c '{totalResults, startIndex, itemsPerPage, users: [.Resources[].userName]}'
```

```text
{"totalResults":2,"startIndex":1,"itemsPerPage":1,"users":["ada@example.com"]}
```

`totalResults` считает совпавшие ресурсы; `itemsPerPage` — те, что на странице.

## Замена, патч и удаление

- **`PUT .../Users/{id}`** заменяет ресурс телом запроса. `id` остаётся из пути, а `meta.created` — исходным.
- **`PATCH .../Users/{id}`** применяет `Operations` из `PatchOp` по порядку, все или ни одной:

  | `op` | С `path` | Без `path` |
  | --- | --- | --- |
  | `add` | дописывает в атрибут, если он массив (значение-массив дописывает каждый элемент), иначе задаёт его | вливает атрибуты значения в ресурс |
  | `replace` | задаёт атрибут | вливает атрибуты значения в ресурс |
  | `remove` | удаляет атрибут | `400` |

  `path` — это атрибут (`active`) или уровень под ним (`name.familyName`); пути с фильтром, такие как
  `members[value eq "u-grace"]`, не поддерживаются. Операции над `id`, `meta` и `schemas` игнорируются. Другой `op`,
  более глубокий путь или тело без массива `Operations` даёт `400` с `scimType` `invalidSyntax`.
- **`DELETE .../Users/{id}`** отвечает `204 No Content`. Сервер не убирает пользователя из групп, где он перечислен:
  `members` группы содержит то, что положил ваш код.

Несуществующий ресурс получает `404` на все три запроса, как и на `GET`.

## Проверьте сервис, которому чего-то не хватает

Настоящие сервисы SCIM различаются по тому, что поддерживают, и клиент должен с этим справляться. Две настройки
отключают возможности:

- `enforceFilter: false`: запрос списка с `filter` получает `501`, а `ServiceProviderConfig` сообщает
  `"filter": {"supported": false}`;
- `enforcePatch: false`: каждый `PATCH` получает `501`, а `ServiceProviderConfig` сообщает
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

Массовые операции, теги сущностей и смена пароля не поддерживаются, и `ServiceProviderConfig` об этом сообщает;
сортировка поддерживается при любых настройках.

## Как работает сервис

### Несколько сервисов, по одному на базовый путь

Каждый `PUT /mockserver/scim` создаёт сервис по его `basePath` с собственным хранилищем. Сервисы с разными базовыми
путями работают бок о бок (тот, что выше, работает на `/basic/scim` рядом с `/scim/v2`); второй вызов с тем же базовым
путём заменяет этот сервис вместе с данными. Запрос попадает в сервис с самым длинным базовым путём, под которым он
лежит. [Сброс](clearing-and-resetting.md) удаляет все сервисы, их данные и ожидания.

### Идентификаторы

`idStrategy` определяет id создаваемых ресурсов: `UUID` (по умолчанию) даёт случайную строку UUID; `AUTO_INCREMENT` даёт
числа `1`, `2`, `3`, продолжая после наибольшего числового id среди начальных ресурсов. Начальный ресурс сохраняет
заданный `id`; ресурс без `id` пропускается. Имя читается без учёта регистра (`auto_increment` работает), а значение,
не совпадающее ни с одним, не отвергается: сервис использует `UUID`.

### Что несёт ресурс

Каждый возвращаемый сервером ресурс содержит `schemas` (основную схему `User` или `Group`, если он был отправлен без неё),
`id` и `meta` с `resourceType`, `created`, `location`, `lastModified` и `version`. `location` строится из заголовка
`Host` запроса. `lastModified` и `version` вычисляются при каждой выдаче ресурса, поэтому меняются от чтения к чтению и
ничего не говорят о том, менялся ли ресурс. Списки приходят в `ListResponse`; ошибки — это SCIM `Error` с `status`,
`detail` и, где SCIM его определяет, `scimType`; каждый ответ имеет тип содержимого `application/scim+json`.

Каждый сервис хранит не более 10 000 пользователей и 10 000 групп; создание сверх этого даёт `500`.

### Токен-носитель

С `requireBearerToken` каждый запрос к пользователям и группам требует `Authorization: Bearer` с
`expectedBearerToken`; любой другой получает `401` с `WWW-Authenticate: Bearer`. Без `expectedBearerToken` не
принимается никакой токен, поэтому задавайте оба. Документы обнаружения отдаются без токена.

## Конфигурация

Тело `PUT /mockserver/scim`; все поля необязательны. Схема есть в [справочнике API](api.md).

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `basePath` | `/scim/v2` | где находятся конечные точки сервиса; начинается с `/`, завершающий `/` отбрасывается, путь не может быть `/mockserver` или лежать под ним (`400`) |
| `idStrategy` | `UUID` | id создаваемых ресурсов: `UUID` или `AUTO_INCREMENT` в любом регистре; любое другое значение читается как `UUID` |
| `initialUsers` | нет | пользователи, с которыми стартует сервис, каждый со своим `id` |
| `initialGroups` | нет | группы, с которыми стартует сервис, каждая со своим `id` |
| `enforceFilter` | `true` | применять `filter`; `false` отвечает на список с фильтром `501` |
| `enforcePatch` | `true` | применять `PATCH`; `false` отвечает на него `501` |
| `requireBearerToken` | `false` | требовать токен-носитель для пользователей и групп |
| `expectedBearerToken` | нет | токен, который принимает `requireBearerToken` |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| проверить, какие запросы отправил ваш код и сколько раз | [Проверка запросов](../../../guide/verification.md) |
| имитировать провайдер удостоверений, через который входят пользователи | [Имитация провайдера OpenID Connect](oidc-provider.md), [SAML](saml.md) |
| создать сервис из дашборда | [Дашборд](dashboard.md) |
| хранить и отдавать другие ресурсы так же, по вашему собственному описанию | [Хранилище CRUD](crud-data-store.md) |
