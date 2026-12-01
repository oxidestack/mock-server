# File storage

mock-server provides an in-memory file store accessible through four control-plane endpoints. You can upload any named
file — text, JSON, binary, certificates — and then reference it by name in response templates or retrieve it directly.
All stored files are cleared when mock-server is reset.

Typical use cases include uploading binary fixtures too large to embed in expectations, providing certificate files to
response templates, and sharing test assets across multiple test classes without touching the filesystem.

**Using a stored file as a response body:** the in-memory file store is a standalone control-plane store — it is read
back through `PUT /mockserver/files/retrieve`, not referenced directly from an expectation. The highest-value pattern is
to retrieve the stored content and use it as a response body. A static response can serve its body from a file on disk
(a `FILE` body), optionally rendered as a template — see
Response templates → Templating a response body file ([Response templates](response-templates.md)) for the
body-file example, and [Creating expectations](creating-expectations.md#response-with-body-loaded-from-file) for the
`FILE` body type.

## Store a file

Send a `PUT` request to `/mockserver/files/store`. The request body must contain `name` and `content` fields. Set
`base64` to `true` when uploading binary content.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | yes | Unique name for the file. Storing a file with an existing name overwrites it. |
| `content` | string | yes | File content as a UTF-8 string, or as a Base64-encoded string when `base64` is `true`. |
| `base64` | boolean | no | When `true`, the `content` value is decoded from Base64 before storage. Defaults to `false`. |

### Store a text file

```http
PUT /mockserver/files/store HTTP/1.1
Content-Type: application/json

{
  "name": "response-body.json",
  "content": "{\"status\":\"ok\"}"
}
```

Response (201 Created):

```json
{"name":"response-body.json","size":15}
```

### Store a binary file

```http
PUT /mockserver/files/store HTTP/1.1
Content-Type: application/json

{
  "name": "logo.png",
  "content": "iVBORw0KGgo...",
  "base64": true
}
```

## Retrieve a file

Send a `PUT` request to `/mockserver/files/retrieve` with the file name. The response body is the raw file content
(bytes), not a JSON wrapper.

```http
PUT /mockserver/files/retrieve HTTP/1.1
Content-Type: application/json

{"name": "response-body.json"}
```

Response (200 OK) — raw file bytes:

```json
{"status":"ok"}
```

Returns `404 Not Found` if no file with that name exists.

## List stored files

Send a `PUT` request to `/mockserver/files/list` with an empty body. The response is a JSON array of file names.

```http
PUT /mockserver/files/list HTTP/1.1
```

Response (200 OK):

```json
[
  "response-body.json",
  "logo.png"
]
```

The response body is pretty-printed JSON (one file name per line). The order of file names is **not guaranteed** — it
does not necessarily reflect the order in which files were stored. If you need a stable order, sort the returned array
client-side.

## Delete a file

Send a `PUT` request to `/mockserver/files/delete` with the file name. Returns `200 OK` on success or `404 Not Found` if
the file does not exist.

```http
PUT /mockserver/files/delete HTTP/1.1
Content-Type: application/json

{"name": "response-body.json"}
```

## Lifecycle

- All stored files are held **in-memory only** — they are not written to disk.
- Files are **cleared when mock-server is reset** (`PUT /mockserver/reset`). Re-upload files after a reset if needed.
- Storing a file with a name that already exists **overwrites** the previous content.
- There is no size limit enforced per file; total storage is bounded by the server's memory.

## Example usage

```bash
# Store a JSON fixture
curl -s -X PUT http://localhost:1080/mockserver/files/store \
  -H 'Content-Type: application/json' \
  -d '{"name":"user.json","content":"{\"id\":1,\"name\":\"Alice\"}"}'

# List stored files
curl -s -X PUT http://localhost:1080/mockserver/files/list

# Retrieve the file
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve \
  -H 'Content-Type: application/json' \
  -d '{"name":"user.json"}'

# Delete the file
curl -s -X PUT http://localhost:1080/mockserver/files/delete \
  -H 'Content-Type: application/json' \
  -d '{"name":"user.json"}'
```

## Related pages

- [CRUD data store](crud-data-store.md) — a stateful keyed data store for mocking create, read, update, and delete APIs
- [Persisting expectations](persisting-expectations.md) — save and reload expectations using the files managed here

---

*Derived from MockServer's documentation, [File Storage](https://www.mock-server.com/mock_server/file_storage.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
