# IDE extensions

MockServer publishes IDE extensions to manage a server, author expectations with schema validation and view the live
dashboard without leaving the editor. They are MockServer's, used unchanged: they talk to a server over its REST API on
the configured port, so pointed at this server they manage this server. Two extensions are available:

| IDE | Extension | Registry |
| --- | --- | --- |
| VS Code (and Theia / Gitpod / Cursor) | `mockserver.mockserver` | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mockserver.mockserver) & [Open VSX](https://open-vsx.org/extension/mockserver/mockserver) |
| IntelliJ IDEA (and all JetBrains IDEs) | `com.mock-server.mockserver` | [JetBrains Marketplace](https://plugins.jetbrains.com/search?search=MockServer) |

> [!WARNING]
> **Differs from MockServer.** Both extensions start **Java MockServer** by default: their *Start (Docker)* runs
> `mockserver/mockserver:9.2.0`, and their *Start (binary, no Docker)* downloads MockServer's bundle (a Java runtime
> and its jar). To run this server instead, set the extension's **Docker image** to
> `quay.io/oxidestack/mock-server:9.2.0-rc.1`, or start the server yourself ([Installation](installation.md)) and point
> the extension's **Port** at it. There is no bundle of this server for *Start (binary)* to download; a locally built
> binary is not a bundle the extensions can start.

## VS Code extension

The MockServer extension for Visual Studio Code provides a **MockServer side panel** in the Activity Bar with grouped
one-click actions, inline JSON Schema validation and completion for expectation files, a status-bar item showing
connection state, the dashboard docked in the bottom panel, and tools for authoring, recording and debugging
expectations without leaving the editor.

![MockServer side panel in the VS Code Activity Bar with grouped actions](../../site/src/assets/upstream/vscode_action_panel.png)

The status-bar item opens a quick menu of the most common actions:

![MockServer status-bar quick menu in VS Code](../../site/src/assets/upstream/vscode_status_menu.png)

### Installation

Install it from within VS Code:

1. Open the Extensions view (`Cmd+Shift+X` / `Ctrl+Shift+X`).
2. Search for **MockServer**.
3. Click **Install**.

Or from the command line:

```bash nocheck
code --install-extension mockserver.mockserver
```

(The example check does not run VS Code.) For Eclipse Theia, Gitpod, Cursor and other Open VSX compatible editors,
install it from [open-vsx.org](https://open-vsx.org/extension/mockserver/mockserver).

### Prerequisites

- VS Code 1.80+
- Docker — required only for the **Start (Docker)** command. Without Docker, start the server yourself (the binary,
  [Installation](installation.md#build-the-binary)) and point the extension at it.

### Commands

Open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and type **MockServer**:

| Command | What it does |
| --- | --- |
| **MockServer: Start (Docker)** | Pulls and starts the configured image on the configured port (default 1080). Requires Docker. The default image is MockServer's, `mockserver/mockserver:9.2.0`; set the **Docker image** setting to `quay.io/oxidestack/mock-server:9.2.0-rc.1` for this server. |
| **MockServer: Start (binary, no Docker)** | Starts Java MockServer from its self-contained bundle (a bundled Java runtime and jar), at `mockserver.binaryPath` or downloaded and cached after confirmation. Not this server (above). |
| **MockServer: Stop** | Stops the Docker container the extension started |
| **MockServer: Stop (binary)** | Stops the process started by **Start (binary, no Docker)** |
| **MockServer: Open Dashboard in Browser** | Opens the dashboard at `http://localhost:1080/mockserver/dashboard` in your browser |
| **MockServer: Open Dashboard** | Reveals the live dashboard docked in the bottom panel (its own "MockServer Dashboard" view) — no browser switch, and kept separate from your editor tabs |
| **MockServer: Load Expectations Into Running Server** | Sends the expectations in the active `*.mockserver.json(c)` file to the running server (a CodeLens button also appears inline) |
| **MockServer: Save Recorded Expectations** | Downloads proxied requests from the server and saves them as a `*.mockserver.json` expectation file |
| **MockServer: Generate From OpenAPI Spec** | Generates mock expectations from an OpenAPI specification file and loads them into the server |
| **MockServer: Send Test Request** | Sends the HTTP request defined in the active `*.mockserver-request.json` file and shows the response |
| **MockServer: View Request Log** | Opens the request log of the running server in a VS Code output panel |
| **MockServer: Show Drift Report** | Fetches the drift analysis from `/mockserver/drift` and opens it as a readable text report |
| **MockServer: Show Drift as Diagnostics** | Fetches the same drift analysis and shows it as inline diagnostics on the matching expectations in the open `*.mockserver.json` file |
| **MockServer: Find Requests by Trace** | Looks up all logged requests for a given trace ID and shows them in the editor |
| **MockServer: Upload WASM Module** | Uploads a compiled `.wasm` custom rule module to the running server |
| **MockServer: List WASM Modules** | Lists the WASM rule modules currently loaded on the server |

The server's side of each is this server's: the dashboard ([Dashboard](dashboard.md)), recorded expectations
([Record and replay](record-and-replay.md)), OpenAPI ([OpenAPI and WSDL](openapi.md)), the drift report ([Drift detection](drift-detection.md)) and WASM modules
([WASM rules](wasm-rules.md)).

> [!NOTE]
> The dashboard needs a server built with it. The image always is; a binary built from source without `make
> dashboard` answers `404` on `/mockserver/dashboard` ([Troubleshooting](troubleshooting.md)).

### JSON Schema validation

Files named `*.mockserver.json` or `*.mockserver.jsonc` are validated against the MockServer JSON Schema the extension
bundles. You get:

- **Auto-completion** — suggestions for expectation fields, matcher options and action types as you type
- **Inline validation** — red squiggles on invalid fields with descriptive hover messages, so you catch mistakes before
  sending expectations to the server
- **Hover documentation** — descriptions of every field on hover, from the schema

The schema is MockServer's; this server reads the same expectation JSON, and the [API reference](api.md) lists the
schemas it serves.

### JSON snippets

In any `.json` or `.jsonc` file (unlike schema validation, snippets are not restricted to `*.mockserver.json(c)`), type
one of the following prefixes and press `Tab` to expand a full expectation template:

| Prefix | Inserts |
| --- | --- |
| `mockserver-expectation` | A request matcher with an HTTP response action |
| `mockserver-forward` | A request matcher with a forward proxy action |
| `mockserver-verify` | A request verification template |

### Settings

Configure the extension in **Settings > Extensions > MockServer**:

- **Docker image** — the image **Start (Docker)** runs; defaults to `mockserver/mockserver:9.2.0`. Set it to
  `quay.io/oxidestack/mock-server:9.2.0-rc.1` to run this server.
- **Container name** — the name of the started Docker container
- **Port** — the port the server listens on; defaults to 1080
- **Binary path** (`mockserver.binaryPath`) — the MockServer bundle **Start (binary, no Docker)** runs: either its
  `bin/mockserver` launcher or the unpacked bundle directory. Leave it empty to download and cache the bundle on first
  use. It starts Java MockServer only.
- **Binary version** (`mockserver.binaryVersion`) — the bundle version to download; defaults to the extension's own
  version

### Quick start

1. Set **Docker image** to this server's image and run **MockServer: Start (Docker)** from the Command Palette, or point
   the extension at an already-running server with **Port**.
2. Create a file named `expectations.mockserver.json` — schema validation and auto-completion start at once.
3. Run **MockServer: Load Expectations** (or click the CodeLens button) to send the expectations to the server.
4. Open the **MockServer** side panel (the MockServer icon in the Activity Bar) for one-click access to every action —
   Server, Author, Inspect and WASM — or run **MockServer: Open Dashboard** to inspect recorded requests and active
   expectations in the docked dashboard, without leaving VS Code.
5. Run **MockServer: Show Drift Report** to spot where real upstream responses have drifted from your stubbed
   expectations.

## IntelliJ / JetBrains plugin

The MockServer plugin for IntelliJ IDEA (and all JetBrains IDEs) embeds the live dashboard inside the IDE, adds a
**Tools > MockServer** menu, and provides a tool window in the bottom panel — so you can author expectations, inspect
traffic and manage the server without switching windows.

![MockServer dashboard embedded in IntelliJ IDEA](../../site/src/assets/upstream/intellij_dashboard_in_ide.png)

The embedded dashboard is a JCEF (Java Chromium Embedded Framework) tool window showing the live event log, active
expectations, proxied requests and every other dashboard view — the browser dashboard, docked inside your IDE.

### Installation

1. Open **Settings > Plugins > Marketplace** (`Ctrl+Alt+S`, then *Plugins*).
2. Search for **MockServer**.
3. Click **Install** and restart the IDE.

### Prerequisites

- IntelliJ IDEA 2024.3+ (build 243+) or any JetBrains IDE on IntelliJ Platform 2024.3+
- Docker — required only for the **Start (Docker)** action. Without Docker, start the server yourself and point the
  plugin at it.

### Tool window and Tools menu

The **MockServer** tool window appears in the bottom panel. It holds a status line showing the connection state, an
inline Port field (1080 by default), and grouped icon buttons for every action.

![MockServer tool window in IntelliJ IDEA bottom panel](../../site/src/assets/upstream/intellij_tool_window.png)

Every action is also under **Tools > MockServer**:

![Tools > MockServer menu in IntelliJ IDEA](../../site/src/assets/upstream/intellij_tools_menu.png)

### Actions

| Group | Action | What it does |
| --- | --- | --- |
| **Server** | **Start (Docker)** | Runs `docker run -d --rm -p 1080:1080 mockserver/mockserver:9.2.0`, or the image configured in Settings: set it to `quay.io/oxidestack/mock-server:9.2.0-rc.1` for this server. Requires Docker. |
| **Server** | **Start (binary, no Docker)** | Starts Java MockServer from its self-contained bundle (a bundled Java runtime and jar), at the configured **Binary bundle path** or downloaded and cached after confirmation. Not this server. |
| **Server** | **Stop (binary)** | Stops the process started by **Start (binary, no Docker)** |
| **Server** | **Reset** | Clears all expectations, logs and state on the running server — `PUT /mockserver/reset` |
| **Dashboard** | **Open Dashboard (browser)** | Opens `http://localhost:<port>/mockserver/dashboard` in the system browser |
| **Dashboard** | **Open Dashboard in IDE** | Embeds the live dashboard as a JCEF tool window inside the IDE |
| **Dashboard** | **Show Drift Report** | Fetches the drift analysis from the server and opens a readable drift report in an editor tab, listing the expectations whose stubs differ from the real upstream |
| **Dashboard** | **Find Requests by Trace** | Looks up all logged requests for a given W3C trace ID and displays them in the IDE |
| **Dashboard** | **Send Test Request** | Sends a configurable HTTP request to the server and shows the response inline |
| **Expectations** | **Load Expectations Into Running Server** | Sends the expectations in the active `*.mockserver.json(c)` editor file to the running server |
| **Expectations** | **Save Recorded Expectations (JSON)** | Downloads proxied requests from the server and saves them as a `*.mockserver.json` expectation file |
| **Expectations** | **Save Recorded Expectations (Java DSL)** | Downloads proxied requests and saves them as Java DSL code you can paste into a test class |
| **OpenAPI** | **Generate From OpenAPI Spec** | Generates mock expectations from an OpenAPI specification file and loads them into the server in one step |
| **WASM** | **Upload WASM Module** | Uploads a compiled `.wasm` custom rule module to the running server |
| **WASM** | **List WASM Modules** | Lists the WASM rule modules currently loaded on the server |

**Reset** is the same request as this one:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/reset"
```

and the two **Save Recorded Expectations** actions read the recorded expectations as JSON and as Java:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=json"
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

### Authoring expectations in the IDE

Files named `*.mockserver.json` or `*.mockserver.jsonc` are validated and completed against the MockServer JSON Schema
the plugin bundles. IntelliJ's built-in JSON editor provides auto-completion, inline validation and hover documentation
for every expectation field.

Once an expectation file is ready, the **Load Expectations** action sends it to the running server. **Save Recorded
Expectations** captures real traffic as a replayable expectation file (JSON) or paste-ready test code (Java DSL).

The dashboard's expectation builder shows the current expectation in several languages — choose the code export that
matches your test stack:

![MockServer dashboard expectation code export in IntelliJ IDEA](../../site/src/assets/upstream/intellij_dashboard_code_export.png)

### Settings

Configure the plugin in **Settings > Tools > MockServer**:

- **Docker image** — the image **Start (Docker)** runs; defaults to `mockserver/mockserver:9.2.0`. Set it to
  `quay.io/oxidestack/mock-server:9.2.0-rc.1` to run this server.
- **Container name** — the name of the started Docker container
- **Port** — the port the server listens on; defaults to 1080 (also editable in the tool window)
- **Binary bundle path (no Docker)** — the MockServer bundle **Start (binary, no Docker)** runs: either its
  `bin/mockserver` launcher or the unpacked bundle directory. Leave it empty to download and cache the bundle matching
  the plugin version on first use. It starts Java MockServer only.

### Quick start

1. Install the plugin and restart the IDE.
2. Set **Docker image** to this server's image and click **Start (Docker)** in the MockServer tool window, or set the
   Port field to an already-running server.
3. Click **Open Dashboard in IDE** to open the embedded dashboard — inspect live traffic and active expectations without
   switching windows.
4. Create a file named `expectations.mockserver.json` — schema validation and auto-completion start at once.
5. Click **Load Expectations** to send the expectations to the server, then use **Show Drift Report** to spot where the
   real upstream has drifted from your stubs.
6. Proxy real traffic, then run **Save Recorded Expectations (Java DSL)** to turn captured requests into paste-ready
   test code (or **(JSON)** for a replayable expectation file).

For more, see [Dashboard](dashboard.md) and [Running the server](running.md).

---

*Derived from MockServer's documentation, [IDE Extensions](https://www.mock-server.com/mock_server/ide_extensions.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
