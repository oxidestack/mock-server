# Transparent interception

The ways to deliver traffic to mock-server for transparent interception, from OS firewall rules to cloud route tables,
each with the strategy that recovers the original destination.

mock-server's L7 mock and chaos engine can be reached through many different delivery mechanisms. Two things must be
true for transparent interception to work:

1.  **Traffic must reach mock-server** — covered by this page. Mechanisms range from OS firewall rules to cloud route
    tables.
2.  **mock-server must recover the original destination** — that is, work out which host and port the client was
    *actually* trying to reach. Transparent interception redirects the connection to mock-server's own address, which
    overwrites the original target, so mock-server has to reconstruct it before it can match an expectation by host or
    forward the request on to the real upstream. [Transparent proxy](transparent-proxy.md) explains the resolver chain that does this (PROXY
    protocol v1/v2, then TPROXY, eBPF, SO_ORIGINAL_DST, DNS-intent, and Host header fallback).

This page catalogues the delivery mechanisms — (1) above. For each mechanism, the relevant resolver strategy from (2) is
noted so you can check whether it is implemented or future work.

**One prerequisite applies to all mechanisms:** `transparentProxyEnabled` must be set to `true` (environment variable
`MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`). Without this flag, mock-server does not treat incoming connections as
transparent-proxy requests.

## Resolver chain summary

When a connection arrives, mock-server resolves the original destination through an ordered chain. The first strategy
that succeeds wins; if none succeed, mock-server falls back to the `Host` header. The rows below are listed in the real
priority order mock-server applies them. (A PROXY protocol header, when present, is detected and consumed earlier in the
pipeline, before this resolver chain runs.) See [Transparent
proxy](transparent-proxy.md#original-destination-resolution) for full details.

> [!WARNING]
> **Differs from MockServer.** This server does not read the kernel conntrack table. Where MockServer would fall back to
> conntrack after an iptables or nftables `REDIRECT`, this server reads the same original destination with
> `SO_ORIGINAL_DST`, which answers for every connection such a rule redirects on Linux; the recipes below name
> `SO_ORIGINAL_DST` where MockServer's page names conntrack. See [the divergences](../divergences.md) ("Transparent
> proxy: conntrack resolver").

| Priority | Strategy | Status | When it applies |
|----|----|----|----|
| — | PROXY protocol v1 / v2 | Implemented | Resolved earlier in the pipeline (before the chain) — load balancer (AWS NLB, HAProxy, nginx) prepends a PROXY header to the TCP connection |
| 1 | TPROXY (IP_TRANSPARENT) | Implemented | Linux TPROXY iptables target; enable with `transparentProxyTproxy=true` (needs Linux and `CAP_NET_ADMIN`) |
| 2 | eBPF socket metadata | Implemented | Reads a pinned BPF map (populated by an external BPF program) keyed by socket cookie; enable with `transparentProxyEbpf=true` (Linux, `CAP_BPF`) |
| 3 | SO_ORIGINAL_DST getsockopt | Implemented | Linux; O(1). Works in this server's image and Linux binary |
| 4 | Linux conntrack | Not in this server | MockServer only: iptables/nftables REDIRECT on Linux with `nf_conntrack` loaded; here SO_ORIGINAL_DST covers it |
| 5 | DNS-intent | Implemented | Client resolved via mock-server's DNS server (`dnsEnabled=true`) and connected to the returned IP |
| 6 | Host header fallback | Implemented | Always available — requires a valid `Host` header in the HTTP request |

## Kubernetes and containers

### Kubernetes sidecar with iptables REDIRECT (recommended)

This is the primary Kubernetes interception pattern. An init container writes iptables REDIRECT rules in the Pod's
network namespace; mock-server resolves the original destination with SO_ORIGINAL_DST. The [Transparent
proxy](transparent-proxy.md) page covers this pattern in full, including the Helm chart values (`sidecar.enabled`,
`sidecar.transparentProxy`, `sidecar.iptables.enabled`) and the UID-exclusion loop-avoidance rule. Do not duplicate that
setup here; refer to it instead.

**Resolver used:** SO_ORIGINAL_DST, then Host header fallback.

### DaemonSet node-level interception

A DaemonSet runs mock-server on every node and the host-network iptables rules redirect all traffic from selected Pods.
The node-level rules use `iptables -t nat -A PREROUTING -p tcp --dport 80 -j REDIRECT --to-port 1080` applied in the
host network namespace. This is more invasive than the sidecar pattern — it affects all Pods on the node unless tightly
scoped by `-m set --match-set` or an equivalent cgroup filter.

**Resolver used:** SO_ORIGINAL_DST, then Host header fallback.

**Limitation:** requires `hostNetwork: true` and `NET_ADMIN` capability on the DaemonSet Pod. Platform security policies
(PSA/PSP) may block this.

### Istio / Envoy VirtualService routing

In a service mesh that already runs Envoy sidecars (Istio, AWS App Mesh), you do not need iptables rules or transparent
proxy mode at all. Deploy mock-server as a normal Kubernetes Deployment and Service, then use an Istio `VirtualService`
to route specific hostnames or paths to mock-server's Service instead of the real backend. mock-server receives explicit
HTTP requests with a valid Host header; no transparent interception is involved.

```yaml
apiVersion: networking.istio.io/v1beta1
kind: VirtualService
metadata:
  name: route-to-mockserver
spec:
  hosts:
    - payments.svc
  http:
    - route:
        - destination:
            host: mockserver
            port:
              number: 1080
```

**Resolver used:** Host header (the mesh passes the original Host through). `transparentProxyEnabled` is **not** needed
for this pattern — mock-server operates as a normal HTTP service.

### Docker Compose and Testcontainers (CI network)

In a Docker Compose network or a Testcontainers network, set mock-server as the default gateway for one or more
services. Containers in the network send their default-route traffic through mock-server.

```yaml
services:
  mockserver:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    environment:
      MOCKSERVER_TRANSPARENT_PROXY_ENABLED: "true"
    networks:
      test-net:
        ipv4_address: 192.168.100.1

  app-under-test:
    image: myapp:latest
    networks:
      test-net:
    # Add a default route through MockServer:
    # gateway option is Docker-compose-network-level, set below.

networks:
  test-net:
    driver: bridge
    ipam:
      config:
        - subnet: 192.168.100.0/24
          gateway: 192.168.100.1
```

When the application connects to an external host, the container's TCP SYN exits through mock-server. mock-server must
run iptables rules on the host or inside the container to REDIRECT traffic to its own listener port. SO_ORIGINAL_DST
then provides the original destination.

**Resolver used:** SO_ORIGINAL_DST (if iptables REDIRECT is applied), otherwise Host header fallback. DNS-intent applies
if `dnsEnabled=true` and the app resolves through mock-server's DNS port.

**Note:** Automatic iptables injection into Docker bridges requires running Docker with sufficient host privileges. In
standard Testcontainers usage, the simpler approach is to configure the application's `HTTP_PROXY`/`HTTPS_PROXY` to
point at mock-server — see the [OS / host](#os--host) section below.

### EBPF original-destination resolution

mock-server can resolve the original destination from an **eBPF** map: an external BPF program (which you deploy, e.g.
via an init container) records the pre-NAT destination keyed by socket cookie in a pinned BPF map, and mock-server reads
it. Enable with `transparentProxyEbpf=true` and point `transparentProxyEbpfMapPath` at the pinned map (default
`/sys/fs/bpf/mockserver_orig_dst`). Requires Linux and `CAP_BPF`. mock-server only *reads* the map — it does not load or
attach the BPF program. Automatic sidecar + init-container injection is available via the admission webhook
([Transparent proxy](transparent-proxy.md#automatic-sidecar-injection-admission-webhook)).

## OS / Host

### System proxy environment variables (simplest)

mock-server is a standards-compliant HTTP/HTTPS proxy. If the application honours `HTTP_PROXY`, `HTTPS_PROXY`, and
`NO_PROXY`, no firewall rules are needed — just point those variables at mock-server. No `transparentProxyEnabled` is
required; this is explicit proxy mode, not transparent mode.

```sh
export HTTP_PROXY=http://localhost:1080
export HTTPS_PROXY=http://localhost:1080
export NO_PROXY=localhost,127.0.0.1
```

For JVM applications:

```sh
java -Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080 \
     -Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080 \
     -jar myapp.jar
```

For Node.js applications that use the `global-agent` package:

```sh
GLOBAL_AGENT_HTTP_PROXY=http://localhost:1080 node -r global-agent/bootstrap myapp.js
```

**Resolver used:** not applicable — mock-server receives explicit CONNECT or proxy requests with the target in the
request line. No transparent-proxy resolver is needed.

### PAC file

A Proxy Auto-Configuration (PAC) file returned by mock-server (or a static file server) tells browsers and applications
which proxy to use for which URLs. Set the system or browser proxy settings to use `http://your-host/proxy.pac`. This is
useful when you want to selectively route only certain hostnames through mock-server.

```javascript
function FindProxyForURL(url, host) {
  if (shExpMatch(host, "*.example.com")) {
    return "PROXY localhost:1080";
  }
  return "DIRECT";
}
```

**Resolver used:** not applicable — explicit proxy mode.

### Local DNS redirection with mock-server's DNS server

mock-server includes a built-in DNS server. When enabled, it answers A/AAAA queries and records the hostname-to-IP
mapping in the DNS-intent registry. If the client then connects to the IP that mock-server returned, the DNS-intent
resolver recovers the original hostname for matching and forwarding — without any iptables rules.

Enable the DNS server:

```sh
MOCKSERVER_DNS_ENABLED=true
MOCKSERVER_DNS_PORT=53   # or a non-privileged port such as 5053
```

Point the host (or container) at mock-server's DNS port:

```text
# /etc/resolv.conf
nameserver 127.0.0.1
```

Or with `dnsmasq`, forward a specific domain:

```text
server=/example.com/127.0.0.1#5053
```

**Resolver used:** DNS-intent (primary), then Host header fallback. This works on Linux, macOS, and Windows — no
iptables required.

**Requirement:** `dnsEnabled=true` must be set so mock-server's DNS server starts. System property (or `-D` on the
command line): `mockserver.dnsEnabled`. Environment variable: `MOCKSERVER_DNS_ENABLED`. Port: `MOCKSERVER_DNS_PORT`. The
default of `0` binds an OS-assigned ephemeral port, which is unusable for DNS-client configuration — always set a fixed
port (e.g. `53` with the needed privileges, or a non-privileged port like `5053` fronted by dnsmasq). If mock-server
cannot open that port, because another resolver already uses it or the process may not bind it, mock-server does not
start and reports the port and the cause; see [Configuration](configuration.md).

### Linux iptables / nftables REDIRECT

On Linux, redirect outbound traffic on the host to mock-server's port. This is the host-level equivalent of the
Kubernetes sidecar pattern.

```sh
# Exclude mock-server's own egress to avoid a redirect loop. The UID must match
# the user mock-server runs as (this image and this project's chart: 65532).
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
# Redirect HTTP and HTTPS to mock-server
iptables -t nat -A OUTPUT -p tcp --dport 80  -j REDIRECT --to-port 1080
iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
```

With nftables:

```text
table ip nat {
  chain output {
    type nat hook output priority -100;
    meta skuid 65532 return
    tcp dport { 80, 443 } redirect to :1080
  }
}
```

**Resolver used:** SO_ORIGINAL_DST, then Host header fallback.

**Loop avoidance:** always exclude mock-server's egress UID before adding REDIRECT rules. See [Transparent
proxy](transparent-proxy.md) for the full explanation.

**TPROXY (IP_TRANSPARENT):** the TPROXY iptables target (`-j TPROXY`) is a more efficient alternative to REDIRECT
because it preserves the original destination as the socket's local address, with no socket-option or table lookup.
mock-server supports it: set `transparentProxyTproxy=true` (environment variable
`MOCKSERVER_TRANSPARENT_PROXY_TPROXY=true`) in addition to `transparentProxyEnabled=true`. It requires Linux and the
`CAP_NET_ADMIN` capability, plus TPROXY rules in the mangle table and a policy-routing rule, for example:

```sh
ip route add local 0.0.0.0/0 dev lo table 100
ip rule add fwmark 1 lookup 100
iptables -t mangle -A PREROUTING -p tcp --dport 80 \
  -j TPROXY --tproxy-mark 0x1/0x1 --on-port 1080
```

If TPROXY is not enabled, mock-server falls back to SO_ORIGINAL_DST then the Host header, so REDIRECT-based setups
continue to work unchanged.

### MacOS / BSD pf rdr

On macOS and other BSDs, use `pf` packet filter redirect rules. The kernel resolvers are Linux-only; on macOS,
mock-server falls back to the Host header resolver.

```text
# /etc/pf.anchors/mockserver
rdr pass on lo0 proto tcp from any to any port 80  -> 127.0.0.1 port 1080
rdr pass on lo0 proto tcp from any to any port 443 -> 127.0.0.1 port 1080
```

```sh
sudo pfctl -f /etc/pf.anchors/mockserver -e
```

**Note:** loading the anchor file directly (as above) replaces the entire active pf ruleset — fine for a dev machine,
but for shared/production hosts include the anchor in `/etc/pf.conf` (`anchor "mockserver"` + `load anchor "mockserver"
from "/etc/pf.anchors/mockserver"`) and reload with `pfctl -f /etc/pf.conf` to preserve your other rules.

**Resolver used:** Host header fallback (SO_ORIGINAL_DST is Linux-only).

**Limitation:** without an SO_ORIGINAL_DST equivalent, the original IP destination is not available — only the Host
header. For HTTPS this means mock-server must perform SNI-based TLS termination (which it does) and trust the SNI
hostname as the forwarding target. This works correctly for modern HTTPS clients that send SNI.

### Windows netsh portproxy

On Windows, `netsh interface portproxy` redirects TCP connections on a local port to mock-server.

```text
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=80  connectaddress=127.0.0.1 connectport=1080
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=443 connectaddress=127.0.0.1 connectport=1080
```

**Resolver used:** Host header fallback (the kernel resolvers are Linux-only).

**Alternative:** `WinDivert` or similar user-space packet capture tools can intercept connections and rewrite
destination addresses, but they require native drivers not included in mock-server. Using `HTTP_PROXY` / `HTTPS_PROXY`
environment variables is the simpler, cross-platform alternative on Windows.

### Connect() interposition (LD_PRELOAD / proxychains)

Tools such as `proxychains-ng` or a custom `LD_PRELOAD` library intercept the `connect()` system call and redirect
connections through a proxy without changing application code or environment variables. mock-server accepts connections
from these tools in its standard HTTP proxy mode — no transparent proxy flag needed.

```text
# proxychains4 config (/etc/proxychains4.conf or ~/.proxychains/proxychains4.conf)
[ProxyList]
http 127.0.0.1 1080

# Run the application through proxychains
proxychains4 curl https://api.example.com/data
```

**Resolver used:** not applicable — explicit proxy mode. mock-server receives a CONNECT request with the target address.

## Network and cloud (subnet-level interception)

The following patterns intercept traffic for entire subnets or VPCs without per-host configuration. They all rely on the
resolver chain for original-destination recovery — typically PROXY protocol (when the load balancer prepends it) or Host
header fallback (when it does not).

### AWS — NLB with PROXY protocol v2

An AWS Network Load Balancer (NLB) target group can prepend a PROXY protocol v2 header to each connection by setting the
target-group attribute `proxy_protocol_v2.enabled=true`. The header carries the original source and destination IP and
port.

Register mock-server (EC2 instance or ECS task) in such a target group. mock-server automatically detects and parses the
PROXY protocol v2 header — no additional configuration is needed beyond `transparentProxyEnabled=true`.

**Resolver used:** PROXY protocol v2 (implemented, automatic detection).

**Not supported — AWS Gateway Load Balancer (GWLB):** GWLB delivers traffic via GENEVE encapsulation (UDP 6081), not as
a TCP stream with a PROXY header. mock-server does not implement GENEVE decapsulation, so the GWLB appliance pattern is
not currently usable. Use an NLB with PROXY protocol v2, or the VPC route-table pattern below.

### AWS — VPC route table with source/dest check disabled

For HTTP/HTTPS traffic without a GWLB, deploy mock-server on an EC2 instance with source/dest check disabled (so it
accepts packets not addressed to its own IP). Add a route table entry sending the target CIDR to mock-server's ENI as
the next hop. mock-server receives the original TCP connections; the original destination is available from the `Host`
header (or from SO_ORIGINAL_DST if running Linux iptables NAT in the appliance itself).

**Resolver used:** SO_ORIGINAL_DST (if NAT rules are set up on the mock-server instance) or Host header fallback.

### GCP — custom static route

In Google Cloud, create a custom static route with `--next-hop-instance` pointing at a mock-server VM (or with
`--next-hop-ilb` for an Internal Load Balancer fronting a mock-server managed instance group). Traffic from selected
source ranges is forwarded to mock-server.

```sh
gcloud compute routes create intercept-to-mockserver \
  --network=my-vpc \
  --destination-range=0.0.0.0/0 \
  --next-hop-instance=mockserver-vm \
  --next-hop-instance-zone=us-central1-a \
  --priority=900
```

**Resolver used:** PROXY protocol v2 (if an ILB or HAProxy fronts mock-server and is configured to send it), otherwise
Host header fallback.

**Note:** with `--next-hop-instance`, the mock-server VM must enable IP forwarding (`sysctl -w net.ipv4.ip_forward=1`)
and have iptables/nftables REDIRECT rules steering the forwarded packets to mock-server's listener port — otherwise
routed traffic is forwarded onward and never reaches mock-server. The same applies to the AWS ENI and Azure UDR
virtual-appliance patterns.

### Azure — User-Defined Route (virtual appliance)

In Azure, create a User-Defined Route (UDR) in a route table with next-hop type `VirtualAppliance` and the next-hop IP
address set to mock-server's private IP. Attach the route table to the subnet. IP forwarding must be enabled on
mock-server's NIC.

**Resolver used:** PROXY protocol v2 (if a load balancer in front of mock-server is configured to emit it), otherwise
Host header fallback.

### Generic default gateway / NAT instance

On any network, you can place mock-server as the default gateway for a test subnet. All traffic from clients in that
subnet egresses through mock-server. This is the generic pattern for physical labs, private cloud, and on-premises
environments.

**Resolver used:** SO_ORIGINAL_DST (if the mock-server host applies iptables NAT REDIRECT to steer traffic to its own
listener port) or Host header fallback.

### Network DNS returning mock-server's IP

Configure the network's recursive resolver to return mock-server's IP address for specific domains (split-horizon DNS or
DNS override). Clients resolve the target hostname, receive mock-server's IP, and connect directly. If mock-server's own
DNS server (`dnsEnabled=true`) is the authoritative source that clients query, the DNS-intent resolver recovers the
hostname. If an external resolver is substituted, mock-server relies on the Host header.

**Resolver used:** DNS-intent (when clients resolve through mock-server's DNS server) or Host header fallback (when an
upstream resolver substitutes the IP).

## Browser and CI

### Browser proxy / PAC

Set the browser's proxy configuration to route traffic through mock-server. All major browsers support manual proxy
settings and PAC files. For automated browser testing (Selenium, Playwright, Puppeteer), pass the proxy via launch
options:

```text
# Chromium / Chrome
chromium --proxy-server="http://localhost:1080"

# Firefox via geckodriver
--proxy-type=manual --proxy-http=localhost:1080 --proxy-ssl=localhost:1080
```

**Resolver used:** not applicable — explicit proxy mode (CONNECT requests for HTTPS, proxied GET for HTTP).

### CI network alias / gateway

In CI pipelines (GitHub Actions, Buildkite, GitLab CI), start mock-server as a service container. Configure the
application or test runner to use `HTTP_PROXY=http://mockserver:1080` or set mock-server as the network gateway for the
job's Docker network. The service container approach (explicit proxy env) requires no firewall rules and works on any CI
platform.

```yaml
# GitHub Actions: service container approach
services:
  mockserver:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - 1080:1080

steps:
  - name: Run tests
    env:
      HTTP_PROXY: http://localhost:1080
      HTTPS_PROXY: http://localhost:1080
    run: mvn test
```

**Resolver used:** not applicable — explicit proxy mode.

## Cross-cutting prerequisites

### TLS trust (universal prerequisite for HTTPS)

Transparent HTTPS interception requires the client to trust mock-server's Certificate Authority (CA). mock-server
dynamically generates leaf certificates signed by its CA. The CA's public certificate must be added to the client's
trust store before any HTTPS connection is intercepted.

Obtain mock-server's CA certificate one of these ways ([HTTPS and TLS](tls.md) has the full story):

- **Default CA** — the bundled CA public certificate, the same as MockServer's, is built into the server; in this
  repository it is `src/tls/CertificateAuthorityCertificate.pem` (in MockServer's jar,
  `org/mockserver/socket/CertificateAuthorityCertificate.pem`).
- **Dynamically-generated CA** — when `dynamicallyCreateCertificateAuthorityCertificate=true`, mock-server writes the
  generated CA certificate to the directory given by `directoryToSaveDynamicSSLCertificate`; read it from there.
- **Custom CA** — if you supplied your own via `certificateAuthorityCertificate`, use that file.

Add the CA certificate to a JVM trust store:

```sh
keytool -import -alias mockserver-ca \
  -file mockserver-ca.pem \
  -keystore $JAVA_HOME/lib/security/cacerts \
  -storepass changeit -noprompt
```

Add it to the system trust store on Debian/Ubuntu:

```sh
cp mockserver-ca.pem /usr/local/share/ca-certificates/mockserver-ca.crt
update-ca-certificates
```

This prerequisite applies to every mechanism that intercepts HTTPS — whether sidecar iptables, OS pf redirect, cloud
route table, or browser proxy. It is the one change that cannot be avoided for HTTPS interception.

### Redirect-loop avoidance (all firewall-based mechanisms)

When iptables or pf rules redirect outbound traffic to mock-server, mock-server's own egress traffic must be excluded
from the rules. Otherwise mock-server's forwarding connections loop back into itself. The standard approach on Linux is
a UID-based RETURN rule:

```sh
# Add BEFORE the REDIRECT rules. Replace 65532 with mock-server's actual run UID.
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
```

See [Transparent proxy](transparent-proxy.md) for the full iptables init container example and MockServer's Helm chart
`sidecar.iptables.excludeUid` value.

## Capability matrix

One row per delivery mechanism. "Original-dst strategy" shows which resolver strategy the mechanism relies on.

| Mechanism | Platform | Traffic reaches mock-server via | Original-dst strategy | Root / privilege | TLS-trust required | Infra-change scope |
|----|----|----|----|----|----|----|
| HTTP_PROXY / HTTPS_PROXY env | Any | Explicit HTTP proxy (CONNECT for HTTPS) | Not applicable — explicit proxy mode | None | Yes (for HTTPS) | Per process / container |
| JVM -Dhttp.proxyHost | Any | Explicit HTTP proxy | Not applicable — explicit proxy mode | None | Yes (for HTTPS) | Per JVM process |
| PAC file | Any | Explicit HTTP proxy | Not applicable — explicit proxy mode | None | Yes (for HTTPS) | Per browser / system proxy setting |
| proxychains / LD_PRELOAD | Linux / macOS | Explicit SOCKS / HTTP proxy (CONNECT) | Not applicable — explicit proxy mode | None (LD_PRELOAD) or install step | Yes (for HTTPS) | Per process invocation |
| Local DNS steering (mock-server DNS server) | Any (DNS-capable) | Direct TCP to mock-server's IP (as returned by its DNS) | DNS-intent (implemented) | Privileged port 53 or non-privileged alternative port | Yes (for HTTPS) | Per host DNS config |
| Kubernetes sidecar + iptables REDIRECT | Linux (Kubernetes) | iptables NAT REDIRECT in Pod netns | SO_ORIGINAL_DST | NET_ADMIN in init container | Yes (for HTTPS) | Per Pod |
| Kubernetes DaemonSet node-level | Linux (Kubernetes) | iptables NAT REDIRECT in host netns | SO_ORIGINAL_DST | NET_ADMIN + hostNetwork | Yes (for HTTPS) | Per node (all Pods unless scoped) |
| Istio / Envoy VirtualService | Kubernetes with Istio | Service mesh routing (Envoy proxy) | Host header (explicit, no transparent proxy needed) | None (mesh control plane) | Yes (for HTTPS) | Per VirtualService / namespace |
| Docker Compose default gateway | Linux (Docker) | Docker bridge default route | SO_ORIGINAL_DST (if iptables REDIRECT applied) or Host header | Host privilege for bridge + iptables | Yes (for HTTPS) | Per Compose network |
| Linux iptables / nftables REDIRECT (host) | Linux | NAT REDIRECT to mock-server port | SO_ORIGINAL_DST | root / CAP_NET_ADMIN | Yes (for HTTPS) | Per host |
| macOS / BSD pf rdr | macOS / BSD | pf redirect rule | Host header fallback (SO_ORIGINAL_DST is Linux-only) | root (pfctl) | Yes (for HTTPS) | Per host |
| Windows netsh portproxy | Windows | netsh TCP redirect | Host header fallback (SO_ORIGINAL_DST is Linux-only) | Administrator | Yes (for HTTPS) | Per host |
| AWS NLB (PROXY protocol v2) | AWS | NLB target group with proxy_protocol_v2.enabled | PROXY protocol v2 (implemented, automatic) | AWS network admin | Yes (for HTTPS) | Per target group / subnet |
| AWS VPC route table (ENI next-hop) | AWS | VPC route → mock-server ENI | Host header fallback (or SO_ORIGINAL_DST if iptables applied on the mock-server EC2) | AWS network admin | Yes (for HTTPS) | Per VPC / subnet |
| GCP custom static route | GCP | VPC route → mock-server VM / ILB | PROXY protocol v2 (if ILB/HAProxy configured) or Host header | GCP network admin | Yes (for HTTPS) | Per VPC / subnet |
| Azure UDR (Virtual Appliance) | Azure | Route table → mock-server NIC | PROXY protocol v2 (if load balancer configured) or Host header | Azure network admin | Yes (for HTTPS) | Per VNet subnet |
| Generic default gateway / NAT instance | Any network | Default route via mock-server host | SO_ORIGINAL_DST (if iptables REDIRECT on the mock-server host) or Host header | Network admin | Yes (for HTTPS) | Per subnet |
| Network DNS override (split-horizon) | Any | Direct TCP (DNS returns mock-server IP) | DNS-intent (if mock-server DNS server) or Host header | DNS admin | Yes (for HTTPS) | Per DNS zone / domain |
| Browser proxy / launch flag | Any | Explicit HTTP proxy (CONNECT for HTTPS) | Not applicable — explicit proxy mode | None | Yes (for HTTPS) | Per browser instance |
| CI service container + HTTP_PROXY | Any (CI) | Explicit HTTP proxy | Not applicable — explicit proxy mode | None | Yes (for HTTPS) | Per CI job |

---

*Derived from MockServer's documentation, [Transparent Interception Recipes](https://www.mock-server.com/mock_server/transparent_interception_recipes.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
