# Transparent proxy

How mock-server intercepts outbound HTTP(S) traffic transparently, with no application or proxy-configuration change:
the transparent proxy mode, the strategies that recover a connection's original destination, and deploying it as a
sidecar.

mock-server can run as a **transparent proxy** that intercepts outbound HTTP(S) traffic with **no application code or
proxy-configuration changes**. It works on any Linux host — containers, VMs, or bare metal — using `iptables`/eBPF
interception; running it as a **Kubernetes sidecar** is the most common deployment, but not the only one (it also fronts
traffic behind an AWS NLB / HAProxy or as an OS-level proxy on a host — see [Deployment
contexts](#deployment-contexts)).

**This page is about the interception mechanism** — *how* traffic transparently reaches mock-server — independent of
what mock-server then does with it (mock, record, or inject faults). If you instead want to inject faults into real
upstream calls using **explicit** Kubernetes routing (swapping a Service, setting `HTTP_PROXY`, or a sidecar with a
fixed remote host), see [Chaos proxy in Kubernetes](chaos-kubernetes.md).

## Transparent proxy mode

When `transparentProxyEnabled` is set to `true`, mock-server treats all incoming HTTP connections as proxy requests.
Instead of requiring clients to send explicit HTTP CONNECT requests or configure proxy settings, it uses the `Host`
header from each request to determine the forwarding target.

This works with Linux `iptables` REDIRECT rules that redirect outbound traffic to mock-server's port, making the
interception completely transparent to the application.

### How it works

1.  An init container sets up iptables rules to redirect outbound HTTP/HTTPS traffic to mock-server's port
2.  mock-server resolves the original destination using a multi-strategy chain (first match wins), in this priority
    order:
    1.  **TPROXY (IP_TRANSPARENT)**: on Linux, the TPROXY iptables target preserves the original destination as the
        socket's local address. Enabled with `transparentProxyTproxy=true`.
    2.  **eBPF socket metadata**: reads the pre-NAT destination from a pinned BPF map keyed by socket cookie (populated
        by an external BPF program). Enabled with `transparentProxyEbpf=true`.
    3.  **SO_ORIGINAL_DST**: on Linux, reads the pre-REDIRECT destination via a socket option — an O(1) alternative to
        the conntrack table scan.
    4.  **Linux conntrack**: MockServer reads the original destination from the kernel conntrack table
        (`/proc/net/nf_conntrack`); this server does not (below).
    5.  **DNS-intent**: if the client resolved a hostname via mock-server's own DNS server and then connected to the
        returned IP, mock-server recovers the intended hostname from the DNS answer it handed out — so matching and
        forwarding work by name. Active only when the DNS server is enabled.
    6.  **Host header fallback**: if no other strategy resolves the destination, mock-server reads the `Host` header
        from the HTTP request.

    (A PROXY protocol v1 / v2 header, when sent by a fronting load balancer such as AWS NLB, HAProxy, or nginx, is
    detected and consumed earlier in the pipeline — before this chain runs.)
3.  If an expectation matches, mock-server returns the mock response
4.  Otherwise, mock-server forwards the request to the original target

> [!WARNING]
> **Differs from MockServer.** This server does not read the kernel conntrack table: after TPROXY, eBPF and
> `SO_ORIGINAL_DST` it goes on to DNS-intent and the `Host` header. On Linux `SO_ORIGINAL_DST` answers for every
> connection an iptables `REDIRECT` rule delivers, which is the case conntrack covers. See [the
> divergences](../divergences.md) ("Transparent proxy: conntrack resolver").

A client that sends a `CONNECT` or SOCKS request on an intercepted connection (for example because `HTTPS_PROXY` points
at the redirected port) is handled as on any other connection: mock-server opens the tunnel to itself, matches the
requests inside it against expectations, and forwards those that match none to the host and port the `CONNECT` or SOCKS
request names. The original destination is used only for requests that are not tunnelled. The same applies with
`proxyRemoteHost` set.

### Configuration

| Property | Default | Description |
|----|----|----|
| `transparentProxyEnabled` | `false` | Enable transparent proxy mode |
| `transparentProxyTproxy` | `false` | Enable TPROXY (IP_TRANSPARENT) original-destination resolution. Requires Linux and `CAP_NET_ADMIN`. Used together with `transparentProxyEnabled`. |
| `transparentProxyEbpf` | `false` | Enable eBPF socket-metadata original-destination resolution. Requires Linux and `CAP_BPF`. mock-server reads the pinned BPF map only — an external BPF program must populate it. Used together with `transparentProxyEnabled`. |
| `transparentProxyEbpfMapPath` | `/sys/fs/bpf/mockserver_orig_dst` | Path to the pinned BPF map read by the eBPF resolver (a hash map keyed by socket cookie). Only used when `transparentProxyEbpf` is `true`. |

Environment variables: `MOCKSERVER_TRANSPARENT_PROXY_ENABLED`, `MOCKSERVER_TRANSPARENT_PROXY_TPROXY`,
`MOCKSERVER_TRANSPARENT_PROXY_EBPF`, `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH`

### Iptables init container example

Add an init container to your Pod spec to redirect outbound traffic to mock-server:

```yaml
initContainers:
  - name: iptables-init
    image: alpine:3.19
    securityContext:
      capabilities:
        add: ["NET_ADMIN"]
    command:
      - sh
      - -c
      - |
        # RETURN first -- exclude mock-server's own egress (UID 65532) to prevent redirect loop.
        # The UID must match the user mock-server runs as (65532 in this image and this project's chart).
        iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
        # Then REDIRECT HTTP and HTTPS to mock-server
        iptables -t nat -A OUTPUT -p tcp --dport 80 -j REDIRECT --to-port 1080
        iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
```

## Helm chart

> [!WARNING]
> **Not in this server.** This project's chart (`charts/mock-server`) has no sidecar or webhook yet: it refuses
> `sidecar.enabled` and `webhook.enabled`. MockServer's own chart runs this image
> ([Installation](installation.md#kubernetes)), and its sidecar values below work with it; the excluded UID is then the
> chart's `app.runAsUser`, 65534 by default.

MockServer's Helm chart includes sidecar configuration values:

```yaml
sidecar:
  enabled: false
  transparentProxy: false
  iptables:
    enabled: false
    excludeUid: 65534   # must match app.runAsUser to prevent redirect loop
```

When `sidecar.transparentProxy` is `true`, the chart sets `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true` in the deployment.

When `sidecar.iptables.enabled` is `true`, the chart renders an init container that adds a UID-based RETURN rule (to
exclude the server's own egress) before any REDIRECT rules, preventing an infinite redirect loop. The `excludeUid` must
match `app.runAsUser` (both default to 65534).

## Automatic sidecar injection (admission webhook)

Instead of manually adding the sidecar container and iptables init container to every Deployment, you can enable
MockServer's **admission webhook**. The webhook is a `MutatingAdmissionWebhook` that automatically injects the
MockServer transparent-proxy sidecar and iptables init container into pods that opt in.

### How it works

1.  Enable the webhook in the Helm chart: `--set webhook.enabled=true`
2.  Label the target namespace: `kubectl label namespace my-namespace mockserver.org/sidecar-injection=enabled`
3.  Annotate pods that should receive the sidecar: `mockserver.org/inject: "true"`
4.  When a pod is created in a labelled namespace with the opt-in annotation, the webhook injects:
    - An iptables init container (with UID-exclusion loop avoidance)
    - A mock-server sidecar container (with `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`)
    - An idempotency marker annotation (`mockserver.org/injected: "true"`) to prevent double-injection

### Enabling the webhook

> [!WARNING]
> **Not in this server** (yet). This project has its own webhook (`k8s-webhook/`, built by `make webhook-image`), which
> answers as MockServer's does, but its image is not published and this project's chart has no `webhook` values. Until
> it is, use MockServer's chart and webhook image as below; the webhook injects the sidecar image its chart passes it
> (`MOCKSERVER_IMAGE`).

MockServer's webhook image (`mockserver/mockserver-webhook`) is published to Docker Hub, GHCR
(`ghcr.io/mock-server/mockserver-webhook`) and ECR Public by MockServer's release pipeline. Install MockServer's chart
with the webhook enabled:

```bash nocheck
# Install with the admission webhook enabled
helm install mockserver oci://ghcr.io/mock-server/charts/mockserver \
  --set webhook.enabled=true

# Or with cert-manager for TLS (if cert-manager is installed)
helm install mockserver oci://ghcr.io/mock-server/charts/mockserver \
  --set webhook.enabled=true \
  --set webhook.certManager.enabled=true
```

To build this project's webhook image from this repository:

```sh
make webhook-image
```

### Annotating pods

Add the `mockserver.org/inject: "true"` annotation to your pod template:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-app
spec:
  template:
    metadata:
      annotations:
        mockserver.org/inject: "true"
    spec:
      containers:
        - name: my-app
          image: my-app:latest
```

### Webhook values

```yaml
webhook:
  enabled: false              # enable the admission webhook
  failurePolicy: Ignore       # Ignore = pods created even if webhook is down
  sidecar:
    iptablesImage: "alpine:3.19"
    serverPort: 1080
    redirectPorts: "80,443"
    runAsUser: 65534           # must match the UID exclusion for loop avoidance
    logLevel: "INFO"
  certManager:
    enabled: false             # use cert-manager instead of self-signed TLS
  namespaceSelector: {}        # default: mockserver.org/sidecar-injection=enabled
```

The webhook uses `failurePolicy: Ignore` by default so pods are created normally if the webhook is unavailable. TLS is
bootstrapped automatically via a self-signed CA (Helm post-install hook that generates a CA, creates a TLS Secret, and
patches the caBundle into the MutatingWebhookConfiguration) or via cert-manager if `webhook.certManager.enabled=true`.

## Original destination resolution

**What "the original destination" is, and why it must be recovered:** it is the host and port the client was actually
trying to reach (for example `api.stripe.com:443`). Because transparent interception redirects the connection to
mock-server's own address, the original destination is overwritten — so by the time the request arrives, mock-server no
longer knows where the client meant to go. It must **recover** the original destination to do two things: match an
expectation by host, and forward the request on to the real upstream.

mock-server uses a pluggable, ordered chain of strategies to resolve the original destination of transparently
intercepted connections. The first strategy that returns a result wins; if none do, mock-server falls back to the `Host`
header. The strategies below are listed in the real priority order mock-server applies them: TPROXY, then eBPF, then
SO_ORIGINAL_DST, then conntrack (MockServer only), then DNS-intent, then the Host header. A PROXY protocol header, when
present, is detected and consumed earlier in the pipeline — before this resolver chain runs.

### PROXY protocol (v1 and v2) — resolved before the chain

When mock-server is deployed behind a load balancer that prepends PROXY protocol headers (e.g., AWS Network Load
Balancer with `proxy_protocol_v2.enabled`, HAProxy with `send-proxy` / `send-proxy-v2`, nginx with `proxy_protocol on`),
mock-server automatically detects and parses the header to extract the original destination address. Both the v1 (text)
and v2 (binary) formats are recognised on the same listener -- mock-server dispatches on the first byte.

The PROXY protocol v1 header is a single ASCII line prepended to the TCP connection:

```text
PROXY TCP4 192.168.1.1 93.184.216.34 56324 80\r\n
PROXY TCP6 2001:db8::1 2001:db8::2 56324 443\r\n
PROXY UNKNOWN\r\n
```

The PROXY protocol v2 header is a 12-byte binary signature followed by the version/command byte, the
address-family/transport byte, a 2-byte address-block length, and the address block. mock-server extracts the
destination for the PROXY command on the INET (IPv4) and INET6 families; LOCAL (health-check) headers and UNIX-socket
families are consumed and resolution falls through to the next strategy.

**Key points:**

- **No configuration needed** -- detection is automatic when `transparentProxyEnabled` is `true`
- **Fail-safe** -- if the first bytes are not a PROXY header, they pass through unchanged
- **The rest of the connection is handled as usual** -- once the header is read, what follows it is detected as on any
  other connection: HTTP/1.1 and HTTP/2 requests are matched against expectations (and forwarded to the header's
  destination when none matches), TLS is terminated, and anything else is forwarded as binary (a binary message that
  matches a binary expectation is answered by mock-server instead; see
  [matchBinaryExpectationsWhenProxying](configuration.md)). A `CONNECT` request opens a tunnel to mock-server itself, as
  on any other connection, so the requests inside it are matched against expectations and, when none matches, forwarded
  to the host the `CONNECT` names, not to the header's destination
- **The client address is the header's source** -- the remote address of each request on the connection (as callbacks
  and response templates see it, as `request.remoteAddress`) is the source address and port the header names, not the
  load balancer's address, and a binary proxy listener is given that address as the client's
- **Trust** -- a client that can reach mock-server directly can send its own PROXY header and name any source and
  destination, choosing where its traffic is forwarded and which source address its requests carry, including the source
  recorded in the control-plane audit log, so only enable `transparentProxyEnabled` where the connections come through a
  load balancer you trust

### Strategy 1: TPROXY (IP_TRANSPARENT)

The highest-priority strategy. On Linux, the TPROXY iptables target (enabled with `transparentProxyTproxy=true`)
preserves the original destination as the socket's local address, so mock-server reads it directly with no table lookup.
Requires the `CAP_NET_ADMIN` capability.

### Strategy 2: eBPF socket metadata

An **eBPF socket-metadata** strategy (enable with `transparentProxyEbpf=true`): an external BPF program records the
original destination in a pinned BPF map keyed by socket cookie, which mock-server reads (Linux, `CAP_BPF`; mock-server
reads the map only — it does not load the BPF program). Automatic init-container injection is available via the
Kubernetes [admission webhook](#automatic-sidecar-injection-admission-webhook).

### Strategy 3: SO_ORIGINAL_DST getsockopt

On Linux, mock-server reads the pre-REDIRECT destination via the `SO_ORIGINAL_DST` socket option — an O(1) alternative
to the conntrack table scan. It works in this server's image and its Linux binary. `CAP_NET_ADMIN` is needed by whatever
installs the iptables rule (for example the init container), not by the mock-server container itself.

### Strategy 4: Linux conntrack

> [!WARNING]
> **Differs from MockServer.** This server does not read the kernel conntrack table: after TPROXY, eBPF and
> `SO_ORIGINAL_DST` it goes on to DNS-intent and the `Host` header. On Linux `SO_ORIGINAL_DST` answers for every
> connection an iptables `REDIRECT` rule delivers, which is the case conntrack covers. See [the
> divergences](../divergences.md) ("Transparent proxy: conntrack resolver").

On Linux with the `nf_conntrack` kernel module loaded, MockServer reads the original destination of intercepted
connections from `/proc/net/nf_conntrack`. This provides accurate target resolution even when the Host header is absent
or incorrect.

**Requirements:**

- **Linux only** -- on other OSes, mock-server gracefully falls back to the next strategy
- **nf_conntrack module** -- must be loaded and `/proc/net/nf_conntrack` must be readable
- **iptables REDIRECT** -- the rule must use `-j REDIRECT`
- **NET_ADMIN capability** -- required for the iptables init container

### Strategy 5: DNS-intent

When mock-server's own DNS server is enabled and answers a query (an A/AAAA record mapping a hostname to an IP), it
records that `answered IP → hostname` mapping. If a client then connects to that IP (DNS-steering: the name was pointed
at mock-server), this strategy recovers the intended hostname so expectation matching and forwarding work by name even
though the client connected by IP.

It runs after SO_ORIGINAL_DST (and, in MockServer, conntrack), so a real iptables-REDIRECT original destination always
wins; DNS-intent only fills the gap when they return nothing. The recovered hostname is resolved by the downstream
forwarding logic, and the server's existing loop-prevention header guards against a DNS-to-self loop.

### Strategy 6: Host header fallback

If no other strategy resolves the destination, mock-server reads the `Host` header from the HTTP request. This always
works but requires a valid Host header.

## Deployment contexts

The resolver chain supports multiple deployment patterns. For a full catalogue of every mechanism that can deliver
traffic to mock-server for transparent interception — including OS firewall rules, DNS steering, cloud route tables,
browser proxy, and CI networks — see [Transparent interception](transparent-interception.md).

| Context | Resolution Strategy | Notes |
|----|----|----|
| Kubernetes sidecar with iptables REDIRECT | SO_ORIGINAL_DST, then Host header | Standard sidecar pattern |
| Behind AWS NLB / HAProxy (PROXY protocol) | PROXY protocol v1 / v2 | Automatic detection, no config needed |
| OS-level transparent proxy | SO_ORIGINAL_DST, then Host header | iptables on host |
| Cloud route-based interception | Host header fallback | When original-dst is not available |

## Limitations

- **Linux only for the kernel strategies** -- TPROXY, eBPF and SO_ORIGINAL_DST need Linux. On other OSes, the
  transparent proxy falls back to DNS-intent and Host-header resolution.
- **iptables not automatic without the webhook** -- without the [admission
  webhook](#automatic-sidecar-injection-admission-webhook), an init container or external mechanism must configure
  traffic redirection manually. With the webhook enabled, iptables rules are injected automatically.
- **SO_ORIGINAL_DST and TPROXY need Linux** -- these kernel-level strategies require Linux, and `CAP_NET_ADMIN` for the
  iptables rules. TPROXY also needs `CAP_NET_ADMIN` in the mock-server container itself, because mock-server binds its
  listening socket with `IP_TRANSPARENT`; SO_ORIGINAL_DST does not. The eBPF socket-metadata strategy is also available
  (it reads a pinned BPF map populated by an external BPF program; requires `CAP_BPF`).

## Related pages

- [Transparent interception](transparent-interception.md) — ready-to-use iptables REDIRECT / TPROXY recipes for routing real traffic through
  mock-server
- [Chaos testing](chaos-testing.md) — inject latency and errors into the traffic this in-path proxy intercepts
- [Isolating a single service](isolating-single-service.md) — use mock-server as a reverse proxy to isolate one service
  for testing or debugging

---

*Derived from MockServer's documentation, [Transparent Proxy (Sidecar & Host-level Interception)](https://www.mock-server.com/mock_server/service_mesh.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
