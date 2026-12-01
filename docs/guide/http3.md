# HTTP/3 (QUIC) support

How to serve HTTP/3 over QUIC beside HTTP/1.1 and HTTP/2, what works over it, and how to tune it.

<!-- example-env: MOCKSERVER_HTTP3_PORT=18443 -->

**Experimental.** HTTP/3 is integrated with the server's request pipeline. It is labelled experimental, as on
MockServer, and it is off by default: it must be turned on explicitly.

The server can accept HTTP/3 requests over [QUIC](https://quicwg.org/) (UDP). HTTP/3 is the third major version of
HTTP, with QUIC as its transport instead of TCP. Use it to test clients that connect over HTTP/3.

HTTP/3 requests go through the **same expectation matching pipeline** as HTTP/1.1 and HTTP/2 requests, so every feature
works the same way: expectation matching, response actions, template actions, recording for verification, and proxy
forwarding.

> [!NOTE]
> **Only in this server.** MockServer's HTTP/3 is Netty's QUIC codec, whose native library is shipped separately from
> MockServer's default jar. This server's HTTP/3 ([quinn](https://github.com/quinn-rs/quinn) and
> [h3](https://github.com/hyperium/h3)) is part of the binary and the image on every platform they are built for:
> there is no native library to add.

## Enabling HTTP/3

HTTP/3 is off by default (`http3Port` defaults to `0`). Set it to a non-zero UDP port to start the listener:

| Method | Example |
| --- | --- |
| System property | `-Dmockserver.http3Port=8443` |
| Environment variable | `MOCKSERVER_HTTP3_PORT=8443` |
| Configuration API (Java launcher) | `Configuration.configuration().http3Port(8443)` |

When `http3Port` is `0` (the default), the HTTP/3 listener is **not started** and has no effect on the TCP server.

In Docker, publish the port as UDP:

```sh
docker run -d --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

## Lifecycle

When `http3Port` is set, the HTTP/3 server starts with the server and stops when it shuts down. No separate lifecycle
management is needed.

The server **fails to start** if the HTTP/3 server cannot be started on `http3Port`, most often because that UDP port
is already in use. It stops the HTTP and HTTPS listeners it had already opened and reports one line naming the port and
the cause, for example:

```text
HTTP/3 is enabled (http3Port=8443) but UDP port 8443 could not be bound, so MockServer cannot start: free the port if another application holds it, choose a different http3Port, or remove http3Port to run without HTTP/3 (underlying error: BindException: Address already in use)
```

The most likely holder of the port is **another server started with the same `http3Port`**: test forks running in
parallel that share one `mockserver.http3Port` system property or properties file, or several instances on one host
started from the same configuration. Every one but the first fails to start. Give each instance its own `http3Port`,
or set it only on the instance that should serve HTTP/3. The same line with `BindException: Permission denied` means
the process is not allowed to bind that port (on Linux, a port below 1024 without the privilege to bind it): choose a
port of 1024 or above.

What you see depends on how you run the server:

- **Command line, Docker and Helm**: the process exits with a non-zero status, so a container stops (and under
  Kubernetes restarts and reports `CrashLoopBackOff`) instead of running without HTTP/3. Read the container log for the
  line.
- **Started from Java tests** (`ClientAndServer.startClientAndServer(...)`, the JUnit 4 rule, the JUnit 5 extension and
  the Spring test listener, through the [Java launcher](../java-launcher.md)): the start fails with that message, as a
  TCP port already in use does.

> [!WARNING]
> **Not in this server.** MockServer's Maven plugin and Spring Boot starter start Java MockServer, not this server.
> MockServer's `MockServer.getHttp3Port()` reads an in-JVM server; with this server, `http3Port` is the port you set,
> and `/mockserver/http3status` (below) reports it.

`http3Port` cannot ask for a free port to be chosen: `0` means HTTP/3 is off.

### Checking status at runtime

`GET /mockserver/http3status` reports whether the HTTP/3 listener is active, which UDP port it is bound to, and how many
QUIC connections are open, so you can confirm HTTP/3 started without reading the startup log. On this page's server,
started with `http3Port` set:

```bash
curl -sf http://localhost:1080/mockserver/http3status
# {"enabled":true,"port":18443,"activeConnections":0}
```

`enabled` is `true` only when `http3Port` is set and bound; with HTTP/3 off it is `false`, with `port` `-1` and
`activeConnections` `0`. This is a control-plane read, so it is subject to
[control plane authentication](control-plane-auth.md) when that is on, like `/mockserver/dashboard` and
`/mockserver/openapi.yaml`.

## TLS

The HTTP/3 server uses the server's TLS certificate material: the same private key and certificate chain as the HTTPS
server. The TLS properties (`privateKeyPath`, `x509CertificatePath` and the rest, [HTTPS and TLS](tls.md)) apply to
HTTP/3 too.

If no custom certificate is configured, the server's generated certificate is used, which suits testing.

## Tuning and configuration

The QUIC transport parameters can be tuned for high-throughput or long-lived connection tests. Each has a sensible
default and rarely needs changing:

| Property | Default | What it sets |
| --- | --- | --- |
| `http3MaxIdleTimeout` | `5000` | idle timeout in milliseconds before a QUIC connection is closed |
| `http3InitialMaxData` | `10000000` | connection-level flow-control limit (bytes) |
| `http3InitialMaxStreamDataBidirectional` | `1000000` | per-stream flow-control limit (bytes) |
| `http3InitialMaxStreamsBidirectional` | `100` | the most concurrent bidirectional streams |
| `http3QpackMaxTableCapacity` | `0` | QPACK dynamic header-table capacity (bytes) |
| `http3AdvertiseAltSvc` | `true` | whether TCP responses advertise HTTP/3 in `Alt-Svc` |
| `http3AltSvcMaxAge` | `86400` | the `ma` of that advertisement, in seconds |
| `http3ConnectUdpEnabled` | `false` | the CONNECT-UDP relay (below) |

Each is also an environment variable (`MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT` and so on); [Configuration](configuration.md)
says how a property is set.

## What works

- **Expectation matching**: HTTP/3 requests are matched against expectations as HTTP/1.1 and HTTP/2 requests are.
- **Response actions**: every response action type (static, template, callback and the rest).
- **Streaming responses**: `sseResponse` expectations and streamed `llmResponse` expectations (`"streaming": true`)
  work over HTTP/3, per-event delays included: the response headers are sent at once, each event is its own HTTP/3
  DATA frame, and the stream ends after the last event. An event's delay never holds up other HTTP/3 requests. Streamed
  responses from a forward or proxy are relayed chunk by chunk with backpressure. The QUIC stream is shut down cleanly on
  completion or error.
- **WebSocket responses are refused**: a `webSocketResponse` expectation matched over HTTP/3 is answered
  `501 Not Implemented` with a message saying why, and a warning is logged, because a WebSocket over HTTP/3 needs RFC
  9220 extended CONNECT, which the server does not implement. Send WebSocket requests over HTTP/1.1.
- **Request recording**: HTTP/3 requests are recorded for verification.
- **Proxy forwarding**: unmatched requests can be forwarded when proxy mode is configured.
- **Request body**: text and binary request bodies are read and matched.
- **Configurable TLS**: the same TLS certificate as the HTTPS server.
- **Lifecycle integration**: starts and stops with the server.
- **Actionable start-up failure**: if the HTTP/3 server cannot start on its port (for example the UDP port is in use),
  start-up fails with a message naming the port and the cause, rather than leaving the port silently unserved.
- **Alt-Svc auto-discovery**: when `http3Port` is set, the server adds an `Alt-Svc` header to every TCP (HTTP/1.1 and
  HTTP/2) response, advertising the HTTP/3 endpoint (`alt-svc: h3=":8443"; ma=86400`). HTTP/3-capable clients upgrade
  to QUIC on later requests, falling back to HTTP/2 or HTTP/1.1 if QUIC is unavailable. The max-age is set by
  `http3AltSvcMaxAge` (default 86400 seconds); `http3AdvertiseAltSvc=false` turns the advertisement off and keeps
  HTTP/3 on.
- **W3C trace-context propagation**: `traceparent` and `tracestate` headers on inbound HTTP/3 requests are parsed and
  stored for OpenTelemetry span parenting, as on the TCP path. With `otelPropagateTraceContext` on, they are copied to
  the HTTP/3 responses; with `otelGenerateTraceId` on, a trace context is generated for requests without a
  `traceparent`. Both are off by default (the same settings as TCP).
- **mTLS client-certificate capture**: with mTLS configured (`tlsMutualAuthenticationRequired` or
  `tlsMutualAuthenticationCertificateChain`), client certificates are taken from the QUIC TLS handshake and attached to
  the request, for certificate-based matching and verification over HTTP/3.
- **MCP over HTTP/3**: the Model Context Protocol Streamable HTTP transport works over HTTP/3 with the same control-plane
  authentication and CORS behaviour as the TCP path.
- **gRPC over HTTP/3**: unary, server-streaming and bidirectional-streaming gRPC calls work over HTTP/3, with the
  `grpc-status` in trailing HEADERS. Bidirectional streaming needs `grpcBidiStreamingEnabled`, as on TCP
  ([gRPC](grpc.md#grpc-over-http3)).
- **CONNECT-UDP (MASQUE) relay**: a forward-proxy relay that tunnels UDP through the server (RFC 9298). With
  `http3ConnectUdpEnabled` on (default `false`), the server advertises `SETTINGS_ENABLE_CONNECT_PROTOCOL` (RFC 9220) and
  handles extended-CONNECT requests with `:protocol=connect-udp`: it opens a UDP socket to the target authority and
  relays datagrams both ways (one HTTP/3 DATA frame per UDP datagram). Other HTTP/3 requests are unaffected. Each tunnel
  established (`INFO`), each refused request or target and each relay failure (`WARN` or `ERROR`) appears in the
  server's log and the dashboard's log, filtered by `logLevel`; a client ending its tunnel is logged only at `DEBUG`.
  **Security: this is an open UDP relay.** When on, the relay target is not restricted, so a client can reach any UDP
  host and port the server can reach (private networks, loopback, and cloud metadata endpoints such as
  `169.254.169.254` included). It is for controlled test environments only: leave it off (the default) and never expose
  an HTTP/3 port with CONNECT-UDP on to untrusted clients.

The `Alt-Svc` advertisement on a TCP response of this page's server:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest":{"path":"/some/path"},"httpResponse":{"body":"some_response_body"}}'
-->

```bash
curl -si "http://localhost:1080/some/path" | grep -i alt-svc
# alt-svc: h3=":18443"; ma=86400
```

## Limitations

- **Experimental status**: the HTTP/3 support is still labelled experimental and may change between releases.
- **Large responses on Linux**: packets the client sends back while a large response downloads can be dropped when the
  UDP receive buffer is small; most clients recover, but some can stall on a response of several megabytes. The server
  does not enlarge its HTTP/3 socket's receive buffer, so it gets the operating system's default.
  - **Fix:** if you serve large HTTP/3 responses from a Linux host, raise the default and the limit on the host
    (`sysctl -w net.core.rmem_default=4194304 net.core.rmem_max=4194304`, and a file in `/etc/sysctl.d/` to keep them
    after a reboot). A Docker container or a Kubernetes pod cannot change them; on Kubernetes set them on the node.
  - **Check:** the `RcvbufErrors` count rises while packets are being dropped. It is the fifth number on the second
    `Udp:` line of `/proc/net/snmp`, read in the server's network namespace. The image has no shell, so read it from a
    container that shares the server's network:
    `docker run --rm --network container:<mock-server-container> alpine grep Udp: /proc/net/snmp`. For the server
    running directly on a host, run `grep Udp: /proc/net/snmp` there.

> [!WARNING]
> **Differs from MockServer.** MockServer asks for a 4 MiB UDP receive buffer on its HTTP/3 port and, on Linux, sends
> and reads packets in batches through Netty's epoll transport; its documentation gives measured stall rates for that
> set-up. This server's QUIC stack (quinn) keeps the operating system's default buffer, so the host settings above
> matter more. See [the divergences](../divergences.md) ("HTTP/3 UDP receive buffer").

## HTTP/3 parity and known differences

Expectation matching, actions (response delays included, which never hold up other HTTP/3 requests), recording,
verification, request and response breakpoints, HTTP chaos profiles, forward proxying, trace-context propagation, mTLS,
MCP (Streamable HTTP, with control-plane authentication), SSE and streamed LLM responses, and gRPC (unary,
server-streaming and bidirectional streaming) work over HTTP/3, as over TCP (HTTP/1.1 and HTTP/2).

### Inherently not applicable over HTTP/3

- **TCP chaos**: QUIC has no TCP RST, FIN or slow-close. HTTP-level chaos profiles (latency, error responses,
  degradation ramps) do work over HTTP/3.
- **WebSocket responses, callbacks and the dashboard WebSocket**: the RFC 6455 HTTP/1.1 Upgrade has no HTTP/3
  equivalent; a WebSocket over HTTP/3 needs RFC 9220 extended CONNECT, which is not implemented. A `webSocketResponse`
  expectation matched over HTTP/3 is answered `501`.
- **HTTP/1.1 framing fixes**: the header-preserving and early-matching steps of the HTTP/1.1 path have no meaning in
  HTTP/3.

### Not yet supported

- **Per-connection dashboard detail**: the dashboard shows the HTTP/3 port and an aggregate active-connection count;
  per-connection detail (remote address, stream count, duration) is not shown.

---

*Derived from MockServer's documentation, [HTTP/3 (QUIC) Support](https://www.mock-server.com/mock_server/http3.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
