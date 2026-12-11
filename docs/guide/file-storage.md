# File storage

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/file-storage.md) · [中文](../i18n/zh/guide/file-storage.md) · [Español](../i18n/es/guide/file-storage.md)
<!-- languages:end -->

The server keeps a small store of named files in memory. A test uploads a file once, by name, and any test, process
or tool that can reach the control plane reads it back later: a fixture that several test classes share, a
certificate one step of a pipeline produces and another needs, a large sample document you would rather not paste
into every test.

The store lives on the control plane only. The code under test never sees it, and an expectation cannot name a
stored file. To answer requests with a file's content, give the response a body read from a file on disk
([Responses](response-actions.md#serve-a-file)), or let the server serve a whole directory to requests no
expectation matches (`staticFilesDirectory`, [Configuration](configuration.md)).

The examples on this page keep the fixtures of a product catalogue's tests: the label text of item 42 and its
thumbnail picture.

## Store a file

A file has a name and content. Text goes in as it is:

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.storeFile("label-42.txt", "SKU 42 - blue mug");
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.storeFile('label-42.txt', 'SKU 42 - blue mug');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.store_file("label-42.txt", "SKU 42 - blue mug")
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/files/store -d '{
  "name": "label-42.txt",
  "content": "SKU 42 - blue mug"
}'
```

<!-- /tabs -->

The server answers `201 Created` with the name and the size in bytes:

```text
{"name":"label-42.txt","size":17}
```

Binary content travels as Base64, with `"base64": true`; the server decodes it and stores the bytes. The clients do
the encoding for you when you hand them bytes: `storeFile(name, byte[])` in Java, `storeBinaryFile(name, buffer)` in
JavaScript, `store_file(name, b"...")` in Python. Here is the thumbnail, a PNG of one pixel:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/files/store -d '{
  "name": "thumb-42.png",
  "content": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64": true
}'
```

Storing a name again replaces the file.

## Read it back

Retrieving a file answers with its bytes exactly as stored, with no JSON around them:

<!-- tabs -->

**Java**

```java
byte[] label = mockServer.retrieveFile("label-42.txt");
```

**JavaScript**

```javascript
const label = await mockServer.retrieveFile('label-42.txt');
```

**Python**

```python
label = mock_server.retrieve_file("label-42.txt")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve -d '{ "name": "label-42.txt" }'
```

<!-- /tabs -->

```text
SKU 42 - blue mug
```

A binary file comes back as the bytes it was decoded to, all 70 of the thumbnail (`curl -o thumb-42.png` writes the
picture to disk):

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve -d '{ "name": "thumb-42.png" }' | wc -c
```

A name the store does not hold answers `404` with `file not found: <name>`; the Java client throws a
`ClientException`, the Node client
rejects and the Python client raises `MockServerError` with that message.

## List and delete files

The list is a JSON array of the names, in no particular order; sort it if your test compares it:

<!-- tabs -->

**Java**

```java
import java.util.Set;

Set<String> names = mockServer.listFiles();
mockServer.deleteFile("thumb-42.png");
```

**JavaScript**

```javascript
const names = await mockServer.listFiles();
await mockServer.deleteFile('thumb-42.png');
```

**Python**

```python
names = mock_server.list_files()
mock_server.delete_file("thumb-42.png")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/list
curl -i -X PUT http://localhost:1080/mockserver/files/delete -d '{ "name": "thumb-42.png" }'
```

<!-- /tabs -->

```text
[ "label-42.txt", "thumb-42.png" ]
```

Deleting answers `200` with no body, or `404` when the name is unknown.

## How long files stay

Files are held in memory only and never written to disk, so they last until the server stops or is
[reset](clearing-and-resetting.md): a reset empties the store. Clearing expectations or recorded requests leaves it
alone. There is no limit on a file's size beyond the server's memory, so keep large files out of a server that runs
for a long time.

## Reference

Every call is a `PUT` with a JSON body, under `/mockserver/files/`, and needs the same
[control-plane credentials](control-plane-auth.md) as the rest of the control plane when they are switched on.

| Call | Body | Answer |
| --- | --- | --- |
| `files/store` | `name`, `content`, and `base64` (`false` by default) | `201`, `{"name": …, "size": <bytes>}` |
| `files/retrieve` | `name` | `200`, the file's bytes; `404` when unknown |
| `files/list` | none | `200`, a JSON array of names |
| `files/delete` | `name` | `200`, no body; `404` when unknown |

A body without the fields a call needs answers `400`, with `request body must contain 'name' and 'content' fields`
(or `'name' field`); content marked `base64` that is not valid Base64 answers `400` with
`failed to store file: Illegal base64 character …`.
