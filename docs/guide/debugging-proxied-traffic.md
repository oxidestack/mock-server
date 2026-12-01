# Debugging proxied traffic

How to inspect the traffic mock-server records as a proxy, live in the dashboard or exported through the retrieve API,
and what it tells you about a system.

When mock-server runs as a [proxy](proxy.md) it records every request it forwards and the response it received. That
recording is the single best way to **understand how a system actually behaves** — which calls a client really makes, in
what order, with which headers and bodies, and how the upstream responds. This page covers the two ways to inspect that
traffic: interactively in the **dashboard UI**, or by **downloading/exporting** it in a range of formats.

This is complementary to [Record and replay](record-and-replay.md): there you turn recorded traffic into reusable mock
expectations; here you inspect it to debug and understand a system.

## Inspecting in the dashboard UI

The [Dashboard](dashboard.md) (MockServer's UI, embedded in this server, served at `http://localhost:1080/mockserver/dashboard`)
updates in real time as traffic flows through the proxy, so you can watch a system as it runs:

- **Received & proxied requests** — every forwarded request and its response appear live. Expand any entry to see the
  full request line, headers, and body alongside the response status, headers, and body.
- **Log messages** — the structured log shows each forwarding decision (which request was proxied where, and the
  response returned), so you can follow the exact sequence of calls a system makes.
- **Sessions** — related requests are grouped so you can trace a multi-step interaction (and, for AI traffic, view the
  correlated call graph) rather than reading a flat list.
- **Export** — the Library → Export tab downloads the recorded traffic without leaving the browser: choose the *Recorded
  requests* scope and pick a format (JSON, log entries, HAR, or cURL) from the dropdown.

The dashboard is read-only over the same port as the proxy — no extra configuration or container is required.

## Downloading and exporting recorded traffic

The same traffic can be pulled out of mock-server programmatically with the retrieve API (`PUT /mockserver/retrieve`),
which is ideal for scripting, sharing with teammates, or feeding into other tools. Two `type` values cover proxied
traffic — **REQUESTS** (the requests only) and **REQUEST_RESPONSES** (each request paired with its response) — and the
`format` parameter selects the representation:

| Format | Applies to | Use it to… |
|----|----|----|
| **JSON** (default) | REQUESTS, REQUEST_RESPONSES | Inspect the raw recorded requests/response pairs, or process them in a script. |
| **LOG_ENTRIES** | REQUESTS, REQUEST_RESPONSES | Get the server's structured log entries for the traffic: each request and response, with its body, is in the entry's `httpRequest` and `httpResponse`; the `message` refers to them by method and path or status code. |
| **HAR** | REQUEST_RESPONSES | Open the recording in browser DevTools or any HTTP-analysis tool that reads [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) — a convenient way to share a capture. |
| **CURL** | REQUESTS, REQUEST_RESPONSES | Get one `curl` command per recorded request so you can replay an individual call by hand. |
| **JAVA** | RECORDED_EXPECTATIONS | Render recorded traffic as Java client code (handy for pasting into a test). For raw recorded requests use **RECORDED_EXPECTATIONS** rather than **REQUESTS** — with **REQUESTS** the Java format returns the requests as JSON, not Java code. |

Retrieve request/response pairs as JSON:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON"
```

Export a HAR file to open in DevTools or share:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o recording.har
```

Get one `curl` command per recorded request to replay a call:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=CURL"
```

Any retrieval can be narrowed to the traffic you care about by sending a request matcher ([Creating expectations](creating-expectations.md)) in
the body — for example, only the calls to a particular path or host:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -d '{
    "path": "/api/.*"
}'
```

## Using this to debug and understand a system

Recorded proxy traffic answers the questions that are hardest to reason about from source code alone:

- **What does my client actually send?** See the real method, path, query parameters, headers, and body — including
  values added by frameworks, SDKs, or interceptors you did not write.
- **What does the upstream really return?** Capture the exact status codes, headers, and bodies a dependency produces,
  including error and edge-case responses that are hard to reproduce on demand.
- **In what order do calls happen?** Follow the sequence of requests to spot redundant calls, missing retries, or
  unexpected fan-out.
- **Why is a request not matching?** Compare a recorded request against your expectations ([Creating expectations](creating-expectations.md)) to
  see exactly which field differs (see also AI-assisted debugging (*Debugging with AI*)).
- **Share a reproduction.** A HAR file or the JSON recording is a precise, self-contained capture you can attach to a
  bug report or hand to a teammate.
- **Turn it into a test.** Once you understand the traffic, replay it as deterministic mocks — see [Record and
  replay](record-and-replay.md).
- **Where is the time going?** Use the per-request timing breakdown (connect, TTFB, total) and HAR timing export to
  identify whether latency is in the network, the upstream's processing, or the response transfer — see [Network
  latency](network-latency.md).

For the complete list of `type` and `format` values, see the [API reference](api.md) and the OpenAPI document it
describes, `spec/mockserver/mockserver-openapi.yaml`, which the server also serves at `GET /mockserver/openapi.yaml`.

---

*Derived from MockServer's documentation, [Debugging Proxied Traffic](https://www.mock-server.com/proxy/debugging_proxied_traffic.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
