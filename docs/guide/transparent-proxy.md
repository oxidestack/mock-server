# Transparent proxy

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/transparent-proxy.md) · [中文](../i18n/zh/guide/transparent-proxy.md) · [Español](../i18n/es/guide/transparent-proxy.md)
<!-- languages:end -->

In transparent proxy mode, mock-server receives connections that were redirected to it on their way somewhere else,
by a firewall rule, a load balancer or a DNS answer, and works out where each was going. It answers the requests an
expectation matches, and forwards the others to that original destination. The application needs no proxy setting
and no change. This page is about the mode itself: how it finds the destination, and how to run it beside an
application in Kubernetes. [Transparent interception](transparent-interception.md) has a recipe for each way of
sending the traffic to it.

The examples follow a checkout application whose pod calls `payments.svc` on port 80 and `api.stripe.com` on port
443; mock-server runs beside it, answers some of the payment calls and passes the rest through.

```mermaid
flowchart LR
    accTitle: A redirected connection reaches mock-server, which answers it or forwards it to its original destination
    A[Checkout app] -->|connect payments.svc:80| R[iptables REDIRECT]
    R -->|to port 1080| M[mock-server]
    M -->|expectation matches| A
    M -->|no match: forward| P[payments.svc:80]
```

## Turn it on

Set `transparentProxyEnabled` to `true`, with the environment variable `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true` or
the system property `-Dmockserver.transparentProxyEnabled=true`. Every connection is then treated as one on its way
to another server: its original destination is resolved as [below](#how-the-destination-is-found), and a request that
matches no expectation is forwarded there.

Expectations are written as for any other request. One that should answer only the payment service's requests names
its host:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/charges",
    "headers": { "Host": ["payments.svc"] }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": "{\"id\": \"ch_1\", \"status\": \"succeeded\"}"
  }
}'
```

The checkout application's `POST http://payments.svc/charges` is then answered by mock-server, and its other calls to
`payments.svc` reach the real service. What the server can do with the traffic is the same as for any proxied
request: [record it](record-and-replay.md), [verify it](proxy-verification.md), or
[break it on purpose](chaos-testing.md).

HTTPS works the same way once the application trusts mock-server's certificate authority: mock-server terminates the
TLS connection, with a certificate for the name the client asked for, and reads the requests inside it
([Transparent interception](transparent-interception.md#trust-the-certificate-authority)).

## Run it beside an application in Kubernetes

In a pod, an init container sets up `iptables` rules that send the pod's outgoing HTTP and HTTPS connections to
mock-server's port, and mock-server runs as a second container of the pod. The init container needs the `NET_ADMIN`
capability; mock-server does not.

```yaml
spec:
  initContainers:
    - name: redirect-to-mock-server
      image: alpine:3.19
      securityContext:
        capabilities:
          add: ["NET_ADMIN"]
      command:
        - sh
        - -c
        - |
          apk add --no-cache iptables
          # first: let mock-server's own connections (user 65532) out, or they come back to it
          iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
          # then: send HTTP and HTTPS to mock-server
          iptables -t nat -A OUTPUT -p tcp --dport 80 -j REDIRECT --to-port 1080
          iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
  containers:
    - name: checkout
      image: checkout:1.4.0
    - name: mock-server
      image: quay.io/oxidestack/mock-server:9.4.1
      env:
        - name: MOCKSERVER_TRANSPARENT_PROXY_ENABLED
          value: "true"
```

The `RETURN` rule for mock-server's own user must come before the `REDIRECT` rules. Without it, the connection
mock-server opens to forward a request is redirected back to mock-server, and the request loops. The image runs as
user 65532, and so does this project's Helm chart (`app.runAsUser`); use the user your mock-server container runs as.

This project's Helm chart does not add the sidecar or the init container: it refuses `sidecar.enabled`. Write them
into the application's pod spec as above, or let the admission webhook add them.

### Add the sidecar with the admission webhook

The repository's admission webhook, `k8s-webhook/`, is a mutating admission webhook: when a pod that asks for it is
created, it adds the init container and the mock-server container to the pod. Its image is not published yet: build it
with `make webhook-image`, push it to your registry, and deploy it with a Service and a
`MutatingWebhookConfiguration` that sends pod creations to its `/inject` path over HTTPS. This project's chart does
not deploy it (it refuses `webhook.enabled`).

A pod asks for the sidecar with an annotation on its template:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
spec:
  template:
    metadata:
      annotations:
        mockserver.org/inject: "true"
    spec:
      containers:
        - name: checkout
          image: checkout:1.4.0
```

The webhook then adds:

- an init container, `mockserver-iptables-init`, in the image `IPTABLES_IMAGE`, with the `RETURN` rule for the user
  `EXCLUDE_UID` and a `REDIRECT` rule for each port of `REDIRECT_PORTS`;
- a container `mockserver-sidecar`, in the image `MOCKSERVER_IMAGE`, running as the user `EXCLUDE_UID`, with
  `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true` and readiness and liveness probes;
- the annotation `mockserver.org/injected: "true"`, so a pod is never changed twice.

It is configured by its environment:

| Variable | Default | What it sets |
| --- | --- | --- |
| `MOCKSERVER_IMAGE` | none useful: always set it | the sidecar's image, `quay.io/oxidestack/mock-server:9.4.1` |
| `IPTABLES_IMAGE` | `alpine:3.19` | the init container's image |
| `MOCKSERVER_PORT` | `1080` | the sidecar's port, and the redirect target |
| `REDIRECT_PORTS` | `80,443` | the ports redirected to the sidecar |
| `EXCLUDE_UID` | `65534` | the sidecar's user, and the user the `RETURN` rule lets out |
| `LOG_LEVEL` | `INFO` | the sidecar's log level |
| `WEBHOOK_PORT` | `8443` | the webhook's own HTTPS port |
| `WEBHOOK_TLS_CERT_FILE`, `WEBHOOK_TLS_KEY_FILE` | `/etc/webhook/tls/tls.crt`, `/etc/webhook/tls/tls.key` | the webhook's certificate and key, which the API server must trust |

Give the `MutatingWebhookConfiguration` `failurePolicy: Ignore` if pods should still start while the webhook is
down, and a `namespaceSelector` (for example the label `mockserver.org/sidecar-injection=enabled`) to limit it to the
namespaces you test in.

## How the destination is found

A redirected connection arrives addressed to mock-server, so the address the client wanted is no longer on it. The
server needs it twice: to match an expectation by host, and to forward the request. A PROXY protocol header, when the
connection carries one, always decides; otherwise the server asks a chain of sources in order and takes the first
answer:

```mermaid
flowchart TD
    accTitle: The order in which mock-server looks for a connection's original destination
    C[A connection arrives] --> H{Starts with a PROXY protocol header?}
    H -->|yes| U[Use the header's destination]
    H -->|no| T{transparentProxyTproxy on?}
    T -->|yes| U2[Use the socket's local address]
    T -->|no| E{eBPF on, and the map has the socket?}
    E -->|yes| U3[Use the map's entry]
    E -->|no| O{SO_ORIGINAL_DST answers?}
    O -->|yes| U4[Use the pre-redirect address]
    O -->|no| K{The conntrack table has the connection?}
    K -->|yes| U6[Use the table's original destination]
    K -->|no| D{The address is one the DNS server handed out?}
    D -->|yes| U5[Use the name it was asked for]
    D -->|no| HH[Use the Host header]
```

### A PROXY protocol header

A load balancer in front of mock-server, such as an AWS Network Load Balancer with `proxy_protocol_v2.enabled`,
HAProxy with `send-proxy` or `send-proxy-v2`, or nginx with `proxy_protocol on`, can prepend a header to each
connection that names the client's address and the address it connected to. With transparent proxy mode on,
mock-server reads such a header, in either version, on the same port (version 1 is a line of text, version 2 binary),
and its destination takes precedence over every other source.

```text
PROXY TCP4 10.0.3.17 10.0.8.40 51744 80\r\n
PROXY TCP6 2001:db8::17 2001:db8::40 51744 443\r\n
PROXY UNKNOWN\r\n
```

- The destination is taken for IPv4 and IPv6 connections. A version 2 `LOCAL` header (a health check), a Unix-socket
  address or `PROXY UNKNOWN` gives none, and the chain goes on.
- A connection that does not start with a header is read as it is: nothing needs configuring.
- After the header, the connection is handled as any other: HTTP/1.1 and HTTP/2 requests are matched and, when none
  matches, forwarded to the header's destination; TLS is terminated; anything else is forwarded as binary, unless a
  binary expectation matches it ([Configuration](configuration.md), `matchBinaryExpectationsWhenProxying`).
- Each request's client address, `remoteAddress` in callbacks and response templates, is the header's source address
  and port, not the load balancer's.

> [!WARNING]
> Anyone who can reach mock-server directly can send a header of their own, and so choose where their requests are
> forwarded and which client address they carry, the control-plane audit log's included. Turn transparent proxy mode
> on only where every connection comes through a load balancer you trust, and set
> [`proxyProtocolTrustedSources`](configuration.md#proxy-protocol-trusted-sources) to that load balancer's address:
> a connection from any other source that starts with a header is then closed.

```text
MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true
MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES=10.0.8.0/24
```

- A destination in a version 1 header must be an IP address of the family the header declares (`TCP4` an IPv4 address,
  `TCP6` an IPv6 one); a host name, or an address of the other family, makes the header malformed, and it is ignored.

### TPROXY

The `iptables` `TPROXY` target delivers a connection without changing its destination, so the socket's local address is
the original destination and nothing has to be looked up. Turn it on with `transparentProxyTproxy=true`, beside
`transparentProxyEnabled`. mock-server then binds its listening socket with `IP_TRANSPARENT`, which needs Linux and
`CAP_NET_ADMIN` in the mock-server container. [Transparent
interception](transparent-interception.md#tproxy-instead-of-redirect) has the rules.

### eBPF socket metadata

A BPF program of yours can record each connection's destination before it is rewritten, in a pinned BPF hash map keyed
by socket cookie, its value the IPv4 address and port (six bytes, network order). With `transparentProxyEbpf=true`,
mock-server reads that map, at `transparentProxyEbpfMapPath` (`/sys/fs/bpf/mockserver_orig_dst` by default). It reads
the map only: loading and attaching the program is yours. It needs Linux and `CAP_BPF`.

### SO_ORIGINAL_DST

On Linux, a connection that an `iptables` or `nftables` `REDIRECT` rule delivered keeps its address from before the
rule, and mock-server reads it with the socket option `SO_ORIGINAL_DST`. This is what answers in the pod
above, on any Linux host with such rules, in the image and in the Linux binary, with no option to set and no
capability in mock-server's container.

### The conntrack table

Where `SO_ORIGINAL_DST` gives no address, on Linux, mock-server looks for the connection in the kernel's
connection-tracking table, `/proc/net/nf_conntrack` (or the legacy `/proc/net/ip_conntrack` where that file is not
readable). An entry that is an established TCP connection from the client's address and port to the original
destination, whose reply comes from mock-server's own address and port, gives that original destination. The table is
read on each such connection, up to 200,000 lines; a missing, unreadable or longer table, or no matching entry, gives
no answer and the chain goes on. An IPv6 address is matched as the text the kernel prints, so an address with a run of
zero groups, such as `::1`, finds no entry.

### A DNS answer

When mock-server's own [DNS server](dns.md) is on (`dnsEnabled=true`) and answers a query for a name with an
address, it remembers which name it gave that address for. A client that then connects to that address is taken to
want that name, so matching and forwarding work by name although the client connected by address. Every source above
comes first, so a real redirected destination always wins; the name is resolved again when the request is forwarded.

### The Host header

When nothing else answers, the destination is the request's `Host` header; for HTTPS, the `Host` header of the
request inside the TLS connection. HTTP clients always send it.

### Tunnels inside a redirected connection

A client that sends `CONNECT`, or a SOCKS request, on a redirected connection (because `HTTPS_PROXY` also points at
the redirected port, for example) is handled as on any other connection: mock-server opens the tunnel to itself,
matches the requests inside it, and forwards the ones nothing matches to the host and port the `CONNECT` or SOCKS
request named, not to the original destination. The same holds when `proxyRemoteHost` is set.

## Where it works

| Where | What finds the destination | Note |
| --- | --- | --- |
| a Kubernetes pod with `iptables` `REDIRECT` | `SO_ORIGINAL_DST`, then the `Host` header | the pattern above |
| behind AWS NLB, HAProxy or nginx with the PROXY protocol | the PROXY protocol header | detected on its own |
| a Linux host with `iptables` or `nftables` rules | `SO_ORIGINAL_DST`, then the `Host` header | |
| a cloud route that sends a subnet's traffic to it | the `Host` header | unless the host also redirects |
| macOS, BSD, Windows | a DNS answer, then the `Host` header | the kernel sources are Linux's |

[Transparent interception](transparent-interception.md) has these and more, each as a recipe.

## Limits

- **The kernel sources need Linux.** TPROXY, eBPF, `SO_ORIGINAL_DST` and the conntrack table are Linux's; on other systems the server finds
  the destination from its DNS answers and the `Host` header.
- **Something else has to redirect the traffic.** mock-server does not add firewall rules itself: an init container,
  the admission webhook, or your host's configuration does.
- **Capabilities.** `NET_ADMIN` for whatever installs the `iptables` rules; `CAP_NET_ADMIN` in mock-server's own
  container only with TPROXY; `CAP_BPF` with eBPF.

## Reference

| Property | Environment variable | Default | Effect |
| --- | --- | --- | --- |
| `transparentProxyEnabled` | `MOCKSERVER_TRANSPARENT_PROXY_ENABLED` | `false` | treat every connection as redirected: resolve its original destination and forward unmatched requests there |
| `transparentProxyTproxy` | `MOCKSERVER_TRANSPARENT_PROXY_TPROXY` | `false` | bind with `IP_TRANSPARENT` and read the destination from the socket's local address; Linux, `CAP_NET_ADMIN` |
| `transparentProxyEbpf` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF` | `false` | read the destination from a pinned BPF map; Linux, `CAP_BPF` |
| `transparentProxyEbpfMapPath` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH` | `/sys/fs/bpf/mockserver_orig_dst` | the map's path |
| `proxyProtocolTrustedSources` | `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES` | empty (any source) | the only sources a PROXY protocol header is accepted from |

## Where to go next

| To | Read |
| --- | --- |
| send traffic to mock-server from a host, a network, a cloud or CI | [Transparent interception](transparent-interception.md) |
| put mock-server in front of a dependency without redirecting anything | [Chaos proxy in Kubernetes](chaos-kubernetes.md), [Isolating a single service](isolating-single-service.md) |
| add latency and errors to the intercepted traffic | [Chaos testing](chaos-testing.md) |
