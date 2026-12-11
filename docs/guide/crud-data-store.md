# CRUD data store

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/crud-data-store.md) · [中文](../i18n/zh/guide/crud-data-store.md) · [Español](../i18n/es/guide/crud-data-store.md)
<!-- languages:end -->

Some services your code calls are plain stores of records: it creates an order, reads it back, changes it, deletes
it. Writing an expectation for every step of such a conversation is slow, and the expectations cannot remember what
was created. A **CRUD resource** does it for you: one request to the control plane registers a base path, and the
server then answers create, read, update and delete requests on it from a small in-memory store.

The examples on this page mock the orders API of a shop: the code under test lists orders, places one, changes its
quantity and cancels it, all under `/orders`.

```mermaid
sequenceDiagram
    accTitle: A CRUD resource keeps the orders the code under test creates
    accDescr: The test registers /orders once; the code under test then creates, reads and deletes an order, and the server answers each from its store.
    participant T as Your test
    participant M as mock-server
    participant C as Code under test
    T->>M: PUT /mockserver/crud {"basePath": "/orders"}
    M-->>T: 201 Created
    C->>M: POST /orders {"item": "42", "qty": 1}
    M-->>C: 201 {"item": "42", "qty": 1, "id": 8}
    C->>M: GET /orders/8
    M-->>C: 200 the stored order
    C->>M: DELETE /orders/8
    M-->>C: 204 No Content
```

## Register a resource

Send the base path, and the records the store starts with if the test needs some. Order 7 is already there when the
code under test starts:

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
// the Node client has no call for CRUD resources: send the request yourself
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
# the Python client has no call for CRUD resources: send the request yourself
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

The server answers `201 Created` with the definition it registered, the defaults filled in:

```text
{
  "basePath" : "/orders",
  "idField" : "id",
  "idStrategy" : "AUTO_INCREMENT",
  "itemCount" : 1
}
```

## Work with the records

From now on the server answers these requests on `/orders` itself. The code under test places an order; the server
gives it the next id after the highest one it holds, 8, and answers with the record as stored:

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

Listing returns every record, in the order they were added:

```bash
curl -s http://localhost:1080/orders
```

```text
[{"id":7,"item":"42","qty":2},{"item":"42","qty":1,"id":8}]
```

`PATCH` changes only the fields it sends; the id stays what the path says, even when the body names another:

```bash
curl -s -X PATCH http://localhost:1080/orders/8 -d '{ "qty": 5 }'
```

```text
{"item":"42","qty":5,"id":8}
```

`PUT` replaces the whole record, so a field the body leaves out is gone. `DELETE` removes it, and from then on the
record is unknown:

```bash status=200,204,404
curl -s -X PUT http://localhost:1080/orders/8 -d '{ "item": "43", "qty": 1 }'
curl -i -X DELETE http://localhost:1080/orders/8
curl -i http://localhost:1080/orders/8
```

A record that does not exist answers `404` with a short JSON body, `{"error":"not found"}`.

## Filter, sort and page the list

The list takes query parameters, so the code under test can ask for one customer's orders, the newest first, a page at
a time. With any of them the answer carries the count before paging in `X-Total-Count`, the page in `X-Page` and,
when one was asked, the page size in `X-Page-Size`:

```bash
curl -i "http://localhost:1080/orders?filterField=item&filterValue=42&sortBy=qty&sortOrder=desc&size=10"
```

| Parameter | What it does |
| --- | --- |
| `filterField`, `filterValue` | keep the records whose field equals the value, ignoring case; given together or not at all. A dotted name (`customer.country`) reaches into a nested object |
| `sortBy` | sort by this field, compared as text ignoring case (so `10` sorts before `9`); records without it come last |
| `sortOrder` | `asc` (the default) or `desc`, also `ascending` and `descending`; needs `sortBy` |
| `size` | records per page; none, or `0`, returns all |
| `page` | the page to return, from `0` |

A parameter the server cannot read (a `page` that is no integer, a `sortOrder` without `sortBy`) answers `400` with
the reason as `{"error": …}`.

## How it works

- **Ahead of expectations.** A request is first offered to the registered resources; only when none takes it does
  expectation matching start. The resource takes `GET` and `POST` on the base path and `GET`, `PUT`, `PATCH` and
  `DELETE` on the base path plus one segment. Every other request, `DELETE /orders` or `GET /orders/8/lines` for
  example, goes on to the expectations, so expectations can add what the resource does not answer.
- **Recorded like any request.** The requests a resource answers are recorded with the responses it gave, so a
  [verification](verification.md) counts them and [retrieving](verification.md) shows them.
- **Ids.** `AUTO_INCREMENT` gives the highest numeric id seen so far plus one, starting from `1` in an empty store;
  initial records with numeric ids move that counter forward. `UUID` gives a random UUID as a string. An initial
  record without the id field is left out of the store.
- **Several resources** live side by side, each at its own base path. Registering a base path again replaces the
  resource there, records and all.
- **A [reset](clearing-and-resetting.md) removes every resource**, not only its records: register again after it.
  Clearing expectations leaves the resources alone.
- **Limits.** A store holds at most 10,000 records; a `POST` beyond that answers `507 Insufficient Storage`.

## Reference

### Registering: `PUT /mockserver/crud`

| Field | Default | Meaning |
| --- | --- | --- |
| `basePath` | required | the resource's path, such as `/orders`; it must start with `/`, must not be `/` itself, contain `..`, or lie under `/mockserver`. A trailing `/` is ignored |
| `idField` | `id` | the field of each record that holds its id |
| `idStrategy` | `AUTO_INCREMENT` | how `POST` makes an id: `AUTO_INCREMENT` or `UUID`; any other value reads as the default |
| `initialData` | none | the records the store starts with, an array of JSON objects |

The answer is `201` with the registered definition and `itemCount`, the number of records the store starts with. A
definition the server refuses answers `400` with the reason as text, such as `basePath is required` or
`failed to register CRUD resource: basePath must not overlap with the /mockserver control plane`.

### The requests a resource answers

| Request | Answer |
| --- | --- |
| `GET <basePath>` | `200`, the records as a JSON array, filtered, sorted and paged as above |
| `POST <basePath>` | `201`, the new record with the id the server gave it; `507` when the store is full |
| `GET <basePath>/<id>` | `200`, the record |
| `PUT <basePath>/<id>` | `200`, the body stored as the record, with the id from the path |
| `PATCH <basePath>/<id>` | `200`, the record with the body's top-level fields replaced or added; the id field is not changed |
| `DELETE <basePath>/<id>` | `204`, no body |

An unknown id answers `404`; a body that is missing or not a JSON object answers `400`. Every answer with a body is
`application/json`.

## Where to go next

- Records that need more than a store, such as an order whose status moves on with each request:
  [Stateful scenarios](stateful-scenarios.md).
- Fixture files the test uploads to the server: [File storage](file-storage.md).
