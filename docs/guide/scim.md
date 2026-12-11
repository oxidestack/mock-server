# Mock a SCIM service

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/scim.md) · [中文](../i18n/zh/guide/scim.md) · [Español](../i18n/es/guide/scim.md)
<!-- languages:end -->

SCIM 2.0 ([RFC 7644](https://datatracker.ietf.org/doc/html/rfc7644)) is the API through which an identity provider or
an HR system creates, updates and removes an application's users and groups. One request, `PUT /mockserver/scim`,
gives mock-server that API: users and groups it stores in memory, created, read, listed, filtered, sorted, replaced,
patched and deleted as a SCIM service does, with the discovery documents a client reads first.

Use it to test the code that provisions users: a directory sync job, a connector, an identity provider's outbound
SCIM integration. Your code sends real SCIM requests and gets real SCIM answers, and afterwards you ask the server
what your code left behind.

```mermaid
sequenceDiagram
    accTitle: A sync job provisions a new employee through the mock SCIM API
    accDescr: The job looks the user up, creates her, adds her to a group, and later deactivates her.
    participant J as Your sync job
    participant M as mock-server
    J->>M: GET /scim/v2/Users?filter=userName eq "ada@example.com"
    M-->>J: 200, totalResults 0
    J->>M: POST /scim/v2/Users
    M-->>J: 201, the user with its id
    J->>M: PATCH /scim/v2/Groups/g-eng (add member)
    M-->>J: 200, the group with the member
    J->>M: PATCH /scim/v2/Users/{id} (active false)
    M-->>J: 200, the deactivated user
```

The examples on this page mock the SCIM API of a team chat service. The code under test is the job that keeps the
chat service's users in step with the company directory: it finds the new employee Ada missing, creates her, and adds
her to the group Engineering, where her colleague Grace already is.

## Create the SCIM service

Send the service's configuration. Every field is optional: an empty body gives a service at `/scim/v2` with no users
or groups. This one requires the token the sync job sends, and starts with one user and one group:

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
// mockserver-client has no call for the service: send the configuration over HTTP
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

# the Python client has no call for the service: send the configuration over HTTP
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

The server answers `201 Created` with the fifteen expectations it added, under the base path `/scim/v2`; the Java
client returns them as an `Expectation[]`. Their ids start with `scim` and the base path, dots for slashes:
`scim.scim.v2.Users.list`, `scim.scim.v2.Users.create`, and so on.

| Requests | What they do |
| --- | --- |
| `GET`, `POST /scim/v2/Users` | list users; create one |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Users/{id}` | read, replace, patch, delete one user |
| `GET`, `POST /scim/v2/Groups` | list groups; create one |
| `GET`, `PUT`, `PATCH`, `DELETE /scim/v2/Groups/{id}` | read, replace, patch, delete one group |
| `GET /scim/v2/ServiceProviderConfig` | the features the service supports |
| `GET /scim/v2/ResourceTypes` | the `User` and `Group` resource types and their endpoints |
| `GET /scim/v2/Schemas` | the `User` and `Group` schemas |

Point the code under test at `http://localhost:1080/scim/v2`, and give it the token.

## Provision a user

A request without the right token gets `401` and a SCIM error:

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

With it, the sync job looks Ada up by her user name, finds no one, and creates her:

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

The server keeps every attribute it is sent, and adds `id` and `meta`; an `id` in the request is ignored. A user
needs a `userName`, a group a `displayName`: without one the answer is `400` with `scimType` `invalidValue`.

Then the job adds Ada to Engineering, with a `PatchOp` that appends to the group's `members`:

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

When Ada leaves, the job deactivates her rather than deleting her:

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

## Check what your code left behind

The store is the evidence: after the code under test has run, read it back and assert on it. These are ordinary
SCIM reads, so the same requests work from any test code:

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

The server also records every request, so a [verification](verification.md) can check how the code got there, for
example that it sent exactly one `POST /scim/v2/Users`.

## Filter, sort and page lists

A list request, `GET .../Users` or `GET .../Groups`, takes the query parameters of RFC 7644 and applies them in this
order:

```mermaid
flowchart TD
    accTitle: How the SCIM service answers a list request
    R[GET /scim/v2/Users?...] --> F{filter?}
    F -->|yes| K[keep the resources that match]
    F -->|no| S
    K --> S{sortBy?}
    S -->|yes| O[order them, sortOrder ascending or descending]
    S -->|no| P
    O --> P[skip to startIndex, take count]
    P --> L[200, a ListResponse]
```

- **`filter`** is one comparison on a top-level attribute: `attribute eq "value"`, `co` (contains), `sw` (starts
  with), or `attribute pr` (present and not empty). Comparisons ignore case, the value is always quoted
  (`active eq "false"`), and an attribute no resource has matches nothing. Anything else, `and`, `or`, `not`, `gt`,
  a sub-attribute (`name.familyName eq "Hopper"`) or an unquoted value, answers `400` with `scimType`
  `invalidFilter`.
- **`sortBy`** is an attribute, or a sub-attribute such as `name.familyName`; **`sortOrder`** is `ascending`, the
  default, or `descending`. The order ignores case, and resources without the attribute come last in either order.
  An attribute path that is not a name, or another `sortOrder`, answers `400` with `invalidValue`.
- **`startIndex`** (from 1, the default) and **`count`** (all, by default) select a page.

```bash
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'sortBy=name.familyName' --data-urlencode 'sortOrder=descending' --data-urlencode 'count=1' \
  | jq -c '{totalResults, startIndex, itemsPerPage, users: [.Resources[].userName]}'
```

```text
{"totalResults":2,"startIndex":1,"itemsPerPage":1,"users":["ada@example.com"]}
```

`totalResults` counts the resources that matched; `itemsPerPage` those on the page.

## Replace, patch and delete

- **`PUT .../Users/{id}`** replaces the resource with the body. The `id` stays the path's, and `meta.created` stays
  the original's.
- **`PATCH .../Users/{id}`** applies a `PatchOp`'s `Operations` in order, all or none:

  | `op` | With a `path` | Without a `path` |
  | --- | --- | --- |
  | `add` | appends to the attribute if it is an array (an array value appends each item), else sets it | merges the value's attributes into the resource |
  | `replace` | sets the attribute | merges the value's attributes into the resource |
  | `remove` | removes the attribute | `400` |

  A `path` is an attribute (`active`) or one level below it (`name.familyName`); filtered paths such as
  `members[value eq "u-grace"]` are not supported. Operations on `id`, `meta` and `schemas` are ignored. Another
  `op`, a deeper path, or a body without an `Operations` array answers `400` with `scimType` `invalidSyntax`.
- **`DELETE .../Users/{id}`** answers `204 No Content`. The server does not remove the user from the groups that list
  it: a group's `members` hold whatever your code put there.

A resource that does not exist answers `404` to all three, and to `GET`.

## Test a service that lacks a feature

Real SCIM services differ in what they support, and a client should cope. Two settings turn features off:

- `enforceFilter: false`: a list request with a `filter` answers `501`, and `ServiceProviderConfig` says
  `"filter": {"supported": false}`;
- `enforcePatch: false`: every `PATCH` answers `501`, and `ServiceProviderConfig` says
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

Bulk operations, entity tags and password changes are not supported, and `ServiceProviderConfig` says so; sorting is,
whatever the settings.

## How the service works

### Several services, one per base path

Each `PUT /mockserver/scim` creates a service at its `basePath`, with its own store. Services at different base paths
run side by side (the one above runs at `/basic/scim` next to `/scim/v2`); a second call with the same base path
replaces that service, its data included. A request goes to the service with the longest base path it falls under.
A [reset](clearing-and-resetting.md) removes every service, its data and its expectations.

### Ids

`idStrategy` decides the ids of created resources: `UUID`, the default, gives a random UUID string; `AUTO_INCREMENT`
gives numbers, `1`, `2`, `3`, continuing after the highest numeric id among the initial resources. An initial
resource keeps the `id` it is given; one without an `id` is left out. The name is read without regard to case
(`auto_increment` works), and a value that names neither is not refused: the service uses `UUID`.

### What a resource carries

Every resource the server returns has `schemas` (the core `User` or `Group` schema, when it was sent without one),
`id`, and `meta` with `resourceType`, `created`, `location`, `lastModified` and `version`. `location` is built from
the request's `Host` header. `lastModified` and `version` are computed each time the resource is returned, so they
change from one read to the next and say nothing about whether it changed. Lists come in a `ListResponse`; errors are
a SCIM `Error` with `status`, `detail` and, where SCIM defines one, `scimType`; every answer has the content type
`application/scim+json`.

Each service holds at most 10,000 users and 10,000 groups; a create beyond that answers `500`.

### The bearer token

With `requireBearerToken`, every request to the users and groups needs `Authorization: Bearer` with the
`expectedBearerToken`; any other answers `401` with `WWW-Authenticate: Bearer`. Without an `expectedBearerToken` no
token is accepted, so set both. The discovery documents are answered without a token.

## Configuration

The body of `PUT /mockserver/scim`; every field is optional. The [API reference](api.md) has the schema.

| Field | Default | Meaning |
| --- | --- | --- |
| `basePath` | `/scim/v2` | where the service's endpoints are; starts with `/`, a trailing `/` is dropped, and it may not be or lie under `/mockserver` (`400`) |
| `idStrategy` | `UUID` | the ids of created resources: `UUID` or `AUTO_INCREMENT`, in any case; any other value reads as `UUID` |
| `initialUsers` | none | users the service starts with, each with its `id` |
| `initialGroups` | none | groups the service starts with, each with its `id` |
| `enforceFilter` | `true` | apply `filter`; `false` answers a filtered list `501` |
| `enforcePatch` | `true` | apply `PATCH`; `false` answers it `501` |
| `requireBearerToken` | `false` | require a bearer token on users and groups |
| `expectedBearerToken` | none | the token `requireBearerToken` accepts |

## Where to go next

| To | Read |
| --- | --- |
| check the requests your code sent, and how often | [Verification](verification.md) |
| mock the identity provider the users sign in with | [Mock an OpenID Connect provider](oidc-provider.md), [SAML](saml.md) |
| create the service from the dashboard | [Dashboard](dashboard.md) |
| store and serve other resources the same way, from your own definition | [CRUD data store](crud-data-store.md) |
