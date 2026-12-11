# Initializing expectations

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/initializing-expectations.md) · [中文](../i18n/zh/guide/initializing-expectations.md) · [Español](../i18n/es/guide/initializing-expectations.md)
<!-- languages:end -->

Instead of sending expectations once the server is up, you can give it files to load as it starts: JSON files of
expectations, OpenAPI specifications, or both. The server is then ready to answer from its first request, which suits
a server started by Docker Compose or Kubernetes for a whole test suite, and a mock environment kept for manual
testing. With the file watcher on, editing a file changes the expectations while the server runs.

```mermaid
flowchart TD
    accTitle: What mock-server loads at start-up
    S[The server starts] --> J[Load each file initializationJsonPath matches]
    J --> O[Load each specification initializationOpenAPIPath matches]
    O --> R[GET /mockserver/ready answers 200]
    R --> W{watchInitializationJson?}
    W -->|true| P[Poll the files, apply each change]
```

## Load expectations from a JSON file

Write the expectations in a JSON array, exactly as you would send them to `PUT /mockserver/expectation`. This file,
`expectations/inventory.json`, mocks the inventory service of [Getting started](getting-started.md):

```json
[
  {
    "id": "inventory-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"] },
      "body": "{\"sku\": \"42\", \"inStock\": 3}"
    }
  },
  {
    "id": "inventory-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"7\", \"inStock\": 0}" }
  }
]
```

Name it in `initializationJsonPath` when the server starts. With the image, mount the directory and set the
environment variable:

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
  quay.io/oxidestack/mock-server:9.2.1
```

With the binary, pass it as a property:

```sh
mock-server run -p 1080 -Dmockserver.initializationJsonPath=expectations/inventory.json
```

The first request is answered from the file (the page's example check cannot run this: it needs the server started
with the file):

```sh nocheck
curl -s http://localhost:1080/inventory/42
```

A path is absolute, or relative to the directory the server runs in; the server also looks for it on its class path
roots ([Configuration](configuration.md)). A file holds what `PUT /mockserver/expectation` accepts: every action,
before and after actions, steps, scenarios, templates. Object callbacks (`httpResponseObjectCallback`,
`httpForwardObjectCallback`) load, but do nothing without a client connected to receive them.

### Load many files

`initializationJsonPath` is a glob, so one setting loads a directory tree. `expectations/**/*.json` loads
`expectations/inventory.json` and `expectations/orders/payments.json` alike:

| Pattern | Matches |
| --- | --- |
| `*` | any characters within one directory name |
| `**` | any characters across directories, including none |
| `?` | exactly one character |
| `[abc]`, `[a-z]`, `[!a-c]` | one character of a set, of a range, or not in it; `*`, `?` and `\` are themselves inside brackets, and `-` is itself first in the brackets |
| `{json,yaml}` | any of the comma-separated patterns; groups do not nest |
| `\*` | a special character as itself; `\\` is a backslash |

### Get help from your editor

JSON Schema Store maps the file names `mockserverInitialization.json`, `*mockserver*Initialization.json` and
`mockserver*.json` to a schema of the expectation format, so VS Code, IntelliJ and other editors that use it complete
fields and flag mistakes in such files as you type. The schemas the server itself validates against are in this
repository, under `spec/mockserver/schema/` (`expectations.json` for a file).

### What happens to a bad expectation

The server loads what it can, and tells you about the rest in its log:

- An expectation that fails validation, such as a `statusCode` of `2000`, is skipped with a `WARN` naming its
  position and path; the rest of the file loads.
- A file that does not exist, or is not JSON, is skipped with a `WARN`.
- Each file that loads is [linted](troubleshooting-matching.md#linting-expectations): one `WARN` lists the
  expectations that can never match, such as a path without its leading `/` or one shadowed by an earlier
  expectation. They are loaded unchanged.
- Two expectations with the same `id`, in one file or in several, leave the last, in the place of the first, as
  `PUT /mockserver/expectation` does. The log and `mockserver lint` report it as `DUPLICATE_ID`.

When a half-loaded server is worse than none, as in CI, set `failOnInitializationError=true`: any skipped expectation
or file stops the server, which exits with status `1`.

`GET /mockserver/ready` answers `503` until the files are loaded and `200` after, so a readiness probe or a test's
wait does not start too early.

## Load expectations from an OpenAPI specification

`initializationOpenAPIPath` names OpenAPI v3 specifications, in YAML or JSON, also as a glob. The server creates one
expectation per operation, answering with the operation's example, or with one generated from its schema. With a
specification of the order service, `specs/orders.yaml`, that defines `GET /orders/{orderId}` with an example
(a second server, which the example check does not start):

```sh nocheck
mock-server run -p 1080 -Dmockserver.initializationOpenAPIPath=specs/orders.yaml
curl -s http://localhost:1080/orders/1001
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

Both settings can be used together: the JSON files load first, then the specifications. [OpenAPI](openapi.md) says
how operations become expectations, and how to choose the response.

## Reload the files when they change

With `watchInitializationJson=true`, the server polls the files every `watchInitializationJsonPollPeriodMillis`
(default `5000`) and applies what changed:

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH='/config/**/*.json' \
  -e MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- An expectation still in the file, matched by its `id`, is updated in place.
- One that left the file is removed; one new to the file is added.
- Expectations created through the API are left alone.
- A new expectation takes its place in the order of the file. Reordering existing ones does not change the order in
  which they match: give them a `priority` for that.

Give each expectation in a watched file an `id`, so that an edit updates it rather than replacing it. Specifications
named by `initializationOpenAPIPath` are watched too.

## Initialize from code

`initializationClass` names an initializer to call at start-up: it returns the expectations to load. The server
loads no Java classes, so the name must be one a [callback plugin](../callback-plugins.md) exports with
`CallbackClass::new().with_initializer(...)`; for any other name, the server logs a `WARN` and starts without it.

```rust
use mock_server_callback_sdk::{CallbackClass, CallbackError, ExpectationInitializer, Value, json};

struct Inventory;

impl ExpectationInitializer for Inventory {
    fn initialize_expectations(&self) -> Result<Value, CallbackError> {
        Ok(json!([
            {"httpRequest": {"path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}
        ]))
    }
}

fn classes() -> Vec<(String, CallbackClass)> {
    vec![("com.example.InventoryInitializer".into(), CallbackClass::new().with_initializer(Inventory))]
}

mock_server_callback_sdk::export_callback_classes!(classes());
```

There is no Maven plugin to start this server, and so no Maven initializer class: start the image or the binary
before the tests ([Running the server](running.md)), with a JSON initializer, or send the expectations from the tests.

## Keep expectations across restarts

Loading is half of a round trip: with `persistExpectations=true`, the server writes its expectations to
`persistedExpectationsPath` whenever they change. Point both settings at the same file, and expectations created
through the API survive a restart ([Persisting expectations](persisting-expectations.md)).

When that file is also the one loaded at start-up, an expectation in it that could not be loaded would be lost at the
first save. So before that save the server copies the file, once, to `<file>.invalid-entries-<timestamp>.bak` beside
it, and logs a `WARN` naming the copy. If the copy cannot be written, the server does not save over the file.

Recorded traffic can be kept the same way: `persistRecordedExpectations` writes the expectations recorded while
proxying to `persistedRecordedExpectationsPath`, a file you can load later with `initializationJsonPath`, and
`persistRecordedRequestsToDisk` appends every exchange to `persistedRecordedRequestsPath` as NDJSON.

## Share expectations between servers

Several servers can share one set of expectations:

- **A cluster.** With `stateBackend=infinispan` and `clusterEnabled=true`, the nodes of one `clusterName` replicate
  expectations, scenario states and match counts as they change; each node keeps its own recorded requests unless
  `clusterVerifyFanIn` is on. Clustering is built into the binary and every image.
- **A shared file.** Nodes that watch and persist the same file on a shared volume (NFS, EFS, Azure Files) pick up
  each other's changes at the next poll:

```sh
MOCKSERVER_INITIALIZATION_JSON_PATH=/shared/expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/shared/expectations.json \
mock-server run -p 1080
```

[Centralised deployment](centralised-deployment.md) covers both, with Compose and Helm examples.

## Reference

| Property | Default | Meaning |
| --- | --- | --- |
| `initializationJsonPath` | none | JSON files of expectations to load at start-up, a glob |
| `initializationOpenAPIPath` | none | OpenAPI specifications to load at start-up, a glob |
| `initializationClass` | none | an initializer a callback plugin exports |
| `watchInitializationJson` | `false` | reload the JSON and OpenAPI files when they change |
| `watchInitializationJsonPollPeriodMillis` | `5000` | how often watched files are read; below `1` counts as `1` |
| `failOnInitializationError` | `false` | stop the server when a file or expectation cannot be loaded |
| `persistExpectations` | `false` | write the expectations to a file on every change |
| `persistedExpectationsPath` | `persistedExpectations.json` | where |
| `persistRecordedExpectations` | `false` | write the expectations recorded while proxying |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | where |
| `persistRecordedRequestsToDisk` | `false` | append every recorded exchange as NDJSON |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | where |

Each is set as a system property (`-Dmockserver.initializationJsonPath=...`), an environment variable
(`MOCKSERVER_INITIALIZATION_JSON_PATH`) or in a properties file ([Configuration](configuration.md)). The persisted
paths are read at start-up only: `PUT /mockserver/configuration` cannot change where the server writes.

## Where to go next

| To | Read |
| --- | --- |
| write the expectations in the files | [Creating expectations](creating-expectations.md) |
| create expectations from HAR, Postman, Pact or WireMock files | [Importing expectations](importing-expectations.md) |
| keep expectations made through the API | [Persisting expectations](persisting-expectations.md) |
| find out why a loaded expectation does not match | [Troubleshooting matching](troubleshooting-matching.md) |
