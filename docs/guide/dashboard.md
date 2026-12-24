# Dashboard

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/dashboard.md) · [中文](../i18n/zh/guide/dashboard.md) · [Español](../i18n/es/guide/dashboard.md)
<!-- languages:end -->

The dashboard is a web page the server serves at `/mockserver/dashboard`. It shows, as they happen, the expectations
the server holds, the requests it receives, what it answered and why, and it lets you do most of what the REST API
does with a form instead of a `curl` command: create a mock, verify a request, inject a fault, run a load test. Open it
beside a test run when you want to see what your code sends, or when a request does not get the answer you expected.

```mermaid
sequenceDiagram
    accTitle: How the dashboard gets its data
    accDescr: The browser loads the page, opens a WebSocket on which the server pushes the live lists, and sends its changes through the REST API.
    participant B as Browser
    participant M as mock-server
    B->>M: GET /mockserver/dashboard
    M-->>B: the page
    B->>M: open the WebSocket /_mockserver_ui_websocket
    M-->>B: log messages, expectations, received and proxied requests
    B->>M: a request filter, as a text frame
    M-->>B: the same lists, filtered
    M-->>B: a new frame after each change, at most one a second
    B->>M: PUT /mockserver/expectation, /clear, /verify ...
```

The examples on this page mock the inventory service of [Getting started](getting-started.md): `GET /inventory/42`
answers with the stock level of item 42.

## Open the dashboard

Every image of the server carries the dashboard. Start one and open `http://localhost:1080/mockserver/dashboard` in a
browser:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

The `ui` command starts the server and opens the dashboard in the desktop's default browser; it prints the address
too, for a machine with no desktop:

```sh
mock-server ui -p 1080
```

```text
Dashboard UI: http://localhost:1080/mockserver/dashboard
```

A binary you build yourself carries the dashboard only when its files were there at build time: `cargo build` builds
them when Node 22 is on PATH (or `make dashboard` once), and the build embeds them. A binary built without
them serves everything else, and `/mockserver/dashboard` answers `404 Not Found`
([Installation](installation.md#build-the-binary)).

From Java test code, `MockServerClient.openUI()` opens the dashboard of the server the client talks to, and waits a
second so that the page is listening before the test goes on; `openUI(TimeUnit, long)` sets that wait. The
`ClientAndServer` of the [Java launcher](../java-launcher.md) does the same, and opens it when it starts if the log
level is `DEBUG` and `launchUIForLogLevelDebug` is on.

### On a host name other than localhost

The dashboard calls the server's REST API from the browser, and the server answers those calls only from a page it can
trust, so that a web site cannot reach it through DNS rebinding. Without any setting, the dashboard works when you open
it at `localhost`, an IP address, a name with no dots (a Docker Compose service such as `mock-server`), or a name
ending in `.svc`, `.svc.cluster.local` or `.internal`. At any other name its calls get `403 Forbidden`, and the page
cannot load its data.

```mermaid
flowchart TD
    accTitle: Whether the server answers the dashboard at a given host name
    O[The dashboard calls the REST API] --> L{Opened at localhost, an IP, a name with no dots, or under .svc or .internal?}
    L -->|yes| A[Answered]
    L -->|no| T{Name under controlPlaneTrustedHostSuffixes?}
    T -->|yes| A
    T -->|no| C{Origin listed in controlPlaneCorsAllowOrigin?}
    C -->|yes| A
    C -->|no| F[403 Forbidden]
```

For a team's shared server at `mocks.corp.example`, add the private suffix the name ends in:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES=corp.example \
  quay.io/oxidestack/mock-server:9.4.1
```

A public suffix (`com`, `co.uk`) is refused with a warning at start-up: anyone can register a name under it. Listing
the page's full origin in `controlPlaneCorsAllowOrigin` (`http://mocks.corp.example:1080`) works too
([CORS](cors.md)). When the control plane asks for credentials, the dashboard and its WebSocket need the same ones
([Control plane authorisation](control-plane-auth.md)).

## Find your way around

The bar at the top is the same in every view. From left to right:

- The product name, a link to [Get Started](#get-started), and six menus that group the views by what you are
  doing: **Mock**, **Observe**, **Verify**, **Resilience**, **AI** and **Inspect**. On a narrow window they fold into
  one **All views** menu. The line under the bar says what the current view does. The dashboard reopens on the last
  view you used, and every view has an address of its own, such as `/mockserver/dashboard#/traffic`, to bookmark or
  share.
- The controls: the operating mode, the connection, the clear menu, the configuration, the **Tools** menu, a new
  workspace, the theme, the shortcuts and the language. [The views](#the-views) lists them.

### Language and theme

The dashboard speaks English, Russian, Chinese (Simplified) and Spanish. It starts in the language of `?lang=` in the
page address (`/mockserver/dashboard?lang=ru`), else the one you chose before, else the first of the four that your
browser prefers, else English. The language picker in the bar, and the one in the shortcuts dialog, lists each language
in its own name and switches at once with no reload. A choice made in the picker, and a valid `?lang=`, is remembered
in the browser for the next visit.

The theme follows the system's light or dark scheme. The theme menu (the sun icon) sets **Dark** or **Light** instead,
or **As in the system** again; the browser remembers the choice and applies it in every tab of that browser.

## Watch a test run

The **Live view**, under **Observe**, shows four panels that fill as your code talks to the server. Create the
expectation for item 42, then send one request that it answers and one that it does not:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

```bash status=200,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/7
```

Within a second the panels show:

| Panel | What it shows now |
| --- | --- |
| **Log messages** | the expectation being created; for item 42 the request, the match and the response; for item 7 the request, why the expectation did not match, and the `404` |
| **Active expectations** | the expectation for `GET /inventory/42` |
| **Received requests** | both requests, each with its status |
| **Proxied requests** | nothing: no request was forwarded |

Each panel is a list of one-line rows with a count above it. Click a row to open it under the list: the whole request,
response or expectation as a JSON tree, with a **Copy** button. Click the row again, or the close button, to shut it.
The log and the request panels list the oldest entry first and add new ones at the bottom; the expectations keep the
order the server tries them in. Drag the bars between the panels, or focus one and use the arrow keys, to resize them;
the browser remembers the sizes. A narrow window shows one column.

![The Live view with four panels (log messages, active expectations, received requests and proxied requests) after the two example requests](../../site/src/assets/dashboard/en/dashboard.png)

With no data yet, a panel says how to get some: the Received requests panel shows a `curl -x` command that sends a
request through the server as a proxy, and **Copy the example** copies it.

### Log messages

The log groups the entries one request caused (received, matched or not, answered) under one correlation id. A row
shows the first entry's kind, the number of entries, and the path; open it to see every entry with its time and its
own coloured dot. The **Related** chips in an entry jump to the others of its group. The kinds:

| Kind | Written when |
| --- | --- |
| `RECEIVED_REQUEST` | a request arrives |
| `EXPECTATION_MATCHED` | an expectation matches it |
| `EXPECTATION_NOT_MATCHED` | an expectation does not match it, with a **Why** section listing the fields |
| `EXPECTATION_RESPONSE` | the server answers from a matched expectation |
| `NO_MATCH_RESPONSE` | nothing matched, and the server answered `404` |
| `FORWARDED_REQUEST` | a request was forwarded, with the response that came back |
| `CREATED_EXPECTATION`, `REMOVED_EXPECTATION` | an expectation is added, or removed or used up |
| `VERIFICATION`, `VERIFICATION_FAILED` | a verification ran, or failed |
| `INFO`, `WARN`, `ERROR` | anything else the server logs |

An open group has buttons for what you may want next: the first eight characters of the correlation id (click to copy
it), **Explain**, **Verify this request**, **Create from this**, **Why didn't it match?** and **Generate a stub** on an
unmatched request, and **Copy**. **Create from this** opens a menu that carries the request into another view: **A
mock**, **A breakpoint for this method and path**, **A verification of this request**, and chaos for the request's
host. An item the request cannot feed is greyed out, with the reason.

The server keeps the newest `maxLogEntries` entries and drops older ones. A banner above the panels says when the event
log dropped events or pushed older entries out, by cause, with the setting to raise, and stays dismissed until the count
grows again; it reads the server's metrics, so it appears only with `metricsEnabled` on. A verification that fails
because entries it needed were dropped says so in its `VERIFICATION_FAILED` entry, with the limit to raise
([Configuration](configuration.md)).

### Active expectations

The expectations are listed in the order the server tries them: highest `priority` first, then the oldest. A row shows
the first eight characters of the id, the method, the path and the kind of action, with chips for a `chaos` profile,
a non-zero `priority`, and, for an LLM mock, its provider, model, streaming, tool calls and turn. Open a row to **Edit**
it or **Duplicate** it, both in the Mocks view; to **Test** it in the [matcher playground](#tools-menu); to **Copy**
it; or to **Delete** it. Above the list, two drop-down lists narrow it by kind of action and by LLM provider, and
**Select** turns on check boxes so that **Delete N expectations** removes several at once, after you confirm. The log
and the recorded requests stay.

While you scroll the list or keep a row open, it holds still: expectations that went away are marked `removed`, and a
chip, **N changes held back: refresh**, brings the list up to date when you click it.

**Lint** opens a report on the expectations that can never match, or will not match the way they read: one that an
earlier expectation always answers first, a path with no leading `/`, a `times` of `0`. A finding has a rule, a
severity, the message, the related expectation, and **Edit this expectation in Mocks**. When Mocks or an import
registers an expectation the server finds a problem in, a **N lint warnings** chip opens the same report
([Troubleshooting matching](troubleshooting-matching.md)).

### Received requests

Every request the server received, whether it matched, was forwarded, or got the `404`, with its status. A row shows the
time, the method, the path and the status, with a `GraphQL` chip and a `trace` chip (click it to copy the trace
context) where they apply. DNS queries are listed here too, with the record type where the method goes and the name
where the path goes. Open a row for **Why didn't it match?** and **Generate a stub** (on a `404`), **Capture as a
mock**, **Verify this request**, **Create from this** and **Copy**.

### Proxied requests

Each request the server forwarded, as it was sent on, with the response the real service gave: the place to look when
the server sits in front of a real service ([Getting started proxying](proxy.md)). Its rows have the same buttons, minus
the two for unmatched requests.

## Find out why a request did not match

The request for item 7 above got a `404`. The dashboard has five ways to find out why:

- **The Why section.** In **Log messages**, open the `EXPECTATION_NOT_MATCHED` entry: it lists the fields that matched
  and the ones that did not (here, the path).
- **Explain.** Each request's group in the log has an **Explain** button: what happened to the request when it arrived,
  which expectation would answer it now, which ones were passed over and why, and which lower-priority ones the winner
  hides. It says whether the expectations changed since.
- **Why didn't it match?**, on a `404` row or in a log group: the expectations compared with the request, field by
  field, with the closest marked and a hint. **Create a mock from this request** carries the request to Mocks.
- **Generate a stub**, in the same places: the server suggests one or more expectations that would answer the request,
  with its confidence, and **Register it** creates the one you pick.
- **Explain unmatched requests**, a [Tools](#tools-menu) entry: the latest requests that no expectation answered, each
  with the closest expectations and a suggested fix; **Apply the fix** changes the expectation, and only when you click
  it. If the expectation was edited since the fix was written, the fix is refused.

In the Traffic view the same dialogs sit on an unmatched row, and an **N unmatched** chip above the list opens the
explanation of the recent ones. The server records the `404` of an unmatched request at log level `INFO` or below; at
`WARN`, `ERROR` or `OFF` the Traffic view says so. [Troubleshooting matching](troubleshooting-matching.md) has the REST
API behind each.

## Keep the view readable

- **Request filter.** The **Request filter** button above the panels (or `Ctrl+Shift+F`, `⌘⇧F` on macOS) opens a form
  that narrows the Live view, Traffic and Trace to requests with a method, a path or path regular expression, header,
  query parameter and cookie values, a body fragment, HTTPS, keep-alive. The browser sends the filter to the server,
  which sends back only the matching entries. **Filter on** switches it on and off. **Save as preset** names a filter to
  **Apply this preset** later, in this browser. In the Live view, **Show forwarded requests' log messages** hides the
  forwarded ones from the log.
- **Search.** Each panel has a search box that keeps the rows containing the words you type, anywhere. Write
  `/regex/` for a regular expression, or terms such as `status:404`, `method:POST`, `path:/inventory`, `host:` and
  `operation:`; Traffic also takes `kind:` and `model:`. A term the panel cannot use is named and ignored.
- **Follow or pause.** A live panel's **Following** chip keeps it scrolled to the newest entry. Scroll up, or open a
  row, and it becomes **Paused**, so the panel holds still while you read; scroll back to the bottom, or click the chip,
  and it follows again. The play and pause button in the bar sets every live panel on screen at once, and shows only
  while there is one. Active expectations is a list, not a stream, and has no chip.
- **Clear.** The trash icon in the bar opens a menu: **Clear the logs** removes the log and the recorded and proxied
  requests and keeps the expectations (`PUT /mockserver/clear?type=log`); **Clear the expectations** keeps the logs;
  **Reset the server** forgets all state, as if it had just started. Each asks first.

The keyboard shortcuts (`?` lists them):

| Keys | Action |
| --- | --- |
| `Ctrl+K`, `⌘K` | open the Live view and go to the log messages' search box |
| `Ctrl+Shift+L`, `⌘⇧L` | clear the logs and the recorded requests, after you confirm; the expectations stay |
| `Ctrl+Shift+F`, `⌘⇧F` | show or hide the request filter |
| `?` | list the shortcuts |

A shortcut with `Ctrl` or `⌘` does nothing while the focus is in a field.

### Several investigations, or several servers

A **workspace** holds a view and the search terms of its panels. **New workspace**, the plus button in the bar, adds
one, and a tab row appears to switch between them: double-click a tab's name to rename it, close it to remove the
workspace. The browser keeps the workspaces, up to twenty, and shares them between its tabs. The theme and the language
are the same in every workspace.

A workspace can talk to another server: the server icon on its tab opens **Server of** the workspace, which takes a
**Host**, a **Port**, **Use HTTPS**, and a **Base path** when a proxy serves the server under one. **Check and use**
asks the server for its status before it saves; if it does not answer as a mock-server does, the dialog says why
(credentials wanted, a certificate the browser does not trust, a blocked origin, no answer in five seconds), and **Use
it anyway** saves the target regardless, for a server that is not running yet. **Follow the page URL** takes the
workspace back to the server that served the page. Everything done in that workspace, the live view, a deletion, a
clear, goes to its server only, and the tab shows the server's address. On a tab you are not looking at, whose server is
not the one on screen, a count shows how many requests, responses and stream frames wait at a breakpoint on that server
(once its Breakpoints view has been opened); clicking it opens that workspace's Breakpoints.

A link can point the dashboard at a server too: the page address's `host`, `port`, `secure` and `basePath` parameters
set the target. When that is not the server that served the page, a warning names it and offers **Use this page's own
server**, since everything you do is sent there. A link that names a server opens on it even when the current workspace
has a server of its own: it opens in a workspace that follows the link, an existing one without a server of its own or a
new one, and the current workspace keeps its server, view and searches.

The other server is reached from another origin, so the browser asks it first. It answers a dashboard opened at
`localhost`, `127.0.0.1` or `[::1]` without any setting; a dashboard at any other address needs its origin in the other
server's `controlPlaneCorsAllowOrigin`. The calls also fail when that setting lists other origins and not this one,
when a proxy in front of the server drops its CORS headers, and when the dashboard is on `https` and the server on
`http`. A server that wants credentials shows **Authentication required**: a browser cannot add a bearer token to a
WebSocket connection, so reach such a server through a proxy that adds the credentials.

## How the live view works

- **One frame at a time.** After a change to the log or the expectations the server sends a new frame, at most one a
  second. When the browser has not yet read the last one (a slow network, large bodies), the server waits and then
  sends the newest state, rather than queuing frames.
- **The newest 100.** A frame carries the newest 100 entries of each panel; the dashboard keeps what a paused panel
  already showed. The Mocks view lists every expectation on the server, and says how many of how many the feed
  carries; its search asks the server.
- **Long bodies are cut.** A body the feed shortened is shown with how many characters it shows of how many there are,
  and a **Load the whole body** button; the server always keeps and serves the whole body. Actions that send, match,
  copy or compare a request (Replay, Repeat, Copy as curl, Capture as mock, Compare and the others) load the full body
  first. A search looks only at the part shown; Traffic says how many bodies are cut, and **Search full bodies**
  loads them. Editing an expectation loads the whole one from the server, so an edit never saves a cut value. When the
  event log no longer holds the rest, the note says so and names the settings to raise.
- **A frame has a size limit.** When the newest requests would pass it, the dashboard shows the newest that fit and
  says that older ones are left out. Filter the requests, or clear the log, to see older ones.
- **Reconnecting.** The connection's state is a chip in the bar: **Connected**, **Connecting…**, **Disconnected**,
  **Cannot connect** or **Authentication required**. A lost connection is retried after half a second, then at twice the
  interval each time, up to every 15 seconds. After 8 seconds down, a banner, **The connection to … is lost**, stays,
  with **Retry now**, until the connection is back; the views show what they had meanwhile, which may be out of date.

## The views

The navigation menus group the views by what you are doing. Each section below says what a view does and where the
REST API, the configuration property, or the page behind it is.

| Group | Views |
| --- | --- |
| Mock | [Get Started](#get-started), [Mocks](#mocks), [Scenarios](#scenarios), [gRPC](#grpc), [Async](#async) |
| Observe | [Live view](#watch-a-test-run), [Traffic](#traffic), [Trace](#trace), [Metrics](#metrics) |
| Verify | [Verify](#verify), [Contract](#contract), [SLO](#slo), [Drift](#drift) |
| Resilience | [Chaos](#chaos), [Performance](#performance) |
| AI | [LLM Optimise](#llm-optimise), [MCP Health](#mcp-health), [Trace](#trace) |
| Inspect | [Breakpoints](#breakpoints), [Audit](#audit), [Library](#library), [Cluster](#cluster) |

Right of the menus, the bar holds the controls. A control that needs something the server lacks is not shown.

| Control | What it does | More |
| --- | --- | --- |
| Operating mode | a drop-down list: `SIMULATE` answers from expectations only, and a request nothing matches gets `404`; `SPY` answers from expectations and forwards every other request to its real host; `CAPTURE` forwards unmatched requests and records each exchange as an expectation | [Isolating a single service](isolating-single-service.md) |
| `HTTP/3 · 2` | with HTTP/3 on, a chip with the open connections; hover it for the UDP port | [HTTP/3](http3.md) |
| Follow or pause | sets every live panel on screen to follow or pause | |
| Connection | the state of the live connection; hover it for the address | |
| Clear (trash icon) | clears the logs or the expectations, or resets the server | |
| Server configuration (gear icon) | **Server** tab: the ports, with **Bind another port**, the version, **Use as a proxy** with the CA certificate to download, and the **Effective configuration** with each value's source, filtered by name; **Settings** tab: the common properties, grouped, which you change while the server runs | [Configuration](configuration.md) |
| Tools | the [Tools menu](#tools-menu) | |
| New workspace (plus icon) | adds a [workspace](#several-investigations-or-several-servers) | |
| Theme (sun icon) | **Dark**, **Light** or **As in the system** | |
| Keyboard shortcuts | lists the [shortcuts](#keep-the-view-readable) | |
| Language | English, Russian, Chinese or Spanish | |

### Tools menu

The **Tools** menu opens dialogs that belong to no view: they make mocks from a source, compare, or change the server.
Each opens over the current view and keeps it.

| Tool | What it does | More |
| --- | --- | --- |
| Server clock | the time the server's mocks see: **Freeze now**, **Move on** by an amount of milliseconds to hours while frozen, **Back to the real time** | [Clock control](clock-control.md) |
| Explain unmatched requests | the latest requests nothing answered, with the closest expectations and a fix to apply | [Troubleshooting matching](troubleshooting-matching.md) |
| Matcher playground | tries a request matcher on a sample request: write the matcher as JSON, or **Take it from a mock**, and **Fill the sample from the matcher** | [Troubleshooting matching](troubleshooting-matching.md) |
| Import OpenAPI, Import WSDL, Import a GraphQL schema | the [import](#import) form, started on that format | [OpenAPI and WSDL](openapi.md), [GraphQL](graphql.md) |
| Pact contracts | **Export** the active mocks as a Pact contract, **Verify** that they serve a contract's interactions, **Import** a contract | [Pact](pact.md) |
| AsyncAPI | **Status** of the broker mock, **Load a spec**, **HTTP mocks** from the channels of a spec, **Verify messages** consumed on a channel | [AsyncAPI](asyncapi.md) |
| Mock OIDC provider, Mock SAML provider, Mock SCIM provider | one dialog for the three: the endpoints of an identity provider with its paths and tokens, a **Faults** section that breaks it on purpose (expired or tampered tokens and assertions, a wrong issuer or audience), and **Create the provider** | [OAuth 2](oauth2.md), [SAML](saml.md), [SCIM](scim.md) |
| CRUD resource | a REST collection on a base path that keeps what is posted to it, with starting items and counting or UUID ids | [CRUD data store](crud-data-store.md) |
| File store | files the mocks read and serve: **Add a file** by typing or from your computer, **View** and **Delete** | [File storage](file-storage.md) |
| Diff two requests | the fields in which two requests differ, given as JSON, with headers to leave out | |
| Compare with a baseline | the expectations added, removed and changed between a baseline array and a second array; with no second set, the baseline is compared with the requests the server received | |

### Get Started

The first view: six tiles, each with a button into the view for one job. **Mocking** (**Create a mock**, or **Import
OpenAPI**) opens [Mocks](#mocks); **Debugging proxy** (**Inspect traffic**) opens [Traffic](#traffic); **Breakpoints**
(**Set a breakpoint**), **Chaos** (**Add chaos**), **Performance** (**Run a load test**) and **LLM Optimise** (**Open
the report**) open their views. Below them, **More** links to the views the tiles do not name, and **Documentation**
to this documentation in the dashboard's language. When the server already has expectations or recorded requests, a
banner says how many, with **Open the live view**; the dashboard never leaves this view by itself.

![The Get Started view: six tiles, each with a button into the view for one job](../../site/src/assets/dashboard/en/get-started.png)

### Mocks

Creates and edits expectations. The existing ones are listed on the left under **Existing mocks**, searchable by path
or id, with **New** to start afresh; pick one to edit it in place. Three tabs sit above the editor: **Create**,
**Import**, and **Scenarios**, which is the [Scenarios](#scenarios) view.

![The Mocks view: the list of existing mocks on the left and the Create form with a generated review on the right](../../site/src/assets/dashboard/en/composer.png)

The **Quick** form asks for a method, a path, a status, a content type and a body, and writes an HTTP mock. The
**Advanced** form shows the whole expectation, and switches to it when you edit an existing one. A field the form has
no control for is kept as it is and listed (**N fields this form does not show are kept**), and you can remove one.
**Kind** picks what the Advanced form creates:

| Kind | Mocks |
| --- | --- |
| **HTTP** | any HTTP response, forward or other action |
| **gRPC** | a gRPC method, chosen from the services the server knows: the matcher is `POST` on the method's path, and a JSON body becomes the reply message; **Upload a descriptor set** adds services ([gRPC](grpc.md)) |
| **DNS** | a DNS answer: the name, the record type and class, the response code, and the answer, authority and additional records, one a line ([DNS](dns.md)) |
| **LLM conversation** | a scripted conversation of several turns with an LLM provider ([LLM response mocking](llm-response-mocking.md)) |
| **MCP tools** | lists the mocks that answer with a response as tools offered to MCP clients, to pick and edit ([MCP tools](mcp-tools.md)) |

**Import instead…** switches to the [Import](#import) tab.

**HTTP, in the Advanced form.** Top to bottom:

1. **Request to match**: method (`ANY`), path, headers, query parameters, cookies, path parameters (a date-time
   matcher can be added), the **Request body** (text, JSON, regular expression, XML, XPath, JSONPath, JSON or XML
   Schema, form fields, multipart, GraphQL query, WASM rule, binary and more, each with its own fields), **Connection**
   (HTTP or HTTPS), id, client address, and **Order and limits**: **Priority (higher first)**, **Times it answers** and
   **Lives for (seconds)**. A `!` before the method or the path matches everything else.
2. **What it does**: **Respond** (status, delay, headers, body), **Forward** (host, port, scheme), **Fail** (drop the
   connection or send garbled bytes), **Response template**, **Forward template**, or **Callback, stream, binary…**
   for the others: a class or client callback, forward with changes, forward with a fallback, forward and validate,
   server-sent events, WebSocket, binary, gRPC streams.
3. Optional parts: **Webhooks** the server sends before or after answering, **Steps** that run in order (one answers the
   client), **Scenario** (the scenario name, the state it applies in, the state it moves to), **Capture into scenario
   state**, **Match a JWT**, and **Chaos** for this mock alone.
4. **Review**: the expectation as code in tabs for JSON, Java, Node.js, Python, Go, C#, Ruby, Rust and `curl`; when you
   edit, a **Changes** tab shows what you changed against the stored expectation.

Under the review, **Register** creates the expectation (**Update** saves an edit). A banner then names it, with a
**N lint warnings** chip when the server found problems, **See it in the live view** and **Add another**. **Try it**
derives a request the mock should match, lets you edit it and the address it goes to, sends it from your browser, and
shows the answer (a server on another origin must allow CORS). **Test the matcher** works out in the browser, sending
nothing, whether a sample request would match, field by field; where only the server can tell, it says it is not sure.

**Template snippets.** With a response template as the action, **Insert:** offers expressions for the engine you picked:
the method, path, a header, a cookie, a query parameter, the request body, the current time, a random number, a UUID, a
scenario value, and a skeleton of a response or request. This server has no JavaScript engine: a JavaScript template
fails when it is served ([Response templates](response-templates.md)).

**Test the template** renders the template against a sample request without registering anything: pick **Recorded
request** or write one as JSON. It shows whether serving the template would work, the rendered result, and for a failure
the message with its line and column; warnings carry their position. The server runs a few tests at a time and says
when it is busy, and a template that runs too long **ran out of time**.

**LLM conversation.** **LLM conversations on the server** lists them by name and number of turns, with **New
conversation**. Describe it by the **Endpoint** (provider, path, optional model), an optional **One conversation per**
header, query parameter or cookie value that keeps concurrent sessions apart, and **Turns**. A turn has a condition
(**After this many answers**, text the latest message contains or matches, its role, a tool result, even its meaning)
with an optional **Normalise** step, and the answer: text, tool calls, an optional output schema, stop reason, an error
instead, **Stream the answer** with its **Streaming pace**. **Add a turn** adds more; the review shows the conversation
as JSON, Java or an MCP call, and **Replace with N turns** or **Update** saves it.

#### Import

The same form as the [Library](#library)'s **Import** tab. It adds expectations, and keeps the ones already there. Give
the document as **Paste**, **URL** or **File**, and pick the **Format**, or **Detect the format**:

| Format | What it creates |
| --- | --- |
| Expectations (JSON) | the expectations, exactly as exported; one with an existing id replaces it (`PUT /mockserver/expectation`) |
| OpenAPI | one expectation per operation, with its example response; named examples can be chosen per operation; a document that breaks the rules lists its problems (`PUT /mockserver/openapi`) |
| WSDL | one expectation per SOAP operation, with an XML response template (`PUT /mockserver/wsdl`) |
| GraphQL schema | expectations that answer queries on the **Path the queries arrive at**, `/graphql` by default |
| HAR | one expectation per entry of the archive |
| Postman collection | one expectation per request, with its saved example response |
| Pact contract | one expectation per interaction |
| WireMock stubs, Mountebank imposters, Mockoon environment | one expectation per stub, imposter response or route |
| AsyncAPI | loads the channels and examples into the [Async](#async) view |
| gRPC descriptor set | loads the services into the [gRPC](#grpc) view |
| Recorded traffic (NDJSON) | puts recorded requests back into the log, for verification and the Traffic view |

Options include **Merge duplicates**, **Turn ids in paths into patterns** and **Hide secrets (tokens, passwords)**
where the format has them. The result says how many expectations were created, lists what the importer left out, and
shows **N lint warnings** when it applies. [Importing expectations](importing-expectations.md) covers each format.

### Scenarios

Shows the state machines that expectations bound to a scenario step through ([Stateful
scenarios](stateful-scenarios.md)), the same panel as the Mocks view's **Scenarios** tab. **Scenarios on the server**
lists them with their current states; a scenario appears once a mock names it, or once you set its state here. For the
one you pick: **Now: <state>**, a diagram of the states and the transitions between them, and cards listing each state
with the mocks bound to it, as `METHOD /path` and what it does to the state. **Edit** on a mock opens it in Mocks. **Set
the state** takes a state, and optionally a delay and a **Next state**: with both, the server moves on by itself when
the delay is over, and a countdown shows it. **Trigger a transition** moves the scenario at once, as a matching request
would. Both ask first. The list refreshes every five seconds.

![The Scenarios view, with the state machines that scenario-bound expectations step through](../../site/src/assets/dashboard/en/scenarios.png)

### gRPC

Lists the gRPC services the loaded descriptors describe: each method with its input and output message types and its
kind (unary, server streaming, client streaming, bidirectional streaming), and the service's health status. **Upload a
descriptor set** adds services; so does the [Library](#library)'s **gRPC descriptors** tab, `PUT
/mockserver/grpc/descriptors`, or a directory set at start-up ([gRPC](grpc.md)). The view refreshes every five seconds.

![The gRPC view, with the services the loaded descriptors describe](../../site/src/assets/dashboard/en/grpc.png)

### Async

The state of the AsyncAPI broker mock ([AsyncAPI](asyncapi.md)), refreshed every five seconds. A chip says **No spec
loaded**, **Spec only, no broker** or **Broker connected**, another names the loaded spec and its version, with the
numbers of channels, publishers, subscribers and recorded messages. Below: the **Channels of the spec**, each with
whether it has a schema and how many examples, and the **Messages the subscribers recorded**, with channel, key,
payload, whether it is valid against the schema, and the time, filtered by a box. **Load an AsyncAPI spec** and the
other AsyncAPI jobs are in the [Tools menu](#tools-menu), or `PUT /mockserver/asyncapi`; messages appear once consumers
are on in the broker configuration and messages are published.

![The Async view, with the state of the AsyncAPI broker mock](../../site/src/assets/dashboard/en/async.png)

### Traffic

Every captured HTTP request, mocked or forwarded, in a list on the left, and the selected one in full on the right; drag
the bar between them to resize. A row shows the time, a chip for LLM and MCP traffic (**Anthropic**, **OpenAI**,
**Gemini**, **Ollama**, **Bedrock**, **MCP**), the method, the host and path, the model and token count of an LLM call,
the status, and the time it took. The arrow keys move between rows. The view has its own **Following** chip, a search
box (`status:5xx`, `host:`, `kind:`, `model:`, `/regex/`), the **Request filter**, and a row of **Hosts** chips that pin
the search to one host. An **N unmatched** chip opens the explanation of recent unmatched requests, and a request with a
`404` has the buttons of [Find out why a request did not match](#find-out-why-a-request-did-not-match).

![The Traffic view, with the recorded requests and one of them opened](../../site/src/assets/dashboard/en/traffic.png)

The check box on each row marks it. With rows checked, a bar offers **Compare the two** (exactly two), **Keep for
comparing**, **Clear N from the log**, and **Uncheck all**. Clearing removes the request from the server's log by its
shape, so an identical request beside it goes too; it asks first. **Keep for comparing** puts a request into the **Diff
pool**, which holds rows while the list moves on; check two of them there and **Compare the two checked**.

**Promote to mocks…** turns recorded traffic into active expectations: the server takes the recorded traffic that
matches the **Method** and **Path** you give (any by default), can merge requests that differ only in their values into
one mock, and can replace ids and dates in paths with patterns. The result says how many mocks it created, with a button
to open Mocks.

The detail pane has tabs that depend on the traffic:

| Traffic | Tabs |
| --- | --- |
| every request | **Request** (headers, query parameters, cookies, body), **Response**, **Raw JSON** |
| LLM call | **Conversation** (the messages as a transcript, with each tool call and result), **Scripted turns** (each turn's predicate and answer, when a scripted conversation answered it), **Stream events** (each event of a streamed answer) |
| MCP | **MCP** (the JSON-RPC method, tool, parameters, result or error) |

Above the tabs, a strip shows the status, host, the provider, model, tokens and estimated cost of an LLM call, and a
**Timing** bar with the connect, wait and receive time and any mock delay, injected chaos or breakpoint. The buttons
under it: **Replay**, **Repeat…**, **Capture as mock**, **Create from this**, **Verify this request**, **Keep for
comparing** and **Copy as curl**, with **Why didn't it match?** and **Generate a stub** for an unmatched request.

**Capture as mock** opens a form that creates an expectation answering the next such request: **What to mock** (**An
HTTP response**, or **An LLM completion** with provider, model, text, tool calls and tokens), how closely requests must
match (**Exact**, **Moderate** or **Loose**), the status and body, and a view of what changed from the recorded
exchange; **Register the mock** creates it, and the code can be copied as JSON, Java or an MCP call.

#### Compare two requests

Check two requests and click **Compare the two**: the dialog lists each field that differs with the two values and
whether it exists **only in the first**, **only in the second** or **differs**, bodies line by line, or says the
requests do not differ. The server computes the difference; the REST API takes the same two requests:

```bash
curl -s -X PUT http://localhost:1080/mockserver/diff -d '{
  "expected": { "method": "GET", "path": "/inventory/42" },
  "actual": { "method": "GET", "path": "/inventory/7", "headers": { "Accept": ["application/json"] } }
}'
```

```text
{
  "diffCount" : 2,
  "identical" : false,
  "diffs" : [ {
    "actualValue" : "/inventory/7",
    "diffType" : "CHANGED",
    "expectedValue" : "/inventory/42",
    "field" : "path"
  }, {
    "actualValue" : "application/json",
    "diffType" : "ADDED",
    "field" : "header.accept"
  } ]
}
```

#### Replay a request

**Replay** in the detail pane opens a dialog that says the server will send the request again, for real, to the host it
names; **Send it** does, and shows the response, and **Replay again** repeats it. Use it to see whether a real service
still answers as it did, or as the mock does. The server sends it, through `PUT /mockserver/replay`, which takes the
request and answers with the response it got. Replaying the request for item 42 to this server itself:

```bash
curl -s -X PUT http://localhost:1080/mockserver/replay -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } }
}'
```

A replay goes where forwarding may go: with `forwardProxyBlockPrivateNetworks` on, a target on a loopback or private
address is refused with `403` and the reason, which the dialog shows. A body over 10 MiB, sent or received, is not
passed back; the error says so (the request was still sent).

**Repeat…** sends the request a number of times: **Times** (1 to 1000), **At a time** (1 to 20) and **Pause between
sends, ms**. The dialog warns that each send is a real request to its target. A progress bar counts what was sent,
the answers by status and the failures, **Cancel** stops, and the result gives the median time. Each send is a replay.

### Trace

Groups the LLM traffic of the live feed into runs to follow an agent end to end. The **Traces** tab draws one lane per
run: the session of a scripted conversation, named `<conversation>, session <value>` (`weather-agent, session
agent-A`), or else an upstream host; requests with neither are under **Without a session or host**. Each lane shows its
requests in order, the whole conversation, the scripted turns, and its tokens and estimated cost; **Call graph** asks
the server to explain the run and draws it, with the Mermaid source to **Copy**. **Filter traces** takes a scenario,
session or host. The **Compare** tab sets two runs side by side, **Step by step** in the browser (where they part ways,
tool calls added or removed, the token and cost change) or as the **Prompt diff on the server**.

![The Trace view with the Traces and Compare tabs, empty until LLM traffic arrives](../../site/src/assets/dashboard/en/sessions.png)

### Metrics

Shows the server's metrics, with `metricsEnabled` on; without it, the view says so, names the property and its
environment variable, and **Turn metrics on** switches them on until the server restarts
([Observability](observability.md)). The view reads them every few seconds and shows:

![The Metrics view, showing the server's metrics](../../site/src/assets/dashboard/en/metrics.png)

- **Requests received**, **Matched**, **Not matched**, **Forwarded** and **Throughput**, and the latency **p50**,
  **p95** and **p99**, estimated from the request duration histogram. Two charts, **Requests per reading** and
  **p95 latency**, appear after two readings.
- **Chaos**: the active service chaos rules and the faults injected by type, the **Auto-halts** and the LLM faults and
  cost budget trips.
- **Active expectations by action**, **MCP tool calls**, and **Async messages**.
- **Capacity**: the event log's occupancy and bytes, the expectation store, and the accept queue.
- **Server process**: resident memory, CPU time, open connections, files and threads.

The raw figures are in `GET /mockserver/metrics`.

### Verify

Verifies the recorded requests without test code ([Verification](verification.md)). **A request** takes a request
matcher and **Times**: **at least**, **at most**, **exactly** or **between**; **Requests in order** takes two or more
steps that must have arrived in that order, with anything in between. A matcher has a method, a path (or a regular
expression), and, under **Headers, query and body**, header lines (`Name: value`), query lines (`name=value`) and a
body, which matches as JSON that the body contains, or else as text anywhere in the body; a blank field matches
anything. **Response** optionally also requires the response to match: its status can be one value (`201`), a class (`4xx`)
or a comparison (`>= 500`). It checks the responses of proxied or forwarded traffic and of requests an expectation
answered; the server's own `404` for an unmatched request is not counted. The **Quick scope** box fills the fields from `method:`, `path:`,
`host:` and `status:` terms. A header or query line without its `:` or `=` is marked and stops the check, so a typo
never passes. A failure shows the server's report; **As code** shows the verification for the Java, Node.js, Python, Go,
C#, Ruby and Rust clients, JSON and `curl`. A **Verify this request** button elsewhere in the dashboard fills this form.

![The Verify view, for verifying recorded requests without test code](../../site/src/assets/dashboard/en/verification.png)

### Contract

Checks a service or recorded traffic against an OpenAPI document, given as a URL, a file path on the server, the
document itself as YAML or JSON, or a file from your computer ([Contract testing](contract-testing.md)):

![The Contract view, for checking a service or recorded traffic against an OpenAPI document](../../site/src/assets/dashboard/en/contract.png)

- **A live service**: the **Base URL of the service** and optionally one **Operation ID**; **Test the service** sends an
  example request for each operation and checks the status, headers and body of every response against the document.
- **Recorded traffic**: the document only. **Validate the traffic** checks every request and response the server has
  recorded and calls nothing, and lists method, path, operation, status and the request and response errors, with the
  totals.

### SLO

Checks service-level objectives against the forwarded requests the server sampled, with `sloTrackingEnabled` on; with it
off, the view offers **Start sampling**. Give a **Name**, how far to **Look back**, in seconds, the **Minimum samples**,
optionally some **Upstream hosts**, and one or more objectives, each an **Indicator** (latency p50, p95 or p99, or the
error rate), a **Comparison** and a **Threshold**. **Verify** shows a **Verdict** (**Pass**, **Fail** or
**Inconclusive**) and, for each objective, what was observed.

![The SLO view, for checking service-level objectives against sampled forwarded requests](../../site/src/assets/dashboard/en/slo.png)

### Drift

Lists where a mock no longer matches the real service: when the server forwards a request that an expectation would
also answer, it compares the two responses and records each difference. A row has the expectation, the kind of drift
(status code, a field added, removed or changed in type, a header added, removed or changed, response time), the field,
the **Stub** and **Upstream** values, a severity (**breaking**, **warning** or **informational**), a confidence and the
time. Filter by expectation, and **Edit this expectation in Mocks**; **Clear…** empties the list after you confirm. The
list refreshes every five seconds ([Drift detection](drift-detection.md)).

![The Drift view, listing where a mock no longer matches the real service](../../site/src/assets/dashboard/en/drift.png)

### Chaos

Faults for the requests the server forwards to a host, so that a dependency fails or slows down for a while
([Chaos testing](chaos-testing.md)). The view reads the server every four seconds. From top to bottom:

![The Chaos view, for injecting faults into requests forwarded to a host](../../site/src/assets/dashboard/en/chaos.png)

- **Quick chaos**: a target host, **500 errors**, **+3 s latency** or **Connection resets**, and the share of requests
  affected, **On** or **Off**.
- **Auto-halt**: **Armed** or **Off**, with an **Error threshold, %** and a **Window, seconds**; it switches every fault
  off when the error rate crosses the threshold.
- **HTTP service chaos**: **Hosts with chaos**. Give the host and any of the faults below under **Errors**, **Body**,
  **Timing**, **When** and **Quota**; a blank field is no fault. **Start chaos** sends them as one profile with
  `PUT /mockserver/serviceChaos`; **Edit** loads a profile back, **Save** replaces it whole, and **Remove** or **Remove
  all** ends them. A column shows each profile's time to live.
- **gRPC chaos** (per service, a status, delay, quota, broken trailers) and **gRPC health** (what the health service
  answers for each service, for readiness probes).
- **TCP chaos**: faults on the bytes of every connection to a host, with **Presets** (**Congested**, **Down**,
  **Fragmented**, **3G**, **EDGE**, **Reset**, **Satellite**).
- **Preemption**: acts out a node drain without stopping anything.
- **Experiments**.

| Fields | Fault |
| --- | --- |
| **Error status**, **Error probability**, **Retry-After** | answer with this status instead of forwarding, for this share of requests, with this `Retry-After` header |
| **Drop probability** | close the connection without an answer, for this share of requests |
| **Latency, ms** | wait this long before each answer |
| **Seed** | fix the random draws, so a run can be repeated |
| **Truncate at** | cut the body off at this share of its length |
| **Malformed body** | garble the body |
| **Chunk size, bytes**, **Chunk delay, ms** | send the body in chunks of this size, with this delay between them |
| **Quota name**, **Quota limit**, **Quota window, ms**, **Quota status** | a fixed-window rate limit: past the limit within the window, answer with the status (`429` unless set); profiles with the same name share one count |
| **Succeed first**, **Fail requests** | let the first N requests through, fault the next M, then recover |
| **Outage after, ms**, **Outage length, ms** | start the faults this long after the first match, and stop them after the length |
| **Ramp, ms** | raise the probabilities from zero to their values over this time |
| **GraphQL errors**, **GraphQL error message**, **GraphQL error code**, **Null data** | answer with a GraphQL `errors` array, the code under `extensions.code`, and `data` set to `null` |
| **Time to live, seconds** | remove the profile after this long, so a forgotten fault cannot break later tests |

A host profile applies to every forwarded request whose `Host` header names the host, unless its expectation has chaos
of its own (the **Chaos** section of the Advanced form).

**Experiments** runs stages one after another, each a profile on a host for a time: 30 seconds of latency, then 30
seconds of errors. In the **Experiment editor**, name it, add stages (**Duration, s**, **Host**, **Error status**,
**Error probability**, **Latency, ms**, **Drop probability**), optionally **Start again after the last stage**, and
**Start experiment**; **Current experiment** shows the stage, its progress and the time elapsed, and **Stop** ends it.
One experiment runs at a time, and its faults are removed when it ends. **Save under this name** keeps it under **Saved
experiments**, and **Past runs** lists how each ended: **completed**, **stopped**, **halted: objective breached** (an
experiment with SLO criteria, set through the REST API), **stopped: error rate too high** (the auto-halt), or **not
started: baseline unhealthy** ([Configuration](configuration.md)).

**Preemption** acts out a node drain or a Spot reclamation: the server turns away new requests and lets those in
flight finish, while the control plane keeps answering. The **Mode** is **503 and GOAWAY**, **503 only** or **HTTP/2
GOAWAY only**; **Drain, seconds** is how long requests in flight get. The view shows the state (**inactive**,
**draining**, **drained**), the requests in flight and the drain time left; **Stop** ends it
([Chaos testing on Kubernetes](chaos-kubernetes.md)).

### Performance

Builds, runs and watches load scenarios that the server sends to a target ([Load injection](load-injection.md)), once
`loadGenerationEnabled` is on. Until then the view says **Load generation is off**, and **Switch load generation on**
turns it on until the server restarts.

![The Performance view, for building, running and watching load scenarios](../../site/src/assets/dashboard/en/performance.png)

**Registered scenarios** lists them with their state, sent and failed requests, p95 and verdict, with **Start**,
**Stop**, **Edit** and **Delete** for each and **Start N selected** for several. Under it three tabs:

- **Create** and **Edit** hold the scenario, as a **Form** or as **JSON** (the definition `PUT
  /mockserver/loadScenario` takes). The **Load profile** is **Constant virtual users**, **Ramp virtual users**, **Ramp
  up, then hold**, **Spike**, **Stairs**, **Constant request rate**, or **Explicit stages**: **Virtual users**,
  **Arrival rate** or **Pause** stages, each with an optional ramp whose **Curve** is **Linear**, **Quadratic** or
  **Exponential**. Durations are in milliseconds. Then the **Steps** each virtual user sends per iteration (method,
  path, target, body, headers, a pause after, a weight), with optional **Captures** of a value from a response for later
  steps and **Checks** on each response; **Pacing**, a **Feeder** of test data rows, **Labels**, and **Thresholds**: a
  figure (latency percentiles, error rate, throughput, failed checks), what it **Must be** and a limit, with **Stop the
  run as soon as a threshold fails**. **Register** adds the scenario, **Register and run** also starts it, and **As
  code** shows it as JSON, `curl` or code for the Java, Node.js, Python, Go, C#, Ruby and Rust clients.
- **Generate from OpenAPI** and **Generate from the recording** make a scenario with one step per operation or per
  recorded request, and register it at once.
- **Run and watch** shows each running scenario: its stage, progress, elapsed time, **Sent**, **Succeeded**, **Failed**,
  error rate and the p95 and p99 latency, with charts of the last two minutes for **Requests per second**, **Latency**,
  **Virtual users**, **Errors, %** and in-flight requests (the last needs metrics on); a total across scenarios; and
  **Earlier runs**, with each run's thresholds, and its report to download as **Report (JSON)** or **Report (JUnit)**.

Deleting a scenario, and **Delete all**, ask first, and stop a running scenario. The REST API does the same:
`PUT /mockserver/loadScenario`, `PUT /mockserver/loadScenario/start`, `PUT /mockserver/loadScenario/stop`, and
`DELETE /mockserver/loadScenario`, which stops and removes everything. With `sloTrackingEnabled` on, a run also records
SLO samples.

### LLM Optimise

Reads the LLM traffic the server has forwarded or recorded and ranks what would cut cost and latency, changing nothing
([AI optimisation](ai-optimisation.md)). Pick a **Session**, or **All traffic**; tiles total the **Spend**, **Calls**,
**Input tokens**, **Output tokens**, **Cache hits**, **Answered first time** and **Total latency**, with a **Verdict**
(**Copy the verdict**). **Opportunities** are cards with a severity (**High**, **Medium**, **Low**), an explanation, how
to fix it and the saving: the same system prompt sent again and again (a case for prompt caching), large unchanging
context in every turn, tool lookups that could be fixed answers, oversized tool results, the same call twice in a row,
long outputs. **Copy the brief** copies them as Markdown; **Download the report** saves the full JSON. A note says when
new traffic arrived since the report was made; **Refresh** reads it again. Costs are estimated from list prices.

![The LLM Optimise view, ranking changes that would cut LLM cost and latency](../../site/src/assets/dashboard/en/optimise.png)

### MCP Health

How the MCP servers your proxied tools call are doing, from the JSON-RPC exchanges in the live feed: one row per server
(by host), with the number of calls, the error share (HTTP errors, JSON-RPC errors and failed calls), median, p95 and
slowest latency, and the slowest method. A server whose p95 is over the threshold is marked slow, one with failed calls
is marked as having errors ([MCP tools](mcp-tools.md)).

![The MCP Health view, with one row per MCP server and its call and error figures](../../site/src/assets/dashboard/en/mcp-health.png)

### Breakpoints

Pauses requests, responses and stream frames while they pass through the server, to look at them and decide what
happens next ([Interactive breakpoints](interactive-breakpoints.md)). Three tabs:

![The Breakpoints view, for pausing requests, responses and stream frames](../../site/src/assets/dashboard/en/breakpoints.png)

- **Matchers (N)**: what to pause (**Method**, **Path (regular expression)**, **Headers**, **Query parameters**,
  **Cookies**, a status range **Min status** to **Max status** checked when the response is ready, and **Skip first**)
  and **Pause at**: **request**, **response**, **response stream** or **inbound stream**. The scope box fills the form
  from `method:`, `path:`, `host:` and `status:` terms. A matcher with no request field would pause every exchange,
  so the dashboard asks first, unless a status range limits it. **Add breakpoint** registers it; the table lists each
  matcher with its id, pattern, status range, phases and owner (**this page** or **another client**); **Remove** and
  **Remove all** end them. The REST API is `PUT /mockserver/breakpoint/matcher`.
- **Live exchanges (N)**: the requests and responses held, in full. **Continue** lets one go unchanged, **Modify** opens
  it for changes, and **Abort** answers the request with a `503` and goes no further.
- **Live streams (N)**: the frames held on SSE, gRPC, WebSocket and GraphQL subscription streams, one row each with its
  direction, stream, position, the request's method and path, and the start of the frame. For each, **Continue** it,
  **Modify** it, **Drop** it, **Inject** a frame after it, or **Close** the stream.

A held item nobody acts on goes on unchanged after `breakpointTimeoutMillis` (30 seconds); the dashboard says so, and if
your decision came too late, says that it was not applied. A breakpoint needs the live connection to receive what it
holds, and says when it is down.

### Audit

The control plane's audit trail: who changed what, newest first. Each entry has the time, method, path, operation, a
summary, the source address, the principal and how it was established, and the outcome. It holds changes to
expectations, the configuration and the server's state, never the requests your code sends, and never headers or
bodies. A search box filters every column. The view does not refresh by itself: **Refresh** fetches the newest entries.

![The Audit view, the control plane's audit trail, newest first](../../site/src/assets/dashboard/en/audit.png)

The trail is off unless the server starts with it on, and the view cannot turn it on or off, so that nobody who can
reach the control plane can turn it off before making a change:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true \
  quay.io/oxidestack/mock-server:9.4.1
```

**Also record reads** (`controlPlaneAuditReads`, changeable while the server runs) records reads of the control plane
too; a read that was refused is always recorded.

### Library

Moves expectations and traffic in and out of the server, in five tabs.

![The Library view, with tabs to move expectations and traffic in and out of the server](../../site/src/assets/dashboard/en/library.png)

**Import** is the [import](#import) form of the Mocks view.

**Export** downloads what the server holds. Pick **What to export**, **Format**, and then **Show**, **Copy** or
**Download**: the active or the recorded expectations, the received requests, the requests with their answers, or the
log, in a format that fits it:

| Format | What you get | For |
| --- | --- | --- |
| JSON | expectations as the server writes them | importing again, without loss (`PUT /mockserver/expectation`) |
| Java, Python, Go, C#, Ruby, Rust, JavaScript, PHP | code that creates each expectation with the client | pasting into a test |
| Verification code | code that checks the server received these requests, in order; headers are left out | pasting into a test |
| HAR | each item as a request and response | browser developer tools, HAR viewers |
| OpenAPI | one operation per method and path, the response body as its example | Swagger UI, Redoc, code generators |
| Postman collection | each item as a request with its example response | Postman, Newman, Insomnia |
| Bruno collection (zip) | a `.bru` file per request and a `bruno.json` | Bruno, unzipped and opened as a collection |
| Log entries | the log entries of each request and response | reading, debugging |
| curl commands | one `curl` command per request | a shell, to send the traffic again |

OpenAPI, Postman and Bruno describe requests and example responses, so what they cannot hold (a negated value, a regex
body, a forward, template, callback, error or LLM action) is written as placeholder text, and the dashboard says so.
Export JSON when you need the expectations back unchanged.

**Cassettes** manages cassette files: JSON files of expectations made from captured LLM traffic, to commit and load in
tests that must not call the real API. The list shows each file's name, path, number of mocks, last use and origin
(**recorded** or **loaded**); **Record** writes a new one, optionally only of some paths and hosts, through the
`record_llm_fixtures` MCP tool; **Load** loads one from a **File on the server** through `load_expectations_from_file`;
**Download the list** saves it as JSON. Paths are on the server's machine.

The list is a registry the server keeps in memory, of the files' names and counts, not their contents. Registering an
entry neither writes nor loads a file. Its REST API:

```bash status=201,200,200
curl -s -X PUT http://localhost:1080/mockserver/cassettes -d '{"path": "fixtures/inventory.json", "expectationCount": 2, "origin": "recorded"}'
curl -s http://localhost:1080/mockserver/cassettes
curl -s -X DELETE "http://localhost:1080/mockserver/cassettes?path=fixtures/inventory.json"
```

`PUT` takes a `path` and optionally `filename` (the path's last part unless given), `expectationCount` (`-1` unless
given) and `origin` (`loaded` unless given), and answers `201 Created` with the entry. `GET` answers
`{"cassettes": [...]}`. `DELETE` takes the `path` as a query parameter or in a JSON body, and answers
`{"removed": true}`, or `false` when there was no such entry.

**WASM modules** uploads a module under a name and lists the modules, each with a delete button; **Try a module** runs
one against a sample request and optionally shapes a response. A module becomes the **WASM rule** body matcher of the
Mocks view. With `wasmEnabled` off, its default, the tab says how to turn it on ([WASM rules](wasm-rules.md)).

**gRPC descriptors** uploads a compiled descriptor set (`protoc --include_imports --descriptor_set_out=<file>`), then
lists its services and their methods. **Clear all** removes every descriptor, and gRPC mocks stop matching until
descriptors are uploaded again. A link opens a tab directly: `#/library?tab=wasm`.

### Cluster

The nodes that share this server's state: **This node**, the **Coordinator**, and a table of the members with their
role, the local one marked. A server on its own says **Single server**, and names the setting that shares expectations
and logs with other nodes; with a shared state backend, every member shows ([Persisting
expectations](persisting-expectations.md)). The view refreshes every five seconds.

![The Cluster view, with the nodes that share the server's state](../../site/src/assets/dashboard/en/cluster.png)

## Where to go next

| To | Read |
| --- | --- |
| do from test code what the dashboard does by hand | [Creating expectations](creating-expectations.md), [Verification](verification.md) |
| understand a request that did not match | [Troubleshooting matching](troubleshooting-matching.md) |
| put the server in front of a real service and watch the traffic | [Getting started proxying](proxy.md), [Record and replay](record-and-replay.md) |
| keep the dashboard to authorised users | [Control plane authorisation](control-plane-auth.md) |
| choose what the dashboard sends about its own use | [Dashboard privacy](dashboard-privacy.md) |
