# Inspecting agent traffic

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-traffic-inspection.md) · [中文](../i18n/zh/guide/ai-traffic-inspection.md) · [Español](../i18n/es/guide/ai-traffic-inspection.md)
<!-- languages:end -->

An AI coding agent or an agent you built talks to its model provider and its MCP servers over HTTPS, and you see none
of it: not the prompt it really sent, not the tools it offered, not the tokens it spent. Put the server between the
agent and the provider as an HTTPS proxy, and every exchange is recorded, streamed answers included, with no change to
the agent's code. You can then read the conversations in the dashboard, export them, and turn them into fixtures that
replay the provider in your tests.

```mermaid
sequenceDiagram
    accTitle: An agent's call to its provider through the server
    participant A as Agent
    participant M as mock-server
    participant P as api.anthropic.com
    A->>M: CONNECT api.anthropic.com:443
    Note over A,M: TLS with a certificate the server's CA signed
    A->>M: POST /v1/messages
    M->>P: POST /v1/messages
    P-->>M: streamed answer
    M-->>A: each event as it arrives
    Note over M: the exchange is recorded
```

The server decrypts the traffic it proxies by presenting, for each host, a certificate signed by its own certificate
authority (CA). The agent must trust that CA; the rest is setting the proxy.

## Start the server

Any server proxies, on the same port as its mocks. Start it with `--proxy-setup`, so that it makes a CA of its own for
this machine:

```sh
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.3.0 --proxy-setup
```

or, with the binary built from this repository ([Installation](installation.md#build-the-binary)):

```sh
target/release/mock-server run -p 1080 --proxy-setup
```

It is ready when its status answers:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

[Running the server](running.md) covers the other ways to run it, in Kubernetes and from tests among them.

## Trust its certificate authority

Ask the server for its CA and the settings that use it. As plain text, ready to paste:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration -H 'Accept: text/plain'
```

```text
MockServer proxy setup
======================
CA certificate: /work/mockserver-ca.pem
HTTPS proxy:    http://localhost:1080

export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem

Note: containerised clients must replace "localhost" with a host reachable from the container (e.g. host.docker.internal).
```

Here the server runs in `/work`: it writes the CA to `mockserver-ca.pem` in its working directory at start-up, logs
where, and prints the same block. As JSON, the endpoint gives `caCertificatePath`, `caCertificatePem` (the certificate itself), `httpsProxy`,
`environmentVariables` (for `unix` and `powershell`), `usingDefaultCa` and a `warning` while the default CA is in use.
From a container, take the certificate from the JSON, since the image has no shell to copy the file with:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

> [!CAUTION]
> Without `--proxy-setup`, the server uses a default CA whose private key is public. Anyone who can reach the proxy
> could then impersonate any HTTPS site to a client that trusts that CA. Use the default CA only on your own machine,
> with the port closed to others; `usingDefaultCa` says which CA is in use. [TLS](tls.md) covers the CA, and adding it to
> trust stores, in full.

## Route your agent through it

There are two ways in:

- **Through the proxy.** `HTTPS_PROXY` and the CA, set in the agent's environment. It works for any agent with no code
  change, and the calls still reach the real provider, so you record real traffic.
- **By the base URL.** Where the SDK lets you set its base URL, point it at `http://localhost:1080`. Plain HTTP to the
  server, no CA needed. The server answers in the provider's place: from mocks ([LLM response mocking](llm-response-mocking.md)),
  or by forwarding to the provider with a forward expectation.

### Claude Code and OpenCode

Both are Node.js programs: they follow `HTTPS_PROXY`, and `NODE_EXTRA_CA_CERTS` adds the CA to the ones Node.js
already trusts. With the path the server printed:

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
claude        # or: opencode
```

Every call to `api.anthropic.com` (or the provider OpenCode uses), and to MCP servers over HTTP, now goes through the
server. Streamed answers are passed on event by event, so the agent stays as responsive as before. Put the two exports
in your shell profile to keep them.

### Python SDKs, LangChain and LangGraph

The Anthropic and OpenAI Python SDKs use `httpx`, which follows `HTTPS_PROXY` and `SSL_CERT_FILE`; `requests` reads
`REQUESTS_CA_BUNDLE`:

```sh
export HTTPS_PROXY=http://localhost:1080
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem
```

LangChain, LangGraph and other Python frameworks use those SDKs underneath, so the environment is enough. A client you
build yourself takes the proxy and the CA directly:

```python
import anthropic
import httpx

client = anthropic.Anthropic(
    http_client=httpx.Client(proxy="http://localhost:1080", verify="/work/mockserver-ca.pem"),
)
```

`openai.OpenAI(http_client=httpx.Client(...))` takes the same client.

### LlamaIndex

LlamaIndex takes its model from `Settings`. Give it one whose base URL is the server:

```python
from llama_index.core import Settings
from llama_index.llms.openai import OpenAI

Settings.llm = OpenAI(model="gpt-4o", api_base="http://localhost:1080/v1", api_key="sk-test")
```

or set `OPENAI_BASE_URL=http://localhost:1080/v1` before the process starts. For Anthropic's models
(`llama_index.llms.anthropic`), the base is `http://localhost:1080`. A mocked provider does not check the key.

### OpenAI Agents SDK

`set_default_openai_client` replaces the client every agent uses:

```python
from openai import AsyncOpenAI
from agents import Agent, Runner, set_default_openai_client

set_default_openai_client(AsyncOpenAI(base_url="http://localhost:1080/v1", api_key="sk-test"))

agent = Agent(name="stock-assistant", instructions="Answer in one sentence.", model="gpt-4o")
result = await Runner.run(agent, "How many of item 42 are in stock?")
```

`OPENAI_BASE_URL` works here too, through the `openai` library underneath.

### MCP servers

An MCP server reached over HTTP or Streamable HTTP is recorded like any other HTTPS call. One over **stdio** cannot
be: it talks to the agent through the pipes of a local process, with no network traffic to intercept. To see MCP
traffic, use a server that speaks HTTP.

## Read the conversations

The dashboard, at `http://localhost:1080/mockserver/dashboard`, shows what was recorded ([Dashboard](dashboard.md)):

- **Traffic** lists every request with its response, mocked or forwarded. Select one to open its details. For a call to
  a model, a strip above the details shows the provider, the model, the input and output tokens, the estimated cost
  and the stop reason.
- The details depend on what the call was:

  | Call | Tabs |
  | --- | --- |
  | Anthropic, OpenAI (Chat Completions and Responses), Gemini or Ollama | **Messages** (system prompt, messages, tools), **Conversation**, **SSE Timeline** for a streamed answer, **Scripted Turns** while conversation expectations are active, **Raw JSON** |
  | MCP (JSON with a `jsonrpc` field) | **MCP** (method, id, parameters, result or error), **Raw JSON** |
  | anything else | **Raw JSON** |

- **Conversation** shows the exchange as a chat: the system prompt as a banner, your messages on the left, the
  model's on the right, each tool call and tool result in its own labelled bubble.
- **SSE Timeline** lists each event of a streamed answer with the time since the first, which shows where a stream
  stalled, and the message they add up to.
- **Sessions** groups the calls of conversations isolated by session into lanes, one per session (`stock-agent / agent-A`),
  a chip per turn. Calls of no session collect under **Unscoped requests**. Lanes need conversation expectations with
  an isolation key ([`create_llm_conversation`](mcp-tools.md#create_llm_conversation)).
- **Library**, then **Export**, downloads the recorded requests or the expectations as the server's JSON, HAR, OpenAPI 3,
  a Postman 2.1 collection or a Bruno collection.

[Agent optimisation](ai-optimisation.md) reads the same recordings for cost and design problems, and exports them as
evaluation and fine-tuning datasets.

## Export the traffic

The retrieve endpoint gives the recorded exchanges in the same formats, for tools and scripts:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o traffic.har
```

| `format` | What you get |
| --- | --- |
| `JSON` (the default) | the exchanges as the server stores them, to reload or process with `jq` |
| `HAR` | an HTTP Archive, for browser developer tools and HAR viewers |
| `OPENAPI` | an OpenAPI 3 document inferred from the traffic |
| `POSTMAN` | a Postman 2.1 collection, each request an item with its response as an example |
| `BRUNO` | a zip of a Bruno collection: `.bru` files and `bruno.json` |

The case of `format` does not matter, and `type=ACTIVE_EXPECTATIONS` exports the expectations in the same formats.
Streamed answers appear as readable text in every format. A request matcher in the body narrows the export, here to
the calls to one host:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{"headers": {"Host": ["api.anthropic.com"]}}'
```

## Run it without a person

In CI, or on a remote machine, the same capture runs as a script: start the server, wait for it, run the agent once
through the proxy, collect the traffic, and stop the server, even when a step fails. This one runs OpenCode headless;
any agent with a non-interactive mode fits in its place.

```sh nocheck
#!/usr/bin/env bash
# capture.sh: run an agent through mock-server and keep what it sent.
# Usage: ./capture.sh "Which files in this repository define HTTP handlers?"
set -euo pipefail

PROMPT="${1:-Summarise the files in this directory.}"
OUT="${OUT:-./capture}"
PORT="${PORT:-1080}"
SERVER="${SERVER:-mock-server}"
mkdir -p "$OUT"

PID=""
stop() {
  if [ -n "$PID" ]; then
    curl -sf -X PUT "http://localhost:$PORT/mockserver/stop" >/dev/null 2>&1 || kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
}
trap stop EXIT

# A CA of this machine's own; the recordings also go to an NDJSON file as they happen.
"$SERVER" run -p "$PORT" --proxy-setup -l WARN \
  -Dmockserver.persistRecordedRequestsToDisk=true \
  -Dmockserver.persistedRecordedRequestsPath="$OUT/recordedRequests.ndjson" \
  -Dmockserver.maxEventLogSizeInBytes=268435456 \
  -Dmockserver.maxSocketTimeoutInMillis=300000 \
  -Dmockserver.forwardProxyHttp2Upgrade=true \
  -Dmockserver.redactSecretsInLog=true \
  > "$OUT/server.log" 2>&1 &
PID=$!

until curl -sf -X PUT "http://localhost:$PORT/mockserver/status" >/dev/null; do sleep 1; done

curl -sf "http://localhost:$PORT/mockserver/proxyConfiguration" | jq -r .caCertificatePem > "$OUT/mock-server-ca.pem"

# A failed run still leaves its traffic to collect.
HTTPS_PROXY="http://localhost:$PORT" HTTP_PROXY="http://localhost:$PORT" NODE_USE_ENV_PROXY=1 \
NODE_EXTRA_CA_CERTS="$OUT/mock-server-ca.pem" SSL_CERT_FILE="$OUT/mock-server-ca.pem" \
  opencode run "$PROMPT" || echo "the agent failed; collecting what it sent"

curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON" -o "$OUT/capture.json"
curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o "$OUT/capture.har"
ls -l "$OUT"
```

It needs the agent, its provider's key, and the network, which the example check has none of. What it leaves in
`capture/`:

| File | Written | What it is for |
| --- | --- | --- |
| `recordedRequests.ndjson` | as each exchange ends, one JSON object per line | the record that survives a crash, a full log, or a failed export; process it with `jq` |
| `capture.json` | at the end | reloading, `jq`, fixtures |
| `capture.har` | at the end | browser developer tools and HAR viewers |
| `server.log` | throughout, warnings and errors | why the server or a forward failed |
| `mock-server-ca.pem` | at the start | the CA the run trusted |

The settings in the script keep long runs whole: a log of 256 MB, a five-minute socket timeout for slow answers, HTTP/2
to providers that offer it, and credentials masked in the log.

### Load an archive back

The NDJSON archive holds every recorded exchange, mocked or forwarded, even after the in-memory log has dropped old
ones (`maxLogEntries`, `maxEventLogSizeInBytes`) or the server restarted
([persisting recorded requests](configuration.md#persist-recorded-requests-to-disk-ndjson)). Import it, and the
exchanges can be retrieved again as if just recorded:

```sh nocheck
# the archive this server writes to (persistedRecordedRequestsPath)
curl -X PUT "http://localhost:1080/mockserver/import?format=recording&source=disk"

# or an archive file of your own
curl -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @capture/recordedRequests.ndjson
```

These need a server writing an archive, which the example check does not start. Each import answers `201` with the
exchanges it loaded. Loaded exchanges are not written to the archive again, so importing a file twice does not grow it.
Secrets are masked on import; `&redactSensitiveData=false` keeps the values.

### On a remote machine

Run the script on the remote host, over SSH or as a CI step, and copy `capture/` back afterwards. To look while it
runs, reach the server through an SSH tunnel, `ssh -L 1080:localhost:1080 user@build-host`, and use the dashboard or
the retrieve calls from your machine.

> [!CAUTION]
> Never open the server's port to a network you do not control: whoever reaches it can read the recorded traffic,
> change the mocks, and proxy through it. Keep it on `localhost` or a private interface, and always use `--proxy-setup`
> on a shared host. [Proxying configuration](configuration.md#proxying-configuration) lists the related settings.

## Streamed answers

Model APIs stream their answers as server-sent events. The server passes each event to the agent the moment it
arrives, and keeps up to 256 KB of the stream in the recording. A longer stream is recorded cut short, marked with the
header `x-mockserver-stream-truncated: true`; the agent still receives all of it.

The recording also keeps when each chunk arrived and how many bytes it carried, in the log-only headers
`x-mockserver-chunk-delays-ms` and `x-mockserver-chunk-sizes-bytes`; they never reach a client and are left out of
fixtures. A fixture replays each event when the chunk that completed it arrived: events that came together replay
together, and an event that came in pieces waits for its last piece. Trailers that end a chunked or HTTP/2 stream are
passed on to the agent and recorded as the response's trailers; they are sent after the log-only headers. A stream
without a `charset` is read as UTF-8, and one in a content coding the server cannot decode is recorded and replayed as
its raw bytes.

A response is streamed through when its `Content-Type` is `text/event-stream`, `application/vnd.amazon.eventstream`
(Bedrock) or `application/x-ndjson` (Ollama). When the provider sends none of these, the request decides: an
`Accept: text/event-stream` header, `"stream": true` in its body, or a Gemini `:streamGenerateContent` call. This holds
for every proxied response from any host, and whether the agent speaks HTTP/1.1 or HTTP/2 to the server, through
`HTTPS_PROXY` or SOCKS. Other responses, chunked or not, are collected whole as usual.

| Property | Default | Meaning |
| --- | --- | --- |
| [`streamingResponsesEnabled`](configuration.md#streaming-responses-enabled) | `true` | pass streams on event by event |
| [`maxStreamingCaptureBytes`](configuration.md#maximum-streaming-response-body-capture) | `262144` | how much of a stream is recorded |
| [`streamIdleTimeoutSeconds`](configuration.md#streaming-response-idle-timeout) | `60` | how long a stream may pause between events |
| [`forwardProxyHttp2Upgrade`](configuration.md#upgrade-forwarded-requests-to-http2) | `false` | speak HTTP/2 to providers that offer it |

## Record once, replay in tests

A recorded conversation makes a test fixture: the provider's answers, replayed by the server, with no key, no network,
no cost and the same answer every time.

1. **Record.** Run the agent through the server, as above, against the real provider.
2. **Save.** Ask your assistant to save it, or call [`record_llm_fixtures`](mcp-tools.md#record_llm_fixtures) yourself.
   The fixture is a JSON array of expectations. Streamed answers become streamed responses that replay event by event,
   50 ms apart; a stream that was recorded cut short becomes a plain response, with a warning header.

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "requestPath": "/v1/messages" }
   ```

   `host` narrows it to one provider, `redactBodyFields` masks more body fields. The file must be inside the server's
   working directory or its temporary directory.
3. **Review and commit.** Look at the file before you commit it (below).
4. **Replay.** Start the server for the tests with the fixture loaded:

   ```sh
   target/release/mock-server run -p 1080 --init ./fixtures/stock-agent.json
   ```

   (`initializationJsonPath` is the property, `--init` its flag), or load it into a running server with
   [`load_expectations_from_file`](mcp-tools.md#load_expectations_from_file):

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "strict": true, "normalizeRequestBodyFields": ["metadata"] }
   ```

   With `strict`, a request no recorded exchange matches gets `599` and a message naming the path, instead of falling
   through to the real provider or a `404`, so a test that asks something new fails loudly.
   `normalizeRequestBodyFields` drops fields that change on every run (a timestamp, a request id) from the recorded
   bodies; the rest of each body then matches whatever else the request carries.

**What is masked.** The values of `Authorization`, `x-api-key`, `api-key`, `Cookie`, `Set-Cookie` and
`Proxy-Authorization` become `***REDACTED***` in requests and responses. Bodies are kept as they were, except the fields
you name in `redactBodyFields` or [`fixtureBodyRedactFields`](configuration.md).

> [!WARNING]
> A fixture keeps whatever the bodies held. If your application sends a credential in a body (a login payload, an
> OAuth token answer), it is in the fixture unless you named its field. Read the file before you commit it.

Each recorded request is matched as it was recorded, its headers included, with secret values as `***REDACTED***`.
Where the tests send other headers than the recording did (a real key, another `Host`), remove those headers from
the fixture's `httpRequest`, or keep only `method`, `path` and `body`.

When the provider changes the shape of its answers, a fixture goes stale. [`detect_llm_drift`](mcp-tools.md#detect_llm_drift)
replays a fixture against the live provider and reports the fields that appeared, disappeared or changed type; it calls
the provider, so run it on a schedule rather than on every commit.

## Generate a stub for a request

When a request matched nothing, `PUT /mockserver/generateExpectation` suggests an expectation for it. Without an LLM
configured, the suggestion comes from the request's shape: a status fitting the method, and a small JSON body:

<!-- example-env: OPENAI_API_KEY= ANTHROPIC_API_KEY= GEMINI_API_KEY= OLLAMA_HOST= -->

```bash
curl -s -X PUT http://localhost:1080/mockserver/generateExpectation -d '{
  "request": { "method": "POST", "path": "/inventory/42/reservations" },
  "preview": true
}' | jq '{confidence, explanation, response: .suggestions[0].httpResponse}'
```

```json
{
  "confidence": 0.5,
  "explanation": "Generated from request pattern (no LLM backend configured)",
  "response": {
    "statusCode": 201,
    "body": {
      "type": "STRING",
      "string": "{\"status\":\"ok\"}",
      "rawBytes": "eyJzdGF0dXMiOiJvayJ9",
      "contentType": "application/json; charset=utf-8"
    }
  }
}
```

| Field | Meaning | Default |
| --- | --- | --- |
| `request` | the request to suggest an expectation for | required |
| `preview` | only suggest; `false` adds the suggestion as an expectation | `true` |
| `limit` | how many suggestions, at most `5` | `1` |

With an LLM configured, through `llmProvider` and `llmApiKey`, or a provider's key in the environment
(`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `OLLAMA_HOST`), the server asks that model instead, giving
it the existing expectations as examples of the API's style. That call goes to the provider and costs money. The
prompt it sends is masked first, always and whatever `redactSecretsInLog` says: secret headers, query parameters and
configured body fields, JWT-shaped tokens, credentials in URLs, and `key=value` pairs. The request, the log and the
suggestion itself are left as they are.

## Compare two requests

`PUT /mockserver/diff` compares two requests field by field: what a test sent yesterday and today, or what the
expectation wanted and what arrived.

```bash
curl -s -X PUT http://localhost:1080/mockserver/diff -d '{
  "expected": { "method": "GET", "path": "/inventory/42", "headers": { "Accept": ["application/json"] } },
  "actual": { "method": "GET", "path": "/inventory/42/", "headers": { "Accept": ["text/html"] } }
}'
```

```json
{
  "diffCount" : 2,
  "identical" : false,
  "diffs" : [ {
    "actualValue" : "/inventory/42/",
    "diffType" : "CHANGED",
    "expectedValue" : "/inventory/42",
    "field" : "path"
  }, {
    "actualValue" : "text/html",
    "diffType" : "CHANGED",
    "expectedValue" : "application/json",
    "field" : "header.accept"
  } ]
}
```

Each difference is `ADDED` (only in `actual`), `REMOVED` (only in `expected`) or `CHANGED`; fields that agree are
left out. Method, path, query parameters, headers, cookies and the body are compared.
