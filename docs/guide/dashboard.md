# Dashboard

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
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The `ui` command starts the server and opens the dashboard in the desktop's default browser; it prints the address
too, for a machine with no desktop:

```sh
mock-server ui -p 1080
```

```text
Dashboard UI: http://localhost:1080/mockserver/dashboard
```

A binary you build yourself carries the dashboard only when its files were there at build time: `make dashboard` builds
them (it needs Node 22 and the `upstream/mockserver` submodule), and the build embeds them. A binary built without
them serves everything else, and `/mockserver/dashboard` answers `404 Not Found`
([Installation](installation.md#build-the-binary)).

From Java test code, `MockServerClient.openUI()` opens the dashboard of the server the client talks to, and waits a
second so that the page is listening before the test goes on; `openUI(TimeUnit, long)` sets that wait. The
`ClientAndServer` of the [Java launcher](../java-launcher.md) opens nothing: its `openUI()` methods return at once, and
it does not read `launchUIForLogLevelDebug`. Call `openUI()` on a `MockServerClient` for the same port instead.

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
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

A public suffix (`com`, `co.uk`) is refused with a warning at start-up: anyone can register a name under it. Listing
the page's full origin in `controlPlaneCorsAllowOrigin` (`http://mocks.corp.example:1080`) works too
([CORS](cors.md)). When the control plane asks for credentials, the dashboard and its WebSocket need the same ones
([Control plane authorisation](control-plane-auth.md)).

## Watch a test run

The **Dashboard** view, under **Observe** in the navigation bar, is the live view: four panels that fill as your code
talks to the server. Create the expectation for item 42, then send one request that it answers and one that it does
not:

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
| **Received requests** | both requests, each with the response the server gave |
| **Proxied requests** | nothing: no request was forwarded |

Every row is collapsed to one line; click it to see the whole request, response or expectation as JSON. Hover a row to
copy it. The panels list the oldest entry first and add new ones at the bottom.

### Log messages

The log groups the entries one request caused (received, matched or not, answered) under one correlation id, with a
coloured border; expand the group to see them all. The kinds, each in its own colour:

| Kind | Written when |
| --- | --- |
| `RECEIVED_REQUEST` | a request arrives |
| `EXPECTATION_MATCHED` | an expectation matches it |
| `EXPECTATION_NOT_MATCHED` | an expectation does not match it, with a **because** section |
| `EXPECTATION_RESPONSE` | the server answers from a matched expectation |
| `NO_MATCH_RESPONSE` | nothing matched, and the server answered `404` |
| `FORWARDED_REQUEST` | a request was forwarded, with the response that came back |
| `CREATED_EXPECTATION`, `REMOVED_EXPECTATION` | an expectation is added, or removed or used up |
| `VERIFICATION`, `VERIFICATION_FAILED` | a verification ran, or failed |
| `INFO`, `WARN`, `ERROR` | anything else the server logs |

Click a group's correlation id to copy it. The server keeps the newest `maxLogEntries` entries and drops older ones;
when it has dropped some, and metrics are on, the Dashboard and Traffic views say how many. A verification that fails
because entries it needed were dropped says so in its `VERIFICATION_FAILED` entry, with the limit to raise
([Configuration](configuration.md)).

### Active expectations

The expectations are listed in the order the server tries them: highest `priority` first, then the oldest. Hover one to
**edit** it in the Mocks view, **duplicate** it or **delete** it. **Select** turns on check boxes, to delete several at
once; the log and the recorded requests stay.

**Lint** lists the expectations that can never match, or will not match the way they read: one that an earlier
expectation always answers first (the finding names the winner), a path with no leading `/`, a `times` of `0`. Click
an expectation's id in a finding to open it in the Mocks view. When the dashboard creates or imports an expectation
and the server finds such a problem, a **Lint Warnings** badge opens the same list
([Troubleshooting matching](troubleshooting-matching.md)).

### Received requests

Every request the server received, whether it matched, was forwarded, or got the `404`, with the response it got.
DNS queries and binary messages are listed here too: a DNS query as `DNS api.example.com A` (the name and the record
type), a binary message as `BINARY` with its length and its first 16 bytes in hex, or `bytes redacted` with
`redactSecretsInLog` on. They appear only in this panel; the Traffic view lists HTTP requests.

### Proxied requests

Each request the server forwarded, as it was sent on, with the response the real service gave: the place to look when
the server sits in front of a real service ([Getting started proxying](proxy.md)).

## Find out why a request did not match

The request for item 7 above got a `404`. The dashboard has four ways to find out why:

- **The because section.** In **Log messages**, expand the `EXPECTATION_NOT_MATCHED` entry: it lists the fields that
  matched and the ones that did not (here, the path).
- **Explain.** Each request's group in the log has an **Explain** button: which expectation would answer the request
  now, why each one before it was passed over, and which lower-priority ones it hides.
- **Explain Unmatched Requests**, a title-bar tool: every request that got the `404`, each with the expectation closest
  to it and the fields that differ. **Preview Fix** shows the smallest change to that expectation that would make it
  match; **Apply Fix** makes the change, and only when you click it.
- **Matcher Test Playground**, a title-bar tool: try a request against an expectation you write there, and see whether
  it matches and why.

In the Traffic view, an unmatched request has the **Why Didn't This Match?** and **Generate Stub** buttons, the second
creating an expectation that would answer it. The server records the `404` of an unmatched request at log level `INFO`
or below; at `WARN`, `ERROR` or `OFF` the Traffic view shows such requests with no status and says so.
[Troubleshooting matching](troubleshooting-matching.md) has the REST API behind each.

## Keep the view readable

- **Filter.** The request filter (the filter icon, or `Ctrl+Shift+F`, `⌘⇧F` on macOS) narrows the Dashboard, Traffic and
  Trace views to requests with a method, a path, and header, query parameter or cookie values. The browser sends the
  filter over the WebSocket, and the server sends back only the matching entries.
- **Search.** Each panel has a search box that keeps the rows containing the text anywhere: a header, the path, the
  body.
- **Follow.** Each live panel's **Follow** chip keeps it scrolled to the newest entry. Scroll up and the panel stops
  following, so it holds still while you read; scroll back to the bottom, or click the chip, and it follows again.
  **Follow new entries** in the title bar sets every panel at once. Active expectations is a list, not a stream, and
  has no chip.
- **Clear.** The clear icon in the title bar clears the server's log, which removes the recorded and proxied requests
  too and keeps the expectations (the same as `PUT /mockserver/clear?type=log`); clears the expectations and keeps the
  log; or resets the server.
- **Theme.** The dashboard starts dark; the sun and moon icon switches it, and the browser remembers the choice.

The keyboard shortcuts (`?` lists them):

| Keys | Action |
| --- | --- |
| `Ctrl+K`, `⌘K` | go to the log messages' search box |
| `Ctrl+Shift+L`, `⌘⇧L` | clear the log and the recorded requests, after you confirm; the expectations stay |
| `Ctrl+Shift+F`, `⌘⇧F` | show or hide the request filter |
| `?` | list the shortcuts |

### Several investigations, or several servers

A **workspace** holds a view and the search terms of its panels. **New Workspace** in the title bar adds one, and a
tab bar appears to switch between them: double-click a tab to rename it, close it to remove the workspace. The theme
and the request filter are the same in every workspace.

A workspace can talk to another server: the server icon on its tab takes a host, a port, whether to use `https`, and a
base path when a proxy serves the server under one. The dashboard checks that the server answers before it saves, and
saves anyway if you want to point at one that is not running yet. Everything done in that workspace, the live view, a
deletion, a clear, goes to its server only. A breakpoint stays set on a server while any workspace points at it.

The other server is reached from another origin, so the browser asks it first. It answers a dashboard opened at
`localhost`, `127.0.0.1` or `[::1]` without any setting; a dashboard at any other address needs its origin in the other
server's `controlPlaneCorsAllowOrigin`. The calls also fail when that setting lists other origins and not this one,
when a proxy in front of the server drops its CORS headers, and when the dashboard is on `https` and the server on
`http`.

## How the live view works

- **One frame at a time.** After a change to the log or the expectations the server sends a new frame, at most one a
  second. When the browser has not yet read the last one (a slow network, large bodies), the server waits and then
  sends the newest state, rather than queuing frames.
- **The newest 100.** A frame carries the newest 100 entries of each panel. The Mocks view searches every expectation
  on the server, and says how many it shows of how many there are.
- **Long bodies are cut.** A body longer than 65,536 characters is shown cut to that length, with its full length and
  a **Load Full Body** button. Every action that sends, matches, copies or compares a request (Replay, Repeat, Copy as
  curl, Capture as Mock, Compare, Why Didn't This Match?, Generate Stub and the others) loads the full body first; if
  the request has been cleared meanwhile, it does nothing and says so. The LLM views load the bodies of LLM and MCP
  requests themselves, up to 4 MiB each. A search looks only at the part shown; the Traffic view says how many bodies
  are longer, and **Search Full Bodies** loads them. Long values inside an expectation are cut the same way, and
  editing loads the whole expectation from the server first, so an edit never saves a cut value. The server always
  keeps and serves the whole body.
- **A frame has a size limit**, about 16 million characters. When the newest requests would pass it, the dashboard
  shows the newest that fit and says older ones are not shown; log messages never take the room of requests. Filter
  the requests, or clear the log, to see older ones.
- **Reconnecting.** The connection's state is a chip in the title bar: *connected*, *connecting* or *disconnected*. A
  lost connection is retried after 3 seconds, then 6, 9 and 12, then every 15 seconds. After the second failed retry
  the page names the host and port it is trying, so a dashboard pointed at the wrong server shows it; after 8 seconds
  down, a **Connection lost** banner stays until the connection is back. What the panels show meanwhile may be out of
  date.

## The views

The navigation bar groups the views by what you are doing. Each section below says what a view does and where the
REST API, the configuration property, or the page behind it is.

| Group | Views |
| --- | --- |
| Mock | [Get Started](#get-started), [Mocks](#mocks), [Scenarios](#scenarios), [gRPC](#grpc), [Async](#async) |
| Observe | [Dashboard](#watch-a-test-run), [Traffic](#traffic), [Trace](#trace), [Metrics](#metrics) |
| Verify | [Verify](#verify), [Contract](#contract), [SLO](#slo), [Drift](#drift) |
| Resilience | [Chaos](#chaos), [Performance](#performance) |
| AI | [LLM Optimise](#llm-optimise), [MCP Health](#mcp-health), [Trace](#trace) |
| Inspect | [Breakpoints](#breakpoints), [Audit](#audit), [Library](#library), [Cluster](#cluster) |

Left of the views, the title bar shows the connection's chip and, when HTTP/3 is on, an `H3` chip with its UDP port
and open connections (`H3 :1080 (2)`, [HTTP/3](http3.md)). Right of them are the tools:

| Tool | What it does | More |
| --- | --- | --- |
| New Workspace | adds a [workspace](#several-investigations-or-several-servers) | |
| Keyboard Shortcuts | lists the [shortcuts](#keep-the-view-readable) | |
| Server Clock | freezes or moves the server's clock | [Clock control](clock-control.md) |
| Explain Unmatched Requests | the closest expectation for each unmatched request, with Preview Fix and Apply Fix | [Troubleshooting matching](troubleshooting-matching.md) |
| Matcher Test Playground | tries a request against an expectation | [Troubleshooting matching](troubleshooting-matching.md) |
| Server Configuration | reads and changes properties while the server runs; its **Server Info** tab lists the ports (and binds another), the version, a proxy set-up snippet for shells and PowerShell with the CA certificate to download, and every effective property grouped by where its value came from, unknown names included | [Configuration](configuration.md) |
| Operating mode | `SIMULATE`, `SPY` or `CAPTURE`: answer unmatched requests with `404`, or forward and record them | [Isolating a single service](isolating-single-service.md) |
| Follow New Entries | turns **Follow** on or off in every live panel | |

The **Tools** menu (the wrench icon) opens the dialogs that create mocks from a source, or compare:

| Tool | What it does | More |
| --- | --- | --- |
| Import OpenAPI, Import WSDL | expectations from an OpenAPI or Swagger specification, or a WSDL document | [OpenAPI and WSDL](openapi.md) |
| Import GraphQL Schema | expectations from a GraphQL schema; the path is `/graphql` unless you give one | [GraphQL](graphql.md) |
| Pact Contract | exports the expectations as a Pact contract, or verifies one | [Pact](pact.md) |
| Mock OIDC Provider | an OpenID Connect and OAuth 2 provider | [OAuth 2](oauth2.md) |
| Mock SAML Provider | a SAML 2.0 identity provider; a blank form gives a working one | [SAML](saml.md) |
| Mock SCIM Provider | a SCIM 2.0 provider on `/scim/v2/Users` and `/scim/v2/Groups`: its base path, UUID or counting ids, filter and PATCH checks, an optional bearer token | [SCIM](scim.md) |
| AsyncAPI Broker Mock | loads an AsyncAPI document into the broker mock, or makes HTTP expectations of its channels; **Verify Messages** checks the messages seen on a channel | [AsyncAPI](asyncapi.md) |
| Register CRUD Resource | a resource with create, read, update and delete | [CRUD data store](crud-data-store.md) |
| Mock File Store | files served from the server's file store | [File storage](file-storage.md) |
| Diff Two Requests | the fields in which two requests differ ([Compare two requests](#compare-two-requests)) | |
| Compare Against Baseline | the expectations added, removed and changed between a baseline array and a second array, or the server's own expectations when you give none, keyed by `METHOD path` | |

### Get Started

The first view: six cards, each opening the view for one job. **Mocking** opens [Mocks](#mocks) or the OpenAPI import;
**Debugging Proxy** opens [Traffic](#traffic); **Breakpoints**, **Chaos Testing**, **Performance Testing** and **LLM
Optimise** open their views. Below them, links lead to the views the cards do not name. When the server already has
expectations or recorded requests, a banner says how many, with **Open Dashboard**; the dashboard never leaves this
view by itself.

### Mocks

Creates and edits expectations with a form. **Quick mock** asks for a method, a path, a status, a content type and a
body; **Advanced** shows every field, and keeps what you typed when you switch. The status must be a whole number from
100 to 999 before the form registers anything. The view's **Scenarios** tab is the [Scenarios](#scenarios) view.

The **Expectation kind** picks the form:

| Kind | Mocks |
| --- | --- |
| **HTTP** | any HTTP response, forward or other action |
| **LLM Conversation** | a scripted conversation of several turns with an LLM provider ([LLM response mocking](llm-response-mocking.md)) |
| **gRPC** | a gRPC method: the matcher starts as `POST /package.Service/Method`, and the action is a response for a unary call or a stream of messages ([gRPC](grpc.md)) |
| **DNS** | a DNS answer: the name, the record type (`A`, `AAAA`, `CNAME`, `MX`, `SRV`, `TXT`, `PTR`) and class (`IN`, `CH`, `HS`, `ANY`), the response code (`NOERROR`, `FORMERR`, `SERVFAIL`, `NXDOMAIN`, `NOTIMP`, `REFUSED`) and the records ([DNS](dns.md)) |
| **MCP** | static responses offered to AI agents as MCP tools; the **MCP Tools** panel lists each tool's name, method and path, and description ([MCP tools](mcp-tools.md)) |
| **Import** | the [import](#import) form |

**HTTP, in four steps.** Pick an expectation from **Existing HTTP mocks** (searchable by path or id) to edit it, with a
before-and-after view of your change; **New / clear** empties the form.

1. **Match a request**: an id (filled in, it replaces the expectation with that id), method, path, headers, query
   parameters, cookies, path parameters, a body matcher, whether the body is base64 binary, HTTPS only, `priority`, and
   `times` (`0` for unlimited). A `!` before a value negates it: `!GET` matches every method but `GET`.
2. **Respond with**: a response, a forward, a forward with an override, a forward with a fallback, a class callback, a
   response template, an error, a WebSocket response, an SSE response, a binary response, a forward template or a forward
   class callback.
3. **Action details**: that action's fields.
4. **Review & register**: the expectation as code for the Java, Node, Python, Go, .NET, Ruby and Rust clients, JSON and
   `curl`. **Test Matcher** tries a sample request against it, **Try It** sends one, and **Register expectation**
   creates it.

Saving an edit changes only the fields you edited. Fields the form has no control for (a per-message delay,
`primary`) are listed under **Other fields** and saved as they are, unless you remove them; the code tabs carry them
too, and where a client has no setter for one, its tab names the field in a `NOTE` comment. WebSocket messages, frame
matchers, SSE events and gRPC stream messages are one row each, with buttons to move or remove a row; paste several
lines into an empty row to add a message for each (a pasted JSON value stays one message), or **Split** a row.

The code editors in the form take **Tab** to move to the next field, as any field does; `Ctrl+M` (`Ctrl+Shift+M` on
macOS) switches the editor to typing a tab character, and back.

**LLM Conversation, in three steps.** **Existing LLM scenarios** lists the conversations by name and number of turns,
to edit one in place.

1. **Conversation basics**: the provider, the path (`/v1/messages`), an optional model, and an optional isolation
   key: a header, query parameter or cookie whose value keeps concurrent sessions apart.
2. **Turns**: for each, an optional predicate (its index, text the message contains, the role, a tool result) and the
   answer (text, tool calls, stop reason, token usage, streamed or not).
3. **Review & register**: the conversation as Java, JSON or MCP, registered as a set of expectations.

**Template snippets.** With a response template as the action, **Insert snippet** offers expressions for the template
engine you picked (Velocity, Mustache, JavaScript), each with an example of its output: **Request Echoes** (the method,
the path, a header, a query parameter, the body), **Dynamic Data** (the date and time, a UUID, a random number, the
epoch time) and **Structure** (an `if`/`else`, a loop, a JSON object). This server has no JavaScript engine: a
JavaScript template fails when it runs ([Response templates](response-templates.md)).

**Test Template**, beside it on a response or forward template, renders the template against a sample request
without registering anything: pick one of the recent requests or write one as JSON (`GET /` to start). It shows
whether the result is a valid response (or request), the rendered result, and, for a failure, the message, the line and
column with a marker under it, and a hint; unresolved Velocity and Mustache variables are warnings with their line. The
server runs two tests at a time and says when it is busy; a template that runs too long is shown as **Timed Out**. A
template read from a file cannot be tested here.

#### Import

The same form as the [Library](#library)'s **Import** tab. It adds expectations, and keeps the ones already there:

| Source | What it creates | REST API |
| --- | --- | --- |
| Expectation JSON, pasted or from a URL | the expectations, exactly as exported | `PUT /mockserver/expectation` |
| OpenAPI 3, JSON or YAML, pasted or from a URL | one expectation per operation, with its example response; a document that breaks the OpenAPI rules lists its problems with their location, and one that yields no expectation is an error | `PUT /mockserver/openapi` |
| WSDL 1.1 | one expectation per SOAP operation, with an XML response template | `PUT /mockserver/wsdl` |
| HAR | one expectation per request and response in the archive | `PUT /mockserver/import?format=har` |
| Postman collection 2.x | one expectation per request, with its example response | `PUT /mockserver/import?format=postman` |

[Importing expectations](importing-expectations.md) covers each format.

### Scenarios

Shows the state machines that expectations bound to a scenario step through ([Stateful scenarios](stateful-scenarios.md)),
the same panel as the Mocks view's **Scenarios** tab. For each scenario: its current state (with refresh), controls to
set the state or trigger a transition, a diagram of the states it has been in, and a card listing its states with the
expectations bound to each, as `METHOD /path` and `state → newState`. **Edit** on an expectation opens it in the Mocks
view with its bindings; **Edit** on a scenario opens its expectation, or asks which when there are several.

### gRPC

Lists the gRPC services the loaded descriptors describe: each method with its input and output message types, its kind
(unary, server stream, client stream, bidirectional), and the service's health status (`SERVING`). Load descriptors in
the [Library](#library)'s **gRPC Descriptors** tab, with `PUT /mockserver/grpc/descriptors`, or from a directory set at
start-up ([gRPC](grpc.md)). The view refreshes by itself.

### Async

The state of the AsyncAPI broker mock ([AsyncAPI](asyncapi.md)), refreshed every few seconds. A chip says *no spec
loaded*, *spec loaded, no broker* or *broker connected*, another names the document and its AsyncAPI version. Below
them: each channel, whether it has a message schema and how many examples; the number of publishers, subscribers and
recorded messages; and the messages recorded from the broker, with channel, key, payload, whether it is valid against
the schema, and time, filtered by a search box. Load a document from the Tools menu or with `PUT /mockserver/asyncapi`;
messages appear once consumers are on in the broker configuration and messages are published.

### Traffic

Every captured HTTP request, mocked or forwarded, in a list on the left, and the selected one in full on the right.
Each row shows the kind of traffic (Anthropic, OpenAI, Gemini, Ollama, MCP or plain HTTP), method, path and status, and
for an LLM call the model and the token counts. **Enter** or **Space** opens a row; the arrow keys move between rows. An
unmatched request carries the `404`, an **unmatched** badge, and the buttons of
[Find out why a request did not match](#find-out-why-a-request-did-not-match).

**Select** turns on check boxes, to clear several requests from the log at once. A request is cleared by its shape, so an
identical request beside it goes too. **Compare** is the other mode; turning one on turns the other off.

**Promote to Mocks**, once something has been forwarded, turns the recorded traffic into active expectations: it
merges repeated exchanges, generalises values that change between calls, and redacts `Authorization`, API keys, cookies
and similar values, so no captured credential ends up in a mock. A method and a path narrow what it promotes.

The detail pane's tabs depend on the traffic:

| Traffic | Tabs |
| --- | --- |
| Anthropic, OpenAI, OpenAI Responses, Gemini, Ollama | **Messages** (system prompt, messages, tools), **Conversation** (a chat transcript, the user on the left, the assistant on the right, the system prompt as a banner, each tool call and result as its own bubble), **Scripted Turns** (each turn's predicate and answer, when a scripted conversation is active), **SSE Timeline** (each event of a streamed answer on its own row, then the whole message; a banner when the capture stopped at `maxStreamingCaptureBytes`), **Raw JSON** |
| MCP | **MCP** (the JSON-RPC method, id, params, and result or error), **Raw JSON** |
| other HTTP | **Raw JSON** |

An LLM call also gets a strip above the tabs with provider, model, input and output tokens, estimated cost and stop
reason, and a **Capture as mock** button that creates an expectation answering the next such request with the same
response.

#### Compare two requests

**Compare**, pick two requests (**Diff (2/2)**), then **Diff**: the dialog takes the two as JSON, editable, and lists
each field that differs with its two values and whether it was `ADDED`, `REMOVED` or `CHANGED`, or says they are
identical. The server computes the difference; the REST API takes the same two requests:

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

**Replay** in the detail pane sends the captured request again to where it went, and shows the response; **Replay
Again** repeats it. Use it to see whether a real service still answers as it did, or as the mock does. The server sends
it, through `PUT /mockserver/replay`, which takes the request and answers with the response it got. Replaying the
request for item 42 to this server itself:

```bash
curl -s -X PUT http://localhost:1080/mockserver/replay -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } }
}'
```

A replay goes where forwarding may go: with `forwardProxyBlockPrivateNetworks` on, a target on a loopback or private
address is refused with `403` and the reason, which the dialog shows. A body over 10 MiB, sent or received, is not
passed back; the error says so (the request was still sent).

**Repeat…** sends the request a number of times: **Iterations** (1 to 1000), **Concurrency** (1 to 20 at once) and
**Delay (ms)** between them. The dialog warns when the method is not `GET`, since repeating may change state or cost
money. A progress bar counts sent, succeeded and failed requests, **Cancel** stops, and **View Them** shows the new
requests in Traffic. Each one is a replay.

### Trace

Groups related requests to follow a flow end to end, LLM agent runs among them. The **Traces** tab draws one lane per
session of a scripted LLM conversation, named `<conversation> / <isolation value>` (`weather-agent / agent-A`), with a
chip per turn that opens the turn's conversation below the lane. Requests outside any session are in **Unscoped
requests**. **Compare** sets two runs side by side: their chains of tool calls, and their token use turn by turn.

### Metrics

Charts the server's metrics, with `metricsEnabled` on; without it, the view names the property and its environment
variable ([Observability](observability.md)):

- **All requests received** and **Throughput**: every request, the dashboard's own calls included (it refreshes every
  3 seconds), so they are not zero on an idle server. **Matched**, **Not matched** and **Forwarded** count only the
  requests expectations handled.
- **Request latency**: p50, p95 and p99.
- **HTTP Chaos Faults**: injected faults by kind, and the chaos now active.
- **Request activity** and **Actions executed** over time, **Expectations by type**, and **MCP tool calls** by tool.

The **JVM heap memory** and **Threads & GC** charts stay empty: the server has no JVM. Its process figures
(`process_resident_memory_bytes`, `process_cpu_seconds_total` and the others) are in `GET /mockserver/metrics`.

### Verify

Verifies the recorded requests without test code ([Verification](verification.md)). **Single request** takes a request
matcher and a count, **at least**, **at most**, **exactly** or **between**; **Ordered sequence** takes two or more
matchers that must have arrived in that order, with anything in between. A matcher has a method, a path, header lines
(`name: value`), query lines (`name=value`) and a body, which matches as text anywhere in the body, or as JSON that the
body contains; a blank field matches anything. The response's status can be one value or a range, `4XX` or `>= 400`.
The **Quick scope** box fills the fields from `method:`, `path:`, `host:` and `status:` terms (`status:>=400
status:<500` is `4XX`). A header or query line without its `:` or `=` is marked and stops the check, so a typo never
passes. A failure shows the count and the closest requests.

### Contract

Checks a service or recorded traffic against an OpenAPI document, given as a URL, a file path or inline YAML or JSON
([Contract testing](contract-testing.md)):

- **Live contract test**: a **Target base URL** and optionally one **operationId**; the server calls each operation and
  checks the status, headers and body against the document.
- **Validate recorded traffic**: the document only. The server checks every request and response it has recorded and
  calls nothing, and lists method, path, operation and errors with the totals. With nothing recorded, it asks you to
  record or proxy traffic first.

### SLO

Checks service-level objectives against recorded traffic, with `sloTrackingEnabled` on: a **Name**, a **Lookback** in
seconds, a minimum number of samples, optionally some **Upstream hosts**, and one or more objectives, each an
**Indicator** (a latency percentile in milliseconds, the error rate), a **Comparator** and a **Threshold**. **Verify
SLO** passes when every objective holds, and shows which held and which did not.

### Drift

Lists where a mock no longer matches the real service: when the server forwards a request that an expectation would
also answer, it compares the two responses and records each difference. A row has the expectation, the kind of drift
(status, a field added or removed, a field's type changed, a header added, removed or changed), the field, the expected
and actual values, a confidence and the time. Filter by expectation; **Clear** empties the list
([Drift detection](drift-detection.md)).

### Chaos

Faults for every request the server forwards to a host, not for one expectation, so that a dependency fails or slows
down for a while ([Chaos testing](chaos-testing.md)). The view has three sections, **HTTP Service Chaos**, **gRPC
Chaos** (health status and faults) and **TCP-Layer Chaos**, each with its own **Clear**.

Under **Register chaos for a host**, give the host and any of the faults below; a blank field is no fault. **Register**
sends them as one profile with `PUT /mockserver/serviceChaos`.

| Fields | Fault |
| --- | --- |
| **Error status**, **Error prob (0–1)**, **Retry-After** | answer with this status instead of forwarding, for this share of requests, with this `Retry-After` header |
| **Drop prob (0–1)** | close the connection without an answer, for this share of requests |
| **Latency ms** | wait this long before each answer |
| **Seed** | fix the random draws, so a run can be repeated |
| **Truncate body (0–1)** | keep only this leading share of the body |
| **Malformed body** | append broken JSON to the body |
| **Slow chunk bytes**, **Slow chunk delay ms** | send the body in chunks of this size, with this delay between them |
| **Quota name**, **Quota limit**, **Quota window ms**, **Quota error status** | a fixed-window rate limit: past the limit within the window, answer with the status (`429` unless set); profiles with the same name share one count |
| **Succeed first**, **Fail count** | let the first N requests through, fault the next M, then recover |
| **Outage after ms**, **Outage duration ms** | start the faults this long after the first request, and stop them after the duration |
| **Degradation ramp ms** | raise the error and drop shares from `0` to their values over this time |
| **GraphQL errors**, **Error message**, **Error code** | answer `200` with `{"data": null, "errors": [...]}`, the code under `errors[0].extensions.code` |
| **TTL ms** | remove the profile after this long, so a forgotten fault cannot break later tests |

**Active registrations** lists each host with its countdown. **Apply** on an edited profile replaces it whole (a field
you cleared is a fault removed; the time to live keeps running); the bin removes it. The Metrics view counts the
injected faults.

**Experiments** runs stages one after another, each a profile on a host for a time: 30 seconds of latency, then 30
seconds of errors. Name it, add stages (**Duration ms**, **Host**, error status and share, latency, drop share),
optionally **Loop**, and **Start Experiment**; the view shows the stage, its progress and the time elapsed, and **Stop**
ends it. **Save as Profile** keeps the experiment under its name, to start again with one click. **History** lists the
last 50 runs with their outcome. An experiment with SLO criteria (set through the REST API, not here) shows a pass or
fail verdict at the end, and stops at a breach with the status `halted_by_slo_breach`; the chaos auto-halt stops any
chaos after too many destructive faults, with `halted_by_auto_halt` ([Configuration](configuration.md)).

**Preemption Simulation** acts out a node drain or a Spot reclamation without stopping anything: the server turns away
new requests and lets those in flight finish, while the control plane keeps answering. The mode is `both` (`503` and an
HTTP/2 `GOAWAY`), `reject503` or `goaway`; **Drain ms** is how long requests in flight get; **TTL ms** ends the
simulation by itself. The view shows the state (`inactive`, `draining`, `drained`), the requests in flight and the drain
time left; **Clear Preemption** ends it ([Chaos testing on Kubernetes](chaos-kubernetes.md)).

### Performance

Builds, runs and watches load scenarios that the server sends to a target ([Load injection](load-injection.md)), once
`loadGenerationEnabled` is on; until then the view names that property.

- **Stages**, in order: **VU** holds or ramps a number of virtual users (`startVus` to `endVus`); **RATE** holds or
  ramps an arrival rate in iterations a second, with an optional `maxVus`; **PAUSE** sends nothing, to let the target
  recover. A ramp's curve is **LINEAR**, **QUADRATIC** or **EXPONENTIAL**, and every duration is in milliseconds.
- **The scenario**: the template engine for its paths and bodies, labels, an optional **Max requests**, and the
  **Steps** each virtual user sends per iteration (method, path, target host, port and scheme, a templated body and
  headers, a think time).
- **Load** registers the scenario; **Load & Run** registers and starts it.
- **Run & Monitor** shows the running scenario: its stage, its kind, the target (users or rate), time elapsed, requests
  sent, success and error rates, and p50, p95 and p99, refreshed from `GET /mockserver/loadScenario`; a chart of
  throughput and p95 latency, with `metricsEnabled` on. **Edit running** loads it back into the form, **Stop** stops it.
  After a run, a summary with its thresholds, and its report to download as JSON or JUnit XML.
- **Clear all**, and deleting a scenario, ask first: both stop a running scenario.

The REST API does the same: `PUT /mockserver/loadScenario`, `PUT /mockserver/loadScenario/start`,
`PUT /mockserver/loadScenario/stop`, and `DELETE /mockserver/loadScenario`, which stops and removes everything. With
`sloTrackingEnabled` on, a run also records SLO samples.

### LLM Optimise

Reads the LLM traffic the server has forwarded or recorded and ranks what would cut cost and latency, changing nothing
([AI optimisation](ai-optimisation.md)). A strip totals the estimated cost, input and output tokens, calls and latency,
for the **Session** chosen. **Detected Opportunities** are cards with a severity, an explanation and a recommendation:
the same system prompt sent again and again (a case for prompt caching), large unchanging context in every turn, tool
lookups that could be fixed answers, oversized tool results, the same call twice in a row, long outputs. **Copy
optimisation brief** copies them as Markdown; **Download bundle** saves the full JSON.

### MCP Health

How the MCP servers your proxied tools call are doing, from the MCP traffic the server has forwarded or recorded: one
row per server (by host), worst first, with its error rate (JSON-RPC errors and non-2xx answers), median, p95 and
maximum latency, and the method of its slowest call. A server over the slow threshold is flagged **slow**, one with any
failure **errors**. The view reads only the newest captured traffic, so it shows rates and percentiles, never a count
([MCP tools](mcp-tools.md)).

### Breakpoints

Pauses requests, responses and stream frames while they pass through the server, to look at them and decide what
happens next ([Interactive breakpoints](interactive-breakpoints.md)). Three tabs:

- **Matchers**: what to pause (method, path pattern, headers, query parameters, cookies, and a response status range
  such as 500 to 599, checked when the response is ready) and when (**Request**, **Response**, **Response stream
  frames**, **Inbound stream frames**). The scope box fills the form from `method:`, `path:`, `host:` and `status:`
  terms. A matcher with no request field would pause everything, so the dashboard asks first, unless a status range
  limits it to responses. The table lists each matcher with its id, pattern, status range, phases and owner. The REST
  API is `PUT /mockserver/breakpoint/matcher`.
- **Live Exchanges**: paused requests and responses, in full, to change or abort before they go on.
- **Live Streams**: paused frames of SSE, gRPC, WebSocket and GraphQL subscription streams, one row each, with its
  direction, stream id, position in the stream, the request's method and path, and the start of the frame.

For each paused item: **Continue** it unchanged, **Modify** its body, **Drop** it, **Inject** a new frame after it, or
**Close** the stream. An item nobody acts on goes on unchanged after `breakpointTimeoutMillis` (30 seconds); the
dashboard removes it and says so, and if your click came too late, says that it was not applied.

### Audit

The control plane's audit trail: who changed what, newest first. Each entry has the method, path, operation, source
address, principal, how the principal was established, and whether the call was allowed. It holds changes to
expectations, the configuration and the server's state, never the requests your code sends, and never headers or
bodies. The view does not refresh by itself: **Refresh** fetches the newest entries.

The trail is off unless the server starts with it on, and the view cannot turn it on or off, so that nobody who can
reach the control plane can turn it off before making a change:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

**Also record reads** (`controlPlaneAuditReads`, changeable while the server runs) records reads of the control plane
too; a read that was refused is always recorded.

### Library

Moves expectations and traffic in and out of the server, in five tabs.

**Import** is the [import](#import) form of the Mocks view.

**Export** downloads what the server holds: the recorded requests, the active expectations, the recorded expectations
or the log, in a format that fits it:

| Format | What you get | For |
| --- | --- | --- |
| `MockServer JSON` | expectations as the server writes them | importing again, without loss (`PUT /mockserver/expectation`) |
| `MockServer Java DSL` (expectations) | Java code that creates each expectation with the Java client | pasting into a test |
| HAR | each item as a request and response | browser developer tools, HAR viewers |
| OpenAPI 3 | one operation per method and path, the response body as its example | Swagger UI, Redoc, code generators |
| Postman collection 2.1 | each item as a request with its example response | Postman, Newman, Insomnia |
| Bruno collection (`.zip`) | a `.bru` file per request and a `bruno.json` | Bruno, unzipped and opened as a collection |
| Log entries (requests) | the log entries of each request and response | reading, debugging |
| cURL commands (requests) | one `curl` command per request | a shell, to send the traffic again |

OpenAPI, Postman and Bruno describe requests and example responses, so what they cannot hold (a negated value, a regex
body, a forward, template, callback, error or LLM action) is written as placeholder text. Export JSON when you need the
expectations back unchanged.

**Cassettes** manages cassette files: JSON files of expectations made from captured LLM and MCP traffic, with keys,
tokens and cookies redacted, to commit and load in tests that must not call the real API. **List** shows each file's
name, path, number of expectations, last use and origin (recorded or loaded); **Record** writes a new one, optionally
only of some paths and hosts, through the `record_llm_fixtures` MCP tool; **Load** loads one from a file on the server
through `load_expectations_from_file`; **Export** downloads the list as JSON.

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

**WASM Modules** uploads a module under a name and lists the modules, each with a delete button; a module becomes the
**WASM module** body matcher of the Mocks view. With `wasmEnabled` off, its default, the tab says how to turn it on and
looks again on **Refresh** ([WASM rules](wasm-rules.md)).

**gRPC Descriptors** uploads a compiled `FileDescriptorSet` (`.desc`, `.pb`, `.bin` or `.protoset`), then lists its
services and their methods with their message types and streaming kind. **Clear all** removes every descriptor.

### Cluster

The nodes that share this server's state: this node's id, the coordinator, and a table of the members with their role,
the local one marked. A server on its own shows one node; with a shared state backend, every member
([Persisting expectations](persisting-expectations.md)).

## Where to go next

| To | Read |
| --- | --- |
| do from test code what the dashboard does by hand | [Creating expectations](creating-expectations.md), [Verification](verification.md) |
| understand a request that did not match | [Troubleshooting matching](troubleshooting-matching.md) |
| put the server in front of a real service and watch the traffic | [Getting started proxying](proxy.md), [Record and replay](record-and-replay.md) |
| keep the dashboard to authorised users | [Control plane authorisation](control-plane-auth.md) |
| choose what the dashboard sends about its own use | [Dashboard privacy](dashboard-privacy.md) |
