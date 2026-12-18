# Debugging proxied traffic

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/debugging-proxied-traffic.md) · [中文](../i18n/zh/guide/debugging-proxied-traffic.md) · [Español](../i18n/es/guide/debugging-proxied-traffic.md)
<!-- languages:end -->

A proxy that records everything is the quickest way to see what a system really does on the wire: which calls your
code makes, in what order, with which headers and bodies, and what the services answer. This page shows how to read
that traffic, live in the dashboard or exported through the API, and how to use it to answer the usual questions. It
follows the order service of [Getting started proxying](proxy.md), whose calls to the inventory service go through
mock-server.

To turn the same traffic into expectations instead, see [Record and replay](record-and-replay.md).

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"headers": {"Content-Type": ["application/json"]}, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## Watch it in the dashboard

Open `http://localhost:1080/mockserver/dashboard` while the code runs. It is served on the same port as the proxy and
updates as requests pass through:

- **Requests**: every request, proxied or mocked, as it arrives. Open one to see its request line, headers and body
  beside the status, headers and body of the response.
- **Log**: each decision the server made, such as which request it forwarded where and what came back, in order, so you
  can follow a multi-step flow call by call.
- **Sessions**: related requests grouped, so a flow reads as one interaction rather than a flat list; for traffic from
  AI tools, with the call graph.
- **Library → Export**: downloads the traffic without leaving the browser. Choose the *Recorded requests* scope and a
  format: JSON, log entries, HAR or cURL.

The [Dashboard](dashboard.md) page describes each view.

## Export it through the API

`PUT /mockserver/retrieve` returns the same traffic for a script, a teammate or another tool. `type` chooses what
comes back, `format` how, and a request matcher in the body narrows it down:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/.*" }'
```

| `format` | `type` | What you get |
| --- | --- | --- |
| `JSON` (default) | `REQUESTS`, `REQUEST_RESPONSES` | the recorded requests, or each request with its response, to read or process in a script |
| `LOG_ENTRIES` | `REQUESTS`, `REQUEST_RESPONSES` | the server's log entries for that traffic: each holds the request and response, with bodies, in `httpRequest` and `httpResponse`, and a `message` naming them by method and path or status; a forwarded response carries its `timing` ([Network latency](network-latency.md)) |
| `HAR` | `REQUEST_RESPONSES` | a [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) file for browser developer tools and HTTP analysis tools |
| `CURL` | `REQUESTS`, `REQUEST_RESPONSES` | one `curl` command per request, to send it again by hand |
| code formats (`JAVA`, `PYTHON`, ...) | `RECORDED_EXPECTATIONS` | the proxied requests and their responses as expectations, as code ([Record and replay](record-and-replay.md#export-a-recording-as-code)); with `REQUESTS`, `JAVA` returns JSON |

Save a HAR file to open in developer tools or attach to a bug report:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o order-flow.har
```

Get each request as a `curl` command:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=CURL" -d '{ "path": "/inventory/42" }'
```

```text
curl -v 'http://localhost:8081/inventory/42' -H 'Host: localhost:8081' -H 'User-Agent: curl/8.7.1' -H 'Accept: */*' -H 'Proxy-Connection: Keep-Alive' -H 'content-length: 0'
```

The command calls the address in the request's `Host` header. For a proxied request that is the real service, so the
command bypasses mock-server; add `-x http://localhost:1080` to send it through the proxy again.

The [API reference](api.md) lists every `type` and `format`, and the server serves the OpenAPI document of its API at
`GET /mockserver/openapi.yaml`.

## Calls that look like the server's own API

A request a client sends through the proxy to another host is traffic, whatever its path. `PUT http://upstream/mockserver/clear`
sent through the proxy, or `PUT /clear` inside a `CONNECT` or SOCKS tunnel to another host, is matched against your
expectations and, when none matches, forwarded to that host; it never clears or reconfigures the proxy. Requests
addressed to the server itself are served as before: a request to the server's own address, to a port the server
listens on, to a port added with `/bind`, or to loopback at any port. The server tells another host from itself only
on positive evidence: a port none of its listeners is bound to, or an IP address that is none of its own at a listening
port. A name at a listening port is taken to be the server.

A proxied request that the control plane would serve also carries `x-forwarded-by: MockServer_proxied` when it is
forwarded, and no server serves a request that another server forwarded as a proxy (its `x-forwarded-by` starts with
`MockServer_`): such a request to a control-plane path is answered `404`, including the MCP endpoint and the WebSocket
upgrades. `x-forwarded-by` is dropped from recorded expectations, as the other headers that describe the connection are.

## Questions the traffic answers

| Question | Where to look |
| --- | --- |
| What does my code really send? | The recorded request: method, path, query, headers and body, including what a framework, an SDK or an interceptor added. |
| What does the service really answer? | The recorded response: the exact status, headers and body, including error answers that are hard to cause on demand. |
| In what order do the calls happen? | The requests list, or the log, in arrival order: redundant calls, missing retries and unexpected fan-out show up there. |
| Why does my expectation not match? | Put the recorded request beside the expectation; [Troubleshooting matching](troubleshooting-matching.md) shows the server's own reasons, field by field. |
| Where is the time going? | The `timing` of each forwarded response and the latency metrics, on [Network latency](network-latency.md). |
| How do I share what I saw? | A HAR file or the JSON export is the whole exchange, ready to attach to a bug report. |
| How do I make it a test? | [Record and replay](record-and-replay.md) turns it into expectations; [Verifying proxied requests](proxy-verification.md) asserts on it. |
