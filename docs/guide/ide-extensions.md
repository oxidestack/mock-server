# IDE extensions

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ide-extensions.md) · [中文](../i18n/zh/guide/ide-extensions.md) · [Español](../i18n/es/guide/ide-extensions.md)
<!-- languages:end -->

Two editor extensions let you work with a running server without leaving the IDE: one for VS Code and the editors
built on it, one for IntelliJ IDEA and the other JetBrains IDEs. They check expectation files as you type, send them
to the server, show the dashboard in a panel, and turn recorded traffic into expectation files. They talk to the
server over its REST API, so they work with this server once they are pointed at it.

| IDE | Extension | Where to get it |
| --- | --- | --- |
| VS Code 1.80 or later, and Cursor, Theia, Gitpod and other Open VSX editors | `mockserver.mockserver` | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mockserver.mockserver), [Open VSX](https://open-vsx.org/extension/mockserver/mockserver) |
| IntelliJ IDEA and other JetBrains IDEs on IntelliJ Platform 2024.3 (build 243) or later | `com.mock-server.mockserver` | JetBrains Marketplace, in the IDE: **Settings > Plugins > Marketplace** |

```mermaid
flowchart LR
    accTitle: The IDE extensions drive a running mock-server over its REST API
    F["inventory.mockserver.json in the editor"] -->|load| E[IDE extension]
    E -->|PUT /mockserver/expectation| M[mock-server on port 1080]
    M -->|recorded expectations| E
    E -->|save| R["recorded.mockserver.json"]
    M -->|/mockserver/dashboard| P[Dashboard panel in the IDE]
```

## Point the extension at this server

Both extensions can start a server for you, and by default start one that is not this server: their Docker command
runs another image, and their no-Docker command downloads a Java bundle. Choose one of two ways instead:

- **Let the extension run this image.** Set its **Docker image** setting to `quay.io/oxidestack/mock-server:9.2.1`
  and use its *Start (Docker)* command. Docker must be installed.
- **Start the server yourself** ([Running the server](running.md)), with the image or the binary, and set the
  extension's **Port** to the port it listens on, `1080` by default. The extension's other commands then act on it.

The *Start (binary, no Docker)* command of either extension has no use here: no bundle of this server exists for it
to download, and it cannot start a binary you built or downloaded.

The dashboard panel needs a server with the dashboard built in: the image and the released binaries have it; a
binary built from source without `make dashboard` answers `404` on `/mockserver/dashboard`
([Dashboard](dashboard.md)).

## Write expectations with completion and checks

Name an expectation file `*.mockserver.json` or `*.mockserver.jsonc`, for example `inventory.mockserver.json`. Both
extensions validate such files against the expectation schema they carry: fields complete as you type, a field the
schema does not allow is underlined with the reason, and hovering a field shows what it does. The schema describes
the same expectation JSON this server reads ([API reference](api.md)).

In VS Code, three snippets expand in any `.json` or `.jsonc` file: type the prefix and press `Tab`.

| Prefix | Inserts |
| --- | --- |
| `mockserver-expectation` | an expectation that answers with a response |
| `mockserver-forward` | an expectation that forwards the request |
| `mockserver-verify` | a verification |

A file for the inventory service, ready to load:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

*Load Expectations Into Running Server* (also a CodeLens button above the file in VS Code) sends it to the server, as
`PUT /mockserver/expectation` would. *Verify Declared Requests Were Received* checks the server received the requests
the file's expectations match, and *Delete Expectations From Running Server* removes them again.

## Turn recorded traffic into expectations

With the server proxying to a real service ([Record and replay](record-and-replay.md)), *Save Recorded Expectations*
fetches what it recorded and saves it as a `*.mockserver.json` file, or as Java code to paste into a test. These are
the requests it sends:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=json"
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

*Generate Expectations From OpenAPI Spec* creates expectations from a specification file and loads them in one step
([OpenAPI and WSDL](openapi.md)).

## Reset the server between runs

*Reset* (in VS Code, *Reset (Clear Expectations & Logs)*) clears every expectation and every recorded request, the
same request as:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

## VS Code

Install the extension from the Extensions view (search for its name, `mockserver.mockserver`), or from a terminal:

```sh
code --install-extension mockserver.mockserver
```

Its side panel in the Activity Bar groups every command; a status-bar item shows whether the server answers and opens
a menu of the common commands. Every command is also in the Command Palette, under the extension's name:

| Command | What it does |
| --- | --- |
| *Start (Docker)*, *Stop* | runs and stops the configured image on the configured port |
| *Start (binary, no Docker)*, *Stop (binary)* | start and stop a downloaded Java bundle, not this server |
| *Open Dashboard*, *Open Dashboard in Browser* | the [dashboard](dashboard.md), docked in the bottom panel or in your browser |
| *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server* | act on the expectations of the open `*.mockserver.json` file |
| *Diff Expectations Against Live Server* | compares the open file with the expectations the server holds |
| *Save Recorded Expectations (JSON or Java)* | saves what the server recorded while proxying |
| *Generate Expectations From OpenAPI Spec* | creates and loads expectations from a specification |
| *Send Test Request* | sends the request described in the open `*.mockserver-request.json` file and shows the response |
| *View Request Log* | shows the server's log in an output panel |
| *Show Drift Report*, *Show Drift as Diagnostics* | the [drift](drift-detection.md) between the expectations and the real service, as a report or as marks on the file |
| *Find Requests by Trace*, *View Trace in Backend (Jaeger/Tempo)* | the requests that carry a trace ID, and that trace in your tracing backend |
| *Reset (Clear Expectations & Logs)* | `PUT /mockserver/reset` |
| *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* | [WASM rules](wasm-rules.md) on the server |
| *Open Debugger (Breakpoints)*, *Add Breakpoint Matcher*, *Clear All Breakpoints* | [interactive breakpoints](interactive-breakpoints.md) |
| *Show Chaos Experiment Status*, *Stop Chaos Experiment* | a running [chaos experiment](chaos-testing.md) |
| *Run OpenAPI Contract Test* | a [contract test](contract-testing.md) against a specification |
| *Show Agent-Run Call Graph* | the calls an AI agent made through the server ([AI traffic inspection](ai-traffic-inspection.md)) |

Settings, under **Settings > Extensions**:

| Setting | Default | What it does |
| --- | --- | --- |
| `mockserver.dockerImage` | empty: the extension's own default image | the image *Start (Docker)* runs; set it to `quay.io/oxidestack/mock-server:9.2.1` |
| `mockserver.containerName` | `mockserver-vscode` | the name of the container it starts |
| `mockserver.port` | `1080` | the host port of the server: the one it starts, or the one you started |
| `mockserver.traceUrlTemplate` | empty | a trace backend's URL with `{traceId}`, such as `http://localhost:16686/trace/{traceId}` |
| `mockserver.binaryPath`, `mockserver.binaryVersion` | empty | the Java bundle of *Start (binary, no Docker)*; not used with this server |

## JetBrains IDEs

Install the plugin from **Settings > Plugins > Marketplace** and restart the IDE. Its tool window in the bottom panel
shows whether the server answers, holds a **Port** field, and has a button for each action; the same actions are under
**Tools** in the menu bar.

| Group | Actions |
| --- | --- |
| Server | *Start (Docker)*; *Start (binary, no Docker)* and *Stop (binary)*, which start a Java bundle, not this server; *Reset* |
| Dashboard | *Open Dashboard* in the browser, or *in IDE* as a tool window |
| Editor actions | *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server*, *Save Recorded Expectations* (JSON or Java), *Generate Expectations From OpenAPI Spec*, *Send Test Request*, *Show Drift Report*, *Find Requests by Trace*, *View Trace in Backend* |
| WASM | *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* |
| Advanced | *Run Contract Test*, *Chaos Experiment* |

Settings, under **Settings > Tools**: **Docker image** (set it to `quay.io/oxidestack/mock-server:9.2.1`),
**Container name**, **Port** (`1080`, also editable in the tool window) and the **Binary bundle path** of the Java
bundle, which this server does not use.
