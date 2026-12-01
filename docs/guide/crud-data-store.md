# CRUD data store

The CRUD data store lets you stand up a complete REST API for a JSON resource with a single control-plane request.
mock-server registers list, get, create, update, and delete endpoints automatically, backed by an in-memory store. No
expectations need to be written by hand.

This is useful for tests that need a stateful resource API — for example, a `/users` service where test cases create,
update, and delete records independently.

## Registering a CRUD resource

Send a `PUT` request to `/mockserver/crud` with a JSON body describing the resource. mock-server registers the endpoints
immediately and returns a confirmation.

### Request fields

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `basePath` | string | yes |  | Root path for the resource (e.g. `/users`). Must start with `/`, must not be `/`, must not contain `..` (path-traversal sequences are rejected), and must not overlap `/mockserver`. |
| `idField` | string | no | `id` | Name of the JSON field used as the unique identifier in each item. |
| `idStrategy` | string enum | no | `AUTO_INCREMENT` | `AUTO_INCREMENT` — assigns sequential numeric ids starting at 1. `UUID` — assigns a random UUID string. |
| `initialData` | array of objects | no | `null` | Optional seed records to pre-populate the store. Each object must contain the id field; existing id values are preserved and the auto-increment counter is advanced past the highest numeric id found. |

### Example request

```http
PUT /mockserver/crud HTTP/1.1
Content-Type: application/json

{
  "basePath": "/users",
  "idField": "id",
  "idStrategy": "AUTO_INCREMENT",
  "initialData": [
    {"id": 1, "name": "Alice", "email": "alice@example.com"},
    {"id": 2, "name": "Bob",   "email": "bob@example.com"}
  ]
}
```

### Response (201 created)

```json
{
  "basePath" : "/users",
  "idField" : "id",
  "idStrategy" : "AUTO_INCREMENT",
  "itemCount" : 2
}
```

## Generated endpoints

After registration mock-server handles the following standard REST operations on the `basePath`. These are served by
mock-server's own dispatcher before expectation matching, so they do not consume expectation slots.

| Method | Path | Description | Success status |
| --- | --- | --- | --- |
| `GET` | `{basePath}` | Return all items as a JSON array, in insertion order. | 200 |
| `POST` | `{basePath}` | Create a new item. mock-server assigns the id automatically (AUTO_INCREMENT or UUID) and returns the stored item. | 201 |
| `GET` | `{basePath}/{id}` | Return a single item by id. Returns 404 if not found. | 200 |
| `PUT` | `{basePath}/{id}` | Replace an item by id. The id field in the stored item is always set to the path id. Returns 404 if not found. | 200 |
| `PATCH` | `{basePath}/{id}` | Partially update an item by id. Only the fields present in the request body are merged into the existing item (shallow merge). The id field cannot be changed via PATCH. Returns 404 if not found. | 200 |
| `DELETE` | `{basePath}/{id}` | Delete an item by id. Returns 404 if not found. | 204 |

## Limits and lifecycle

- Each store holds up to **10,000 items** by default. A `POST` that would exceed this limit returns `507 Insufficient
  Storage`.
- The in-memory store is **cleared when mock-server is reset** (`PUT /mockserver/reset`). Re-register the CRUD resource
  after a reset if needed.
- Multiple CRUD resources can be registered at different base paths simultaneously.
- Registering the same `basePath` a second time replaces the existing handler and resets its store.

## Example usage

```bash
# Register the resource
curl -s -X PUT http://localhost:1080/mockserver/crud \
  -H 'Content-Type: application/json' \
  -d '{"basePath":"/users","idStrategy":"AUTO_INCREMENT"}'

# Create a record
curl -s -X POST http://localhost:1080/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"Alice","email":"alice@example.com"}'
# -> {"name":"Alice","email":"alice@example.com","id":1}

# List all records
curl -s http://localhost:1080/users
# -> [{"name":"Alice","email":"alice@example.com","id":1}]

# Get by id
curl -s http://localhost:1080/users/1
# -> {"name":"Alice","email":"alice@example.com","id":1}

# Update (full replace)
curl -s -X PUT http://localhost:1080/users/1 \
  -H 'Content-Type: application/json' \
  -d '{"name":"Alice Smith","email":"alice@example.com"}'

# Partial update (PATCH - only change the email, keep the name)
curl -s -X PATCH http://localhost:1080/users/1 \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice.smith@example.com"}'
# -> {"name":"Alice Smith","email":"alice.smith@example.com","id":1}

# Delete
curl -s -X DELETE http://localhost:1080/users/1
```

## Related pages

- [File storage](file-storage.md) — store and serve static files alongside the stateful data managed here
- [Creating expectations](creating-expectations.md) — combine the data store with request matchers and response,
  forward, callback, and error actions

---

*Derived from MockServer's documentation, [CRUD Data Store](https://www.mock-server.com/mock_server/crud_data_store.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
