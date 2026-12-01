# Inspect AI agent traffic (LLM and MCP proxy)

When you use an AI coding agent such as Claude Code or OpenCode, or an AI library such as LangChain or LangGraph, you
often have no visibility into the HTTPS traffic it sends to LLM APIs (Anthropic, OpenAI, etc.) and MCP servers.
Running mock-server as an HTTPS proxy gives you a complete record of every request and response — including model
selection, token counts, tool calls, and streamed completions — with no changes to application code.

Because the server performs TLS man-in-the-middle (MITM) interception, it can decrypt and log HTTPS traffic while
forwarding it transparently. Streaming responses (Server-Sent Events used by LLM APIs) are relayed incrementally so the
agent remains fully responsive — there is no buffering delay.

> [!NOTE]
> **Running unattended — in CI or on a remote build agent?** Jump straight to
> [Headless and scripted capture](#headless-and-scripted-capture-ci--remote-machine) for a complete, copy-paste script
> that starts the server, runs your AI tool through the proxy in headless mode, retrieves the captured traffic, and
> shuts everything down — with no one at the keyboard. The walkthrough below explains each step interactively first.

## How it works

1. [Start the server as a proxy](#1-start-the-server-as-a-proxy) on a local port
2. [Trust the server's CA certificate](#2-trust-the-servers-ca-certificate) so TLS connections succeed
3. [Configure your AI tool, SDK, or framework](#3-configure-your-ai-tool-sdk-or-framework) to send traffic through the
   proxy
4. [View the captured traffic](#4-view-the-captured-traffic) in the dashboard or through the retrieve API

![AI traffic inspection flow: proxy the AI tool's call, record the traffic, then inspect and export it from the dashboard or retrieve API](../../site/src/assets/upstream/mockserver_ai_traffic_inspection.png)

## 1. Start the server as a proxy

Any mock-server acts as a transparent HTTPS proxy — no special mode is required. Every way of running it starts a
server that mocks and proxies HTTP and HTTPS on one port (default `1080`); the fastest is the image:

```sh
docker run -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

or, built from this repository ([Installation](installation.md#build-the-binary)), the binary itself:

```sh
target/release/mock-server run -p 1080
```

> [!WARNING]
> **Not in this server.** MockServer's other one-line starts, `npx -p mockserver-node mockserver run` and
> `brew install mockserver`, download and run Java MockServer, not this server; neither has a package of
> mock-server.

Confirm it is up (the status endpoint returns `200` once the server is ready):

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

The server supports several usage patterns.

### Ways to run it

mock-server can be run ([Running the server](running.md) covers each way):

- as a **container**, in any environment with Docker ([Installation](installation.md#run-the-image));
- through **its Helm chart**, `oci://quay.io/oxidestack/charts/mock-server`, in any Kubernetes cluster; MockServer's
  own chart runs this image too ([Helm and Kubernetes](kubernetes.md));
- from the **command line**, as a stand-alone process, the binary above;
- as a throwaway **Testcontainers** container, started and stopped by your test run, with MockServer's
  Testcontainers module ([Testcontainers](testcontainers.md));
- **from Java tests through MockServer's own API**: `ClientAndServer`, the JUnit 4 `@Rule`, the JUnit 5
  `@ExtendWith` extension and the Spring `@MockServerTest` listener, with the
  [Java launcher](../java-launcher.md) in place of `mockserver-netty`: the same classes, starting this server as a
  process;
- as a shared, **centralised deployment** used by several teams or pipelines.

> [!WARNING]
> **Not in this server.** MockServer also runs in-process without an HTTP server (requests passed as Java method
> calls, for example in AWS Lambda), as a Maven plugin, as a Node.js module or Grunt plugin (`mockserver-node`), as a
> deployable WAR, and as the binary bundle its Node, Python, Ruby, Go, .NET and Rust clients can download. Each of
> those starts Java MockServer. Against this server, use the image or the binary, and the clients only as clients.

Every way above serves the control plane and the data plane on the one port, over HTTP, HTTPS or SOCKS.

**Keeping tests fast:** for the patterns that keep test suites quick — one container per suite with `reset()` between
tests, container reuse, memory limits — see *Fast tests*.

### Where to get it

- the **container image**, `quay.io/oxidestack/mock-server`, mirrored to `ghcr.io/oxidestack/mock-server`
  ([Installation](installation.md#run-the-image));
- the **source**, which builds the binary ([Installation](installation.md#build-the-binary));
- the **Helm chart**, published with each release, and mirrored to ghcr.io ([Helm and Kubernetes](kubernetes.md));
- the **Java launcher**, built from this repository (`make java-launcher`); it is not published yet.

The quickest option for local use:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

For a shared or persistent setup, add `--proxy-setup` to generate a unique, secure CA whose private key never leaves
your machine:

```sh
target/release/mock-server -serverPort 1080 --proxy-setup
```

Once started, the server listens on port 1080. Any HTTPS request sent through it will be intercepted, logged, and
forwarded to the real destination.

## 2. Trust the server's CA certificate

The server intercepts TLS by dynamically generating certificates for each upstream hostname, signed by its own
Certificate Authority (CA). Your AI tool must trust this CA, otherwise TLS handshakes will fail.

**The CA certificate is always accessible through the endpoint below.** The server also writes it to
`./mockserver-ca.pem` (in its working directory) at startup, logs the absolute path, and prints a ready-to-paste
"Proxy setup" block.

Fetch the CA path and copy-paste exports at any time from the running server:

```bash
# Plain copy-paste text block (CA path + env var exports):
curl http://localhost:1080/mockserver/proxyConfiguration -H "Accept: text/plain"

# Structured JSON (CA PEM, paths, env var strings, security status):
curl http://localhost:1080/mockserver/proxyConfiguration
```

The JSON holds `caCertificatePath`, `caCertificatePem`, `environmentVariables`, `httpsProxy`, `usingDefaultCa` and
`warning`. See *HTTPS and TLS* for full details on adding the CA to operating systems, JVMs, and HTTP clients.

> [!CAUTION]
> **Security warning: the default CA private key is published** (in MockServer's repository, and so in this server).
> Anyone on the network can impersonate any HTTPS host to a client that trusts this CA. The default CA is safe only for
> isolated local development where no other party can reach the proxy port.
>
> For any shared, persistent, or team-facing setup, start the server with `--proxy-setup` to generate a unique, local
> CA whose private key never leaves the machine:
>
> ```sh
> target/release/mock-server -serverPort 1080 --proxy-setup
> ```
>
> Or with Docker, reading the CA from the endpoint above (the image has no shell to copy it with):
>
> ```sh
> docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1 --proxy-setup
> curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mockserver-ca.pem
> ```
>
> `usingDefaultCa` in the endpoint's JSON says whether you are using the default public CA or a unique generated one.

## 3. Configure your AI tool, SDK, or framework

There are two ways to route AI traffic through the server. The **transparent HTTPS proxy** (method A) observes and
forwards real traffic to the actual provider — and can also intercept requests with mock expectations when needed. A
**base-URL override** (method B) redirects all SDK calls directly to the server instead of the real provider, which is
typically used to mock LLM responses in tests rather than observe live traffic.

### Method A — transparent HTTPS proxy

Works for any tool with no code change: route outbound traffic through the server using `HTTPS_PROXY` and trust the CA
certificate from step 2. After starting the server, copy the proxy setup block from the startup log — or fetch it on
demand from any running instance:

```bash
curl http://localhost:1080/mockserver/proxyConfiguration -H "Accept: text/plain"
```

The output contains ready-to-paste exports. The CA path in those exports points to the file the server already wrote to
disk. Example (Unix):

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem   # Node.js tools (Claude Code, OpenCode)
export SSL_CERT_FILE=/path/to/mockserver-ca.pem          # Python tools (LangChain, httpx)
export REQUESTS_CA_BUNDLE=/path/to/mockserver-ca.pem     # Python requests library
```

Select your tool for specific instructions:

### Claude Code

Claude Code is a Node.js process. It honours `HTTPS_PROXY` for outbound traffic and `NODE_EXTRA_CA_CERTS` to extend
the Node.js CA trust store without replacing it.

Copy the path from the startup log (or from
`curl http://localhost:1080/mockserver/proxyConfiguration -H "Accept: text/plain"`) and substitute it below:

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem
```

Start Claude Code in a terminal where these variables are set:

```sh
claude
```

All HTTPS calls to `api.anthropic.com` and any MCP servers using the HTTP or streamable-HTTP transport will now flow
through the server. Streaming completions are relayed incrementally — Claude Code remains fully responsive.

To make the configuration persistent for a shell session, add the exports to your shell profile (`~/.zshrc`,
`~/.bashrc`, etc.).

### OpenCode

OpenCode is also a Node.js process and uses the same standard variables:

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem
```

Copy the exact path from the server's startup log or from `GET /mockserver/proxyConfiguration`.

Start OpenCode in a terminal where these variables are set:

```sh
opencode
```

Alternatively, set them in your OpenCode launch configuration or shell profile to apply them globally.

### LangChain / LangGraph / Python AI SDKs

Python's `httpx` and `requests` libraries (used by the Anthropic and OpenAI Python SDKs) honour `HTTPS_PROXY`,
`SSL_CERT_FILE`, and `REQUESTS_CA_BUNDLE`:

```sh
export HTTPS_PROXY=http://localhost:1080
export SSL_CERT_FILE=/path/to/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/path/to/mockserver-ca.pem
```

Copy the exact path from the server's startup log or from `GET /mockserver/proxyConfiguration`.

If you instantiate an `httpx` client directly, pass the proxy and CA bundle explicitly:

```python
import anthropic
import httpx

client = anthropic.Anthropic(
    http_client=httpx.Client(
        proxy="http://localhost:1080",
        verify="/path/to/mockserver-ca.pem",
    )
)
```

For the OpenAI Python SDK:

```python
import openai
import httpx

client = openai.OpenAI(
    http_client=httpx.Client(
        proxy="http://localhost:1080",
        verify="/path/to/mockserver-ca.pem",
    )
)
```

LangChain and LangGraph applications use whatever HTTP client the underlying SDK uses, so setting `HTTPS_PROXY` and
`SSL_CERT_FILE` at the process level is normally sufficient. The same applies to any other Python AI framework or SDK.

### Method B — base-URL override

When an SDK or framework exposes a base URL setting, point it directly at `http://localhost:1080` — plain HTTP to
localhost, so no CA trust setup is required. This redirects all calls to the server instead of the real provider; it
is typically used to mock LLM responses in tests using the LLM mock builder (*LLM response mocking*).

### LlamaIndex

LlamaIndex uses a global `Settings` object. Override its `llm` attribute with a model client whose base URL points at
the server:

```python
from llama_index.core import Settings
from llama_index.llms.openai import OpenAI

# Route every LLM call through mock-server instead of calling the provider directly.
Settings.llm = OpenAI(
    model="gpt-4o",
    api_base="http://localhost:1080/v1",
    api_key="sk-placeholder",  # the server does not validate the key
)

# Any LlamaIndex query or agent call now goes through mock-server.
# Set up your expectations before running the query:
#
#   from your_test import mockserver_client
#   mockserver_client.llm_mock("/v1/chat/completions") \
#       .with_provider("OPENAI") \
#       .responding_with(completion().with_text("The answer is 42.")) \
#       .apply()
#
#   response = index.query("What is the answer?")
```

Alternatively, set the `OPENAI_BASE_URL` environment variable before your process starts; LlamaIndex's OpenAI
integration picks it up automatically:

```sh
OPENAI_BASE_URL=http://localhost:1080/v1 pytest tests/
```

For Anthropic models (`llama_index.llms.anthropic`), set `api_base="http://localhost:1080"` and use
`Provider.ANTHROPIC` in your LLM mock builder expectation.

### OpenAI Agents SDK

The [OpenAI Agents SDK](https://github.com/openai/openai-agents-python) (`openai-agents` package) exposes
`set_default_openai_client` to replace the underlying `AsyncOpenAI` instance used by all agents. Point that client at
the server:

```python
import asyncio
from openai import AsyncOpenAI
from agents import set_default_openai_client, Agent, Runner

# Replace the default OpenAI client with one that calls mock-server.
openai_client = AsyncOpenAI(
    base_url="http://localhost:1080/v1",
    api_key="sk-placeholder",
)
set_default_openai_client(openai_client)

# Every model call made by agents now goes through mock-server.
agent = Agent(name="support-bot", instructions="Answer concisely.", model="gpt-4o")

async def main():
    result = await Runner.run(agent, "What is 2 + 2?")
    print(result.final_output)

asyncio.run(main())
```

To use the environment variable approach instead, set `OPENAI_BASE_URL` before the process starts; the SDK reads it
through the underlying `openai` library:

```sh
OPENAI_BASE_URL=http://localhost:1080/v1 pytest tests/
```

If your framework or SDK does not expose a base URL parameter, use method A (the transparent HTTPS proxy) instead — it
works for any tool without code changes and is described in full above.

## 4. View the captured traffic

### Dashboard traffic view

Open the dashboard (MockServer's UI, which the server's image serves) in a browser:

```text
http://localhost:1080/mockserver/dashboard
```

Click **Traffic** in the navigation bar to open the Traffic view. Unlike the standard dashboard panels, the Traffic
view shows *all* captured requests in one list — both requests that matched a mock expectation and requests that were
forwarded to a real upstream.

![The dashboard's Traffic view](../../site/src/assets/upstream/MockServerTrafficInspector.png)

The Traffic view shows a master list of every captured request and response pair. Click any row to open a detail pane
on the right.

#### LLM usage strip

For any LLM request, a thin strip appears above the detail tabs showing the LLM provider, model name, token counts
(input and output), estimated cost, and stop reason. This lets you check usage figures without switching to a different
tab.

#### Detail tabs by traffic kind

The detail pane adapts to the type of traffic detected:

| Traffic kind | Detail tabs |
| --- | --- |
| **Anthropic, OpenAI, OpenAI Responses, Gemini, or Ollama** | **Messages** — the request body: system prompt, messages or contents, and tools definition; **Conversation** — a chat-transcript view (see below); **Scripted Turns** — shown when scripted conversation expectations are active; **SSE Timeline** — decoded Server-Sent Events for streamed responses (shown when stream data is present); **Raw JSON** — the raw request and response JSON |
| **MCP JSON-RPC** (`Content-Type: application/json` with a `jsonrpc` field) | **MCP** — decoded JSON-RPC: method, id, params, and result or error; **Raw JSON** — the raw request and response JSON |
| Any other HTTP traffic | **Raw JSON** only |

#### Conversation view

The **Conversation** tab renders LLM exchanges as a chat transcript, making it easy to read multi-turn interactions at
a glance. The Conversation tab renders the five chat providers whose wire formats it decodes: Anthropic, OpenAI, OpenAI
Responses API, Gemini, and Ollama.

- User messages appear left-aligned; assistant messages appear right-aligned, styled as chat bubbles
- System prompts appear as a distinct banner above the conversation
- Tool calls (requests to use a tool) and tool results (the tool's output) each appear as their own labelled bubbles

#### SSE timeline

The **SSE Timeline** tab is shown for streamed LLM responses. It displays each decoded Server-Sent Event as a separate
row with the elapsed time since the first chunk arrived, making it easy to spot latency spikes mid-stream. The final
reassembled message is also shown.

The Proxied Requests panel in the standard dashboard view also shows all forwarded request and response pairs with full
JSON body inspection.

### Sessions view

Click **Sessions** in the navigation bar to see captured LLM traffic grouped into conversation swim-lanes. Each
swim-lane is labelled with the scenario name and isolation value (for example, `weather-agent / agent-A`) and shows
chips for each captured turn. Click a chip to open the Conversation view for that turn.

An **Unscoped requests** strip at the bottom collects requests that did not match any isolated session. The Sessions
view requires that LLM conversation expectations were set up with a per-session isolation key — see
[`create_llm_conversation`](mcp-tools.md#create_llm_conversation) for details.

### Download HAR and export

To export captured traffic, open the **Library** view and click the **Export** sub-tab. Pick what to export from the
dropdown — either the registered **expectations** or the captured **requests** — in one of five formats: MockServer
JSON, HAR, OpenAPI 3, Postman v2.1 collection, or Bruno collection (.zip). Click **Download**. OpenAPI, Postman and
Bruno round-trip into Swagger UI, Postman, and [Bruno](https://www.usebruno.com/) respectively. Streamed LLM responses
are included as readable text in every format.

The same exports are also available through the [retrieve API](#retrieve-api).

### Export captured LLM sessions as an eval or fine-tune dataset

Captured LLM traffic can be exported directly as a dataset for eval and fine-tune tooling — the prompt comes from each
request and the expected answer from the response. These are `format=` values of the optimisation report endpoint, and
every export is **redacted by default** (auth headers, credential query parameters, configured body fields, and secret
shapes in message text are masked):

```bash
# OpenAI-evals JSONL   |   chat fine-tune JSONL   |   promptfoo test suite
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=openai-evals"
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=fine-tune"
curl -s "http://localhost:1080/mockserver/llm/optimisationReport?format=promptfoo"
```

You can also diff two recorded runs at the prompt level (what prompt text, tool calls, or token and cost changed) with
`PUT /mockserver/llm/diffRuns`. See [Agent optimisation](ai-optimisation.md) for both.

### Retrieve API

Retrieve all proxied request-response pairs as JSON:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES"
```

Export in any of the supported formats by adding a `format=` query parameter (case-insensitive):

```bash
# HAR (HTTP Archive) — for browser DevTools or HAR analysers
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o traffic.har

# OpenAPI 3 spec — derived from observed traffic
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=OPENAPI" -o traffic.openapi.json

# Postman collection v2.1 — each captured request as an item with example response
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=POSTMAN" -o traffic.postman.json

# Bruno collection — zip archive of .bru files + bruno.json manifest
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=BRUNO" -o traffic.bruno.zip
```

The same five formats are available for `type=ACTIVE_EXPECTATIONS` too — substitute it in the URL to export the
registered matchers instead of captured traffic.

Filter to a specific host (for example the Anthropic API):

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" \
  -d '{"headers": {"host": [{"value": "api.anthropic.com"}]}}'
```

## Headless and scripted capture (CI / remote machine)

The sections above cover capturing traffic interactively — a developer running an AI tool in their terminal with the
server already running nearby. This section automates the same capture end to end for headless, unattended use: CI
pipelines, remote build agents, and batch capture runs where no one is sitting at a keyboard.

The entire flow runs on a single host — the remote machine where both the server and OpenCode execute. The script below
starts the server as an LLM-capture proxy, waits until it is ready, runs `opencode run` in headless (non-interactive)
mode through the proxy, retrieves the captured traffic, and stops the server — all automatically, even if an earlier
step fails.

### Complete capture script

The script runs the binary (`MOCKSERVER_BIN`, by default `mock-server` on your `PATH`), where MockServer's runs its
jar with `java -jar`; the flags are the same.

```sh
#!/usr/bin/env bash
set -euo pipefail

# ---------------------------------------------------------------------------
# headless-capture.sh — run opencode through mock-server and collect LLM traffic
# Usage: ./headless-capture.sh "Your prompt here"
# ---------------------------------------------------------------------------

PROMPT="${1:-Summarise the files in this directory.}"
CAPTURE_DIR="${CAPTURE_DIR:-./mockserver-capture}"
MOCKSERVER_PORT="${MOCKSERVER_PORT:-1080}"
MOCKSERVER_BIN="${MOCKSERVER_BIN:-mock-server}"
MOCKSERVER_LOG="$CAPTURE_DIR/mockserver.log"

mkdir -p "$CAPTURE_DIR"

# --- Cleanup: always stop the server on exit ---
MOCKSERVER_PID=""
cleanup() {
    if [ -n "$MOCKSERVER_PID" ]; then
        echo "Stopping mock-server (PID $MOCKSERVER_PID)..."
        curl -sf -X PUT "http://localhost:$MOCKSERVER_PORT/mockserver/stop" >/dev/null 2>&1 \
            || kill "$MOCKSERVER_PID" 2>/dev/null || true
        wait "$MOCKSERVER_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT

# --- 1. Start the server ---
# --proxy-setup generates a unique local CA whose private key never leaves this machine.
# Required on any remote or shared host — do not omit it (see the security warning in step 2).
"$MOCKSERVER_BIN" \
    -Dmockserver.persistRecordedRequestsToDisk=true \
    -Dmockserver.persistedRecordedRequestsPath="$CAPTURE_DIR/recordedRequests.ndjson" \
    -Dmockserver.maxEventLogSizeInBytes=268435456 \
    -Dmockserver.maxSocketTimeoutInMillis=300000 \
    -Dmockserver.forwardProxyHttp2Upgrade=true \
    -Dmockserver.redactSecretsInLog=true \
    -serverPort "$MOCKSERVER_PORT" \
    --proxy-setup \
    -logLevel WARN \
    > "$MOCKSERVER_LOG" 2>&1 &
MOCKSERVER_PID=$!
echo "mock-server started (PID $MOCKSERVER_PID), log: $MOCKSERVER_LOG"

# --- 2. Wait for the server to be ready ---
echo "Waiting for mock-server on port $MOCKSERVER_PORT..."
until curl -sf -X PUT "http://localhost:$MOCKSERVER_PORT/mockserver/status" >/dev/null 2>&1; do
    sleep 1
done
echo "mock-server is ready."

# --- 3. Locate the CA certificate ---
# The server writes the active CA to ./mockserver-ca.pem at startup (see step 2).
# Fall back to fetching it from GET /mockserver/proxyConfiguration if needed.
CA_PEM="./mockserver-ca.pem"
if [ ! -f "$CA_PEM" ]; then
    echo "CA not found at $CA_PEM — fetching from /mockserver/proxyConfiguration..."
    curl -sf "http://localhost:$MOCKSERVER_PORT/mockserver/proxyConfiguration" \
        | python3 -c "import sys,json; print(json.load(sys.stdin)['caCertificatePem'])" \
        > "$CA_PEM"
fi
cp "$CA_PEM" "$CAPTURE_DIR/mockserver-ca.pem"

# --- 4. Run opencode in headless mode through the proxy ---
# 'opencode run ""' executes a single non-interactive prompt and exits.
# Add -m provider/model to pin a model, e.g. -m anthropic/claude-opus-4-5.
# To run multiple prompts, wrap this block in a loop over an array of messages.
# '|| echo ...' lets the retrieve step below still run if opencode exits non-zero,
# so a failed or interrupted run does not lose the captured traffic.
echo "Running opencode: $PROMPT"
HTTPS_PROXY="http://localhost:$MOCKSERVER_PORT" \
HTTP_PROXY="http://localhost:$MOCKSERVER_PORT" \
NODE_EXTRA_CA_CERTS="$CA_PEM" \
SSL_CERT_FILE="$CA_PEM" \
NODE_USE_ENV_PROXY=1 \
    opencode run "$PROMPT" || echo "opencode exited non-zero — continuing to retrieve captured traffic."
echo "opencode run complete."

# --- 5. Retrieve the captured traffic ---
# The NDJSON archive (recordedRequests.ndjson) is written continuously throughout
# the run — one compact JSON object per line — and is the durable source of truth.
# It is safe to stream-process with jq and survives even if the retrieve step below fails.
#
# The retrieve API gives a single consolidated snapshot: JSON for reloading into
# the server or post-processing, HAR for browser DevTools and HAR analysers.
echo "Retrieving captured traffic..."
curl -sf -X PUT \
    "http://localhost:$MOCKSERVER_PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON" \
    -o "$CAPTURE_DIR/capture.json"

curl -sf -X PUT \
    "http://localhost:$MOCKSERVER_PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" \
    -o "$CAPTURE_DIR/capture.har"

echo "Capture saved to $CAPTURE_DIR/"
ls -lh "$CAPTURE_DIR/"

# cleanup() runs here via trap EXIT, stopping the server.
```

### What gets saved

| File | Format | Written | When to use |
| --- | --- | --- | --- |
| `recordedRequests.ndjson` | NDJSON — one compact JSON object per line | Continuously, as each exchange completes | Durable archive; survives a crash or failed retrieve step; stream-process with `jq` |
| `capture.json` | MockServer JSON array | On demand, at the retrieve step | Reload into the server; post-process with `jq`; pass to `record_llm_fixtures` |
| `capture.har` | HAR (HTTP Archive) | On demand, at the retrieve step | Open in browser DevTools or HAR analysers |
| `mockserver.log` | Plain text (WARN level) | Continuously | Diagnose startup or proxy errors |
| `mockserver-ca.pem` | PEM certificate | At server startup | Trust-store reference for later analysis tools |

### Reloading the NDJSON archive

The `recordedRequests.ndjson` archive is durable: it captures every recorded exchange — both proxied or forwarded and
mocked responses — and survives ring-buffer eviction (when the in-memory log fills up under `maxLogEntries` or
`maxEventLogSizeInBytes`) and server restarts ([Persist recorded requests to disk](configuration.md#persist-recorded-requests-to-disk-ndjson)).
To make an archived session queryable again — retrievable exactly like live in-memory recordings — reload it with the
`import` endpoint using `format=recording`:

```sh nocheck
# reload the archive the server is already configured to persist (reads persistedRecordedRequestsPath)
curl -X PUT "http://localhost:1080/mockserver/import?format=recording&source=disk"

# or reload a specific archive file supplied in the request body
curl -X PUT "http://localhost:1080/mockserver/import?format=recording" \
    --data-binary @recordedRequests.ndjson

# then retrieve the reloaded exchanges like any other recording
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON"
```

These need a server started with `persistRecordedRequestsToDisk=true` and an archive file, so the page's example check
does not run them; both imports answer `201` with the reloaded exchanges. Re-import is idempotent — reloaded exchanges
are **not** written back to the archive, so reloading the same file does not grow it. As with HAR and Postman import,
sensitive data is masked by default; add `&redactSensitiveData=false` to keep values verbatim.

### Running on a remote machine

Run the script directly on the remote host through SSH or as a CI job step — no local display or browser is needed.
After it completes, copy the capture directory back:

```sh
scp -r user@remote-host:/path/to/mockserver-capture ./local-capture/
```

Alternatively, if you want a snapshot while the script is still running, call the retrieve `curl` commands from a
control machine against the remote host's port 1080 directly — no file copy required.

> [!CAUTION]
> **Security: do not expose port 1080 publicly.** Bind the server to `localhost` or a private network interface and
> access it over an SSH tunnel if you need it from another machine:
>
> ```sh
> ssh -L 1080:localhost:1080 user@remote-host
> ```
>
> Always use `--proxy-setup` on any remote or shared host (the script above includes it). Without it, the default CA
> private key is publicly known — any party on the network can impersonate any HTTPS host to a client that trusts this
> CA. See the [security warning in step 2](#2-trust-the-servers-ca-certificate) and the
> [proxying configuration properties](configuration.md#proxying-configuration).

## Streamed response capture

LLM APIs stream completions as Server-Sent Events. The server relays each chunk immediately to the client (so the agent
sees live output) and simultaneously captures up to
[256 KB](configuration.md#maximum-streaming-response-body-capture) of the stream body in the event log. When a streamed
response body exceeds this limit, the logged body is truncated and marked with the response header
`x-mockserver-stream-truncated: true`; the full stream still reaches the client.

The streaming relay applies to HTTP/1.1 and HTTP/2 proxied responses (enable HTTP/2 relay with
`-Dmockserver.forwardProxyHttp2Upgrade=true`). Streaming is detected from the response `Content-Type`:
`text/event-stream`, AWS Bedrock's `application/vnd.amazon.eventstream` or Ollama's `application/x-ndjson`. When the
upstream sends none of these, the server also infers streaming from the client's request intent — an
`Accept: text/event-stream` request header, a `"stream": true` field in the request body, or a Gemini
`:streamGenerateContent` call (whose streamed JSON array arrives as `application/json`). These signals apply to every
proxied response, from any host, not only to LLM providers. Ordinary chunked responses (without any streaming signal)
are aggregated normally. Non-streaming responses are handled as before — this adds no overhead for ordinary JSON
responses.

It also applies whichever HTTP version your agent speaks to the server through the proxy. An agent that negotiates
HTTP/2 through `HTTPS_PROXY` or a SOCKS proxy, as many LLM SDKs and CLIs do, is sent each chunk as it arrives, just as
an HTTP/1.1 client is.

Relevant configuration properties:

- [`streamingResponsesEnabled`](configuration.md#streaming-responses-enabled) — enable or disable streaming relay
  (default: `true`)
- [`maxStreamingCaptureBytes`](configuration.md#maximum-streaming-response-body-capture) — maximum bytes captured per
  stream (default: 262144)
- [`streamIdleTimeoutSeconds`](configuration.md#streaming-response-idle-timeout) — idle timeout between chunks
  (default: 60s)

## MCP transport caveat

> [!CAUTION]
> **stdio MCP servers cannot be proxied.** MCP servers running over the **stdio** transport communicate through local
> process pipes, not over the network. There is no HTTP traffic to intercept.
>
> MCP servers using the **HTTP** or **streamable-HTTP** transport communicate over HTTPS and will be captured by the
> server exactly like any other HTTPS call. If you want to inspect MCP traffic, choose an MCP server that supports HTTP
> or streamable-HTTP transport, or connect to a remote MCP server over HTTPS.

## LLM record and replay

After capturing LLM and MCP traffic through the server's proxy, you can snapshot it into a **fixture file** for
deterministic, offline replay. This enables AI application tests that are free (no metered API calls), fast, and
reproducible.

### How it works

1. **Record** — run your AI application through the server's proxy as described above. The server logs every
   forwarded request and response pair, including SSE streaming responses.
2. **Snapshot** — call the `record_llm_fixtures` MCP tool (or its REST equivalent) to write the captured traffic to a
   JSON fixture file. Secrets (API keys, auth tokens, cookies) are automatically redacted. SSE streaming responses are
   converted to the SSE response format for faithful event-by-event replay.
3. **Commit** — add the fixture file to version control. It contains no secrets and uses the standard expectation JSON
   format.
4. **Replay** — in your test suite, start the server and load the fixture file with `load_expectations_from_file` or
   through the `initializationJsonPath` configuration property. Your application now talks to the server instead of
   the real API and receives the same responses (including SSE streaming) deterministically.

### Recording via MCP

If you have an AI agent connected to the server's MCP control plane, use the
[`record_llm_fixtures`](mcp-tools.md#record_llm_fixtures) tool:

```json
{
  "method": "tools/call",
  "params": {
    "name": "record_llm_fixtures",
    "arguments": {
      "path": "./fixtures/anthropic-chat.json",
      "requestPath": "/v1/messages"
    }
  }
}
```

Optional filters:

- `requestPath` — only include traffic matching this request path
- `host` — only include traffic matching this host header

### Loading fixtures for replay

Load the fixture file into the server at test startup with
[`load_expectations_from_file`](mcp-tools.md#load_expectations_from_file):

```json
{
  "method": "tools/call",
  "params": {
    "name": "load_expectations_from_file",
    "arguments": {
      "path": "./fixtures/anthropic-chat.json"
    }
  }
}
```

Alternatively, use the `initializationJsonPath` configuration property to load fixtures automatically on startup:

```sh
target/release/mock-server -serverPort 1080 \
  -Dmockserver.initializationJsonPath=./fixtures/anthropic-chat.json
```

### Secret redaction

The `record_llm_fixtures` tool automatically redacts the following sensitive headers in both requests and responses,
replacing their values with `***REDACTED***`:

- `Authorization` (Bearer tokens, Basic auth)
- `x-api-key` / `api-key`
- `Cookie` / `Set-Cookie`
- `Proxy-Authorization`

This means fixture files are safe to commit to public or shared repositories without leaking credentials stored in
headers.

> [!CAUTION]
> **Request and response bodies are not redacted.** The automatic redaction covers sensitive headers only (and the body
> fields named in `fixtureBodyRedactFields`). If your application places credentials, API keys, or other secrets in
> request or response bodies (for example, in a JSON login payload or an OAuth token response), those values will
> appear in the fixture file. Review fixture files before committing them to version control to ensure no secrets
> remain in body content.

### SSE streaming replay

When the recorded response was an SSE stream (from APIs like Anthropic Claude or OpenAI's streaming mode), the fixture
converter automatically:

- Detects the stream through the `Content-Type: text/event-stream` response header
- Parses the captured SSE body into individual events (event type, data, id, retry)
- Produces an `HttpSseResponse` action that replays each event with a small inter-event delay (50ms)

On replay, your application receives SSE events one by one, just like from the real API. This is important for testing
streaming token rendering, progress indicators, and partial-response handling.

If the SSE body was truncated during capture (when it exceeded `maxStreamingCaptureBytes`), the fixture falls back to a
static response with a warning header. Increase `maxStreamingCaptureBytes` to capture longer streams.

## AI-powered stub generation

When the server receives an unmatched request, you can ask it to generate a plausible expectation (stub) automatically
using the `PUT /mockserver/generateExpectation` endpoint. If a runtime LLM backend is configured, the server calls the
LLM to infer a realistic response based on the request structure and existing expectations. Without an LLM backend, it
generates a template-based stub.

**Credentials are always masked before a prompt leaves the process.** Any prompt sent to the configured LLM backend —
for stub generation here, and for mock drift analysis (*Drift detection*) — has sensitive headers, query parameters,
configured body fields, JWT-shaped tokens, URL userinfo credentials, and `key=value` pairs redacted first. This masking
is **always on**, independently of `redactSecretsInLog`: the served request, the event log, and the generated
expectation itself are never mutated, only the copy sent to the LLM.

### Generate a stub suggestion

Send a PUT request with the unmatched request in the body:

```bash
curl -X PUT http://localhost:1080/mockserver/generateExpectation \
  -H "Content-Type: application/json" \
  -d '{
    "request": {
      "method": "GET",
      "path": "/api/users/42"
    },
    "preview": true,
    "limit": 1
  }'
```

The response contains one or more suggested expectations; with no LLM backend configured, as here:

```json
{
  "suggestions": [
    {
      "httpRequest": {
        "method": "GET",
        "path": "/api/users/42"
      },
      "httpResponse": {
        "statusCode": 200,
        "headers": {
          "Content-Type": ["application/json"]
        },
        "body": "{\"id\": 42, \"name\": \"John Doe\", \"email\": \"john.doe@example.com\", \"age\": 30, \"active\": true}"
      },
      "id": "ef61cd79-9297-4bcd-8d9e-dae6fae60b85",
      "priority": 0,
      "timeToLive": {
        "unlimited": true
      },
      "times": {
        "unlimited": true
      }
    }
  ],
  "confidence": 0.75,
  "preview": true
}
```

### Parameters

- `request` (required) — the unmatched HTTP request to generate a stub for
- `preview` (default: `true`) — when `true`, returns the suggestion for review without registering it; set to `false`
  to register the expectation immediately
- `limit` (default: `1`, max: `5`) — number of suggestions to return

### LLM backend

To enable AI-powered generation, configure a runtime LLM backend using the standard LLM properties (`llmProvider`,
`llmApiKey`, etc.) or environment variables (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, etc.). When configured, the LLM
uses existing expectations as context to infer the API style and generates more realistic responses. Without an LLM
backend, the endpoint still works using template generation (appropriate status codes for each HTTP method, with a
JSON body shaped by the path).

## Request diffing

The `PUT /mockserver/diff` endpoint compares two HTTP requests field by field and returns the differences. This is
useful for regression testing — record a session baseline and compare it against a later session to detect changes in
method, path, headers, query parameters, cookies, or body.

### Request format

Send a JSON body with `expected` and `actual` fields, each containing a serialised request:

```bash
curl -X PUT 'http://localhost:1080/mockserver/diff' \
  -H 'Content-Type: application/json' \
  -d '{
    "expected": {
      "method": "GET",
      "path": "/api/users",
      "headers": [{"name": "Accept", "values": ["application/json"]}]
    },
    "actual": {
      "method": "POST",
      "path": "/api/users",
      "headers": [{"name": "Accept", "values": ["text/html"]}]
    }
  }'
```

### Response format

The response contains a `diffCount`, an `identical` boolean, and a `diffs` array with one entry per field difference:

```json
{
  "diffCount": 2,
  "identical": false,
  "diffs": [
    {
      "actualValue": "POST",
      "diffType": "CHANGED",
      "expectedValue": "GET",
      "field": "method"
    },
    {
      "actualValue": "text/html",
      "diffType": "CHANGED",
      "expectedValue": "application/json",
      "field": "header.accept"
    }
  ]
}
```

Each diff entry includes a `diffType` of `ADDED` (field only in actual), `REMOVED` (field only in expected), or
`CHANGED` (field present in both but different). Fields that are identical are omitted from the response.

## Related pages

- *HTTPS and TLS* — full details on trusting the server's CA certificate
- *Getting started proxying* — general proxy setup and client configuration
- [Debugging with AI](ai-debugging.md) — using AI assistants to analyse captured traffic over MCP
- [MCP setup](mcp-setup.md) — connect your AI assistant to the server so it can read the recorded traffic
- [MCP tools](mcp-tools.md) — the `retrieve_recorded_requests` and related tools used to inspect captured traffic
- [Proxying configuration](configuration.md#proxying-configuration) — all proxy-related configuration properties
- *Dashboard* — dashboard overview
- [Agent optimisation](ai-optimisation.md) — export a structured optimisation brief from captured LLM traffic covering
  spend reduction and agent design

## AI integration — see also

- [MCP setup](mcp-setup.md) — connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to the server's built-in MCP
  endpoint
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools, parameters, and resources
- [Debugging with AI](ai-debugging.md) — workflows for using AI assistants to debug HTTP traffic over MCP
- Inspecting agent traffic (this page) — inspect and record LLM and MCP traffic for debugging and
  deterministic replay
- [Contract verification with AI](ai-verification.md) — verify recorded traffic and run contract and resiliency tests
  against an OpenAPI spec
- [OpenAPI for AI](ai-openapi.md) — use the server's OpenAPI spec as a fallback for AI tools without MCP support
- [MCP and A2A mocking](ai-protocol-mocking.md) — mock MCP servers and A2A agents your AI application depends on
- *LLM response mocking* — mock LLM API responses from OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, and Ollama
  with provider-correct formatting, streaming, conversations, and chaos
- [Agent optimisation](ai-optimisation.md) — export a structured optimisation brief from captured LLM traffic covering
  both spend reduction and agent design

---

*Derived from MockServer's documentation, [Inspect AI Agent Traffic (LLM & MCP Proxy)](https://www.mock-server.com/mock_server/ai_traffic_inspection.html)
and [Agent Framework Recipes](https://www.mock-server.com/mock_server/ai_agent_frameworks.html), © the MockServer
authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and changed for
mock-server; the changes are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See
[NOTICE](../../NOTICE).*
