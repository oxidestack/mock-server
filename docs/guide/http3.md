# HTTP/3

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/http3.md) · [中文](../i18n/zh/guide/http3.md) · [Español](../i18n/es/guide/http3.md)
<!-- languages:end -->

mock-server can answer HTTP/3 requests, carried over QUIC on a UDP port, with the same expectations that answer
HTTP/1.1 and HTTP/2 on its TCP port. Turn it on when the code under test is an HTTP/3 client, or when it should
discover HTTP/3 through an `Alt-Svc` header and switch to it. HTTP/3 support is **experimental**: it is off until you
give it a port, and its settings may still change between releases.

<!-- example-env: MOCKSERVER_HTTP3_PORT=8443 -->

```mermaid
flowchart TD
    accTitle: One expectation store serves the TCP port and the HTTP/3 port
    accDescr: A client first calls the TCP port, reads the alt-svc header, then sends its next requests over QUIC to the UDP port; both ports use the same expectations and recorded requests.
    C[HTTP client] -->|"GET /prices/42 over TCP, port 1080"| T[TCP listener: HTTP/1.1, HTTP/2]
    T -->|"200 OK, alt-svc: h3=&quot;:8443&quot;"| C
    C -->|"GET /prices/42 over QUIC, UDP port 8443"| Q[HTTP/3 listener]
    T --> E[Expectations, recorded requests]
    Q --> E
```

The examples on this page mock a price service that a client reads over HTTP/3: `GET /prices/42` answers the price of
item 42.

## Turn HTTP/3 on

Set `http3Port` to a UDP port. With the image, publish that port as UDP beside the TCP port:

```sh
docker run --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 quay.io/oxidestack/mock-server:9.2.1
```

With the binary, set the same environment variable or pass the property on the command line; from Java, set
`http3Port` on the `Configuration` the [Java launcher](../java-launcher.md) starts the server with
([Configuration](configuration.md#how-a-value-is-read) lists every way to set a property):

```sh
target/release/mock-server run -p 1080 -Dmockserver.http3Port=8443
```

The HTTP/3 listener starts with the server and stops with it. Ask the server whether it is up:

```bash
curl -s http://localhost:1080/mockserver/http3status
```

```text
{"enabled":true,"port":8443,"activeConnections":0}
```

`enabled` is `true` once the UDP port is bound, and `activeConnections` counts the open QUIC connections. With HTTP/3
off, the answer is `{"enabled":false,"port":-1,"activeConnections":0}`. The endpoint is part of the control plane, so
it needs credentials when [control plane authentication](control-plane-auth.md) is on.

There is no "pick a free port" value: `0`, the default, means HTTP/3 is off.

## Answer a request over HTTP/3

Nothing about an expectation is specific to HTTP/3. Create it as on any other page, and it answers on both ports:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/prices/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"price\": 1999}"
  }
}'
```

A client built with HTTP/3 support (curl 8 with `--http3-only`, for example) now gets the price over QUIC. The server
uses a certificate it generates, so the client must trust the server's CA or skip verification (`-k`):

```sh nocheck
curl -k --http3-only https://localhost:8443/prices/42
```

The request is recorded like any other, so [verification](verification.md) and the
[dashboard](dashboard.md) see it.

## Let the client discover HTTP/3

While HTTP/3 is on, every response on the TCP port carries an `Alt-Svc` header naming the UDP port. A client that
supports HTTP/3 reads it from its first response and sends later requests over QUIC, and falls back to TCP if QUIC is
blocked on the way:

```bash
curl -si http://localhost:1080/prices/42 | grep -i alt-svc
```

```text
alt-svc: h3=":8443"; ma=86400
```

`ma` is how many seconds the client may remember the advertisement, `http3AltSvcMaxAge`. Set `http3AdvertiseAltSvc`
to `false` to keep the HTTP/3 port open without advertising it, for example to test a client that must be configured
for HTTP/3 explicitly.

## When the server will not start

If the UDP port cannot be bound, the server does not start without HTTP/3: it closes the TCP ports it had opened and
logs one line naming the port and the cause:

```text
HTTP/3 is enabled (http3Port=8443) but UDP port 8443 could not be bound, so MockServer cannot start: free the port if another application holds it, choose a different http3Port, or remove http3Port to run without HTTP/3 (underlying error: BindException: Address already in use)
```

`Address already in use` most often means another server started from the same configuration holds the port: test
forks in parallel that share one `mockserver.http3Port`, or several instances on one host. Give each its own port, or
set it on one instance only. `Permission denied` means the process may not bind that port; on Linux, use a port of
1024 or above.

The binary and the image exit with a non-zero status, so a container stops (on Kubernetes it restarts, then shows
`CrashLoopBackOff`). A server started from Java tests through the [Java launcher](../java-launcher.md) fails its start
with the same message, as it does for a TCP port in use.

## TLS and client certificates

QUIC is always encrypted. The HTTP/3 listener uses the certificate and key of the HTTPS listener: the generated ones by
default, or the ones `privateKeyPath` and `x509CertificatePath` name ([HTTPS and TLS](tls.md)).

With mutual TLS configured (`tlsMutualAuthenticationRequired` or `tlsMutualAuthenticationCertificateChain`), the
client certificates from the QUIC handshake are attached to the request, so expectations and verifications can match
on them as they do over TCP.

## What works over HTTP/3

Everything on the request path that does not depend on TCP:

- request matching, every action (responses, templates, forwards, callbacks, delays), recording and verification;
- request and response [breakpoints](interactive-breakpoints.md), and the HTTP-level [chaos](chaos-testing.md)
  profiles: latency, error responses, degradation ramps;
- streamed answers: `sseResponse` and streamed `llmResponse` send their headers at once and each event as its own
  HTTP/3 DATA frame, and a delayed event holds up only its own stream. A streamed response from a forward is relayed
  chunk by chunk;
- forwarding unmatched requests when the server runs as a [proxy](proxy.md);
- [gRPC](grpc.md#grpc-over-http3) unary, server-streaming and bidirectional-streaming calls, with `grpc-status` in the
  trailers;
- [MCP](mcp-setup.md) over Streamable HTTP, with the same authentication and CORS rules as on TCP;
- W3C trace context: `traceparent` and `tracestate` are read for span parenting; `otelPropagateTraceContext` copies
  them to the response and `otelGenerateTraceId` creates one for a request without it, as on TCP
  ([Observability](observability.md)).

What does not:

- **WebSockets.** A WebSocket over HTTP/3 needs the extended CONNECT of RFC 9220, which the server does not
  implement. A `webSocketResponse` expectation matched over HTTP/3 answers `501 Not Implemented` with a message saying
  so, and logs a warning; WebSocket callbacks and the dashboard's live updates use TCP. Send WebSocket requests over
  HTTP/1.1.
- **TCP-level chaos.** QUIC has no TCP reset, FIN or slow close, so those faults have no HTTP/3 equivalent.
- **Per-connection detail on the dashboard.** The dashboard shows the HTTP/3 port and the number of open connections,
  not each connection's address, streams or age.

## Relay UDP through the server (CONNECT-UDP)

With `http3ConnectUdpEnabled` set to `true`, the HTTP/3 listener is also a CONNECT-UDP relay (RFC 9298, the MASQUE
UDP proxy): it advertises extended CONNECT, and an extended CONNECT request with `:protocol` `connect-udp` opens a UDP
socket to the target in `:authority` and relays datagrams both ways, one HTTP/3 DATA frame per datagram. Other
HTTP/3 requests are served as before.

```mermaid
sequenceDiagram
    accTitle: A CONNECT-UDP tunnel through mock-server
    participant C as HTTP/3 client
    participant M as mock-server, UDP 8443
    participant D as UDP target, dns.example.com:53
    C->>M: CONNECT, :protocol connect-udp, :authority dns.example.com:53
    M->>M: check http3ConnectUdpAllowedTargets and the forward-target rules
    M-->>C: 200, the tunnel is open
    C->>M: DATA frame holding a datagram
    M->>D: UDP datagram
    D-->>M: UDP datagram
    M-->>C: DATA frame holding the reply
```

A target is checked before the socket opens. `http3ConnectUdpAllowedTargets` is a comma-separated allowlist of
`host` or `host:port` entries (IPv6 literals in brackets, `[::1]:53`), compared exactly and without regard to case; a
host without a port is allowed on any port. When the list is set, a target outside it is refused with `403`. The
forward-target rules of the proxy apply too, `forwardProxyBlockPrivateNetworks` among them. A target that does not
resolve is refused with `403`; a request with no or a malformed `:authority` gets `400`; a socket that cannot be opened,
`502`. The refusal's reason goes to the log, not to the client.

The log and the dashboard's log show each tunnel opened (`INFO`) and each refusal or relay failure (`WARN`, `ERROR`); a
client closing its tunnel is logged at `DEBUG`.

> [!CAUTION]
> With CONNECT-UDP on and no allowlist, the server relays UDP to any address it can reach: other hosts on its private
> network, its loopback interface, a cloud metadata endpoint such as `169.254.169.254`. Turn it on only in a test
> network, set `http3ConnectUdpAllowedTargets` to the targets the test needs, and never expose the port to untrusted
> clients.

## Large responses from a Linux host

The HTTP/3 socket asks for a 4 MiB UDP receive buffer, and Linux grants no more than
`net.core.rmem_max`. On a host where that limit is small, packets a client sends back while it downloads a large
response can be dropped; most clients recover, but some stall on a response of several megabytes.

To see whether packets are dropped, read `RcvbufErrors`, the fifth number on the second `Udp:` line of
`/proc/net/snmp`, in the server's network namespace; it rises while packets are lost. The image has no shell, so read
it from a container that shares the server's network:

```sh
docker run --rm --network container:<mock-server container> alpine grep Udp: /proc/net/snmp
```

For a server that runs directly on the host, run `grep Udp: /proc/net/snmp` there.

To fix it, raise the limit on the host, and keep it in a file under `/etc/sysctl.d/` across reboots:

```sh
sysctl -w net.core.rmem_max=4194304
```

A container or a pod cannot change this value; on Kubernetes, set them on the node.

## Reference

Each property is also an environment variable: `http3MaxIdleTimeout` is `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT`, and so
on. [Configuration](configuration.md) describes each one in full.

| Property | Default | What it sets |
| --- | --- | --- |
| `http3Port` | `0` (off) | the UDP port of the HTTP/3 listener |
| `http3MaxIdleTimeout` | `5000` | milliseconds without traffic before a QUIC connection is closed |
| `http3InitialMaxData` | `10000000` | the connection's flow-control limit, in bytes |
| `http3InitialMaxStreamDataBidirectional` | `1000000` | each stream's flow-control limit, in bytes |
| `http3InitialMaxStreamsBidirectional` | `100` | the most bidirectional streams open at once on a connection |
| `http3QpackMaxTableCapacity` | `0` | the QPACK dynamic header table's capacity, in bytes |
| `http3AdvertiseAltSvc` | `true` | whether TCP responses carry the `Alt-Svc` header |
| `http3AltSvcMaxAge` | `86400` | the header's `ma`, in seconds |
| `http3ConnectUdpEnabled` | `false` | the CONNECT-UDP relay |
| `http3ConnectUdpAllowedTargets` | empty (any target) | the targets the relay may reach |

| Endpoint | Answer |
| --- | --- |
| `GET /mockserver/http3status` | `enabled`, `port` (`-1` when off) and `activeConnections` |
