# Transparent interception

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/transparent-interception.md) · [中文](../i18n/zh/guide/transparent-interception.md) · [Español](../i18n/es/guide/transparent-interception.md)
<!-- languages:end -->

The ways to send an application's outgoing traffic through mock-server without changing the application: a proxy
setting, a firewall rule on the host, a sidecar in the pod, a route in the cloud network, a DNS answer. Each recipe
says what mock-server needs to be set to, and how it then finds where each connection was going. How it finds that is
on [Transparent proxy](transparent-proxy.md).

The examples follow the checkout application of that page, which calls `payments.svc` and `api.stripe.com`, with an
expectation that answers its `POST /charges` to `payments.svc`:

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

## Choose a way

The ways fall into two kinds:

- **The application uses mock-server as its proxy.** It sends each request, or a `CONNECT` for HTTPS, with the
  destination in it. Nothing has to be recovered, and transparent proxy mode stays off. This is the simplest kind,
  and works wherever the application honours a proxy setting.
- **The traffic is redirected to mock-server.** A firewall rule, a route, a load balancer or a DNS answer sends the
  connection to mock-server instead of its destination. Set `transparentProxyEnabled=true`
  (`MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`), so that mock-server recovers the destination.

```mermaid
flowchart TD
    accTitle: Choosing how to send an application's traffic through mock-server
    Q{Does the application honour a proxy setting?} -->|yes| P[Proxy settings: HTTP_PROXY, JVM properties, PAC]
    Q -->|no| K{Where does it run?}
    K -->|Kubernetes pod| S[Sidecar with iptables REDIRECT]
    K -->|Linux host| I[iptables or nftables REDIRECT]
    K -->|macOS, Windows| D[mock-server's DNS server, or pf, netsh]
    K -->|a cloud subnet| L[NLB with PROXY protocol, or a route]
```

| Way | Platform | Needs | Destination from | Scope |
| --- | --- | --- | --- | --- |
| [`HTTP_PROXY`, `HTTPS_PROXY`](#proxy-environment-variables) | any | nothing | the request | a process or container |
| [JVM proxy properties](#java-applications) | any | nothing | the request | a JVM |
| [PAC file](#a-pac-file) | any | nothing | the request | a browser or system |
| [browser launch flag](#browsers-under-test) | any | nothing | the request | a browser |
| [CI service container](#ci-pipelines) | any CI | nothing | the request | a job |
| [proxychains](#proxychains) | Linux, macOS | an install | the request | one command |
| [mock-server's DNS server](#mock-servers-dns-server) | any | port 53, or a forwarder | a DNS answer | a host's resolver |
| [`iptables`, `nftables`](#linux-iptables-or-nftables) | Linux | root | `SO_ORIGINAL_DST` | a host |
| [TPROXY](#tproxy-instead-of-redirect) | Linux | root; `CAP_NET_ADMIN` for mock-server | the socket's address | a host |
| [pf](#macos-and-bsd-pf) | macOS, BSD | root | the `Host` header | a host |
| [netsh portproxy](#windows-netsh) | Windows | Administrator | the `Host` header | a host |
| [Pod sidecar](#a-sidecar-in-the-pod) | Kubernetes | `NET_ADMIN` in an init container | `SO_ORIGINAL_DST` | a pod |
| [DaemonSet](#every-pod-on-a-node) | Kubernetes | `NET_ADMIN`, `hostNetwork` | `SO_ORIGINAL_DST` | a node |
| [Istio `VirtualService`](#istio) | Kubernetes with Istio | mesh configuration | the request | a host name |
| [Compose gateway](#docker-compose-gateway) | Docker on Linux | host privileges | `SO_ORIGINAL_DST` | a network |
| [eBPF](#ebpf) | Linux | `CAP_BPF`, a BPF program | the BPF map | a host or pod |
| [AWS NLB](#aws-network-load-balancer) | AWS | network admin | the PROXY protocol header | a target group |
| [AWS route table](#aws-route-table) | AWS | network admin | the `Host` header, or `SO_ORIGINAL_DST` | a subnet |
| [GCP route](#google-cloud-route) | GCP | network admin | the `Host` header, or a PROXY header | a VPC |
| [Azure route](#azure-user-defined-route) | Azure | network admin | the `Host` header, or a PROXY header | a subnet |
| [Default gateway](#a-default-gateway) | any network | network admin | `SO_ORIGINAL_DST`, or the `Host` header | a subnet |
| [Network DNS](#network-dns) | any | DNS admin | a DNS answer, or the `Host` header | a zone |

For HTTPS, every way needs the application to [trust mock-server's certificate
authority](#trust-the-certificate-authority); every firewall rule needs to [let mock-server's own traffic
out](#keep-mock-servers-own-traffic-out).

## Proxy settings

The application sends its requests to mock-server and names their destination itself. mock-server matches them, and
forwards what nothing matches.

### Proxy environment variables

Most HTTP clients read `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY`:

```sh
export HTTP_PROXY=http://localhost:1080
export HTTPS_PROXY=http://localhost:1080
export NO_PROXY=localhost,127.0.0.1
```

`curl` honours them, and so does its `-x` option. The checkout application's payment call is answered by the
expectation above:

```bash status=201
curl -i -x http://localhost:1080 -X POST http://payments.svc/charges -d '{"amount": 1999}'
```

```text
HTTP/1.1 201 Created
connection: keep-alive
content-length: 37

{"id": "ch_1", "status": "succeeded"}
```

### Java applications

The JVM reads its own properties, not the variables:

```sh
java -Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080 \
     -Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080 \
     -jar checkout.jar
```

Node.js's own `http` module reads neither; the `global-agent` package adds the variables to it:

```sh
GLOBAL_AGENT_HTTP_PROXY=http://localhost:1080 node -r global-agent/bootstrap checkout.js
```

### A PAC file

A proxy auto-configuration file sends only some hosts through mock-server. Serve it from any web server and set the
system's or the browser's proxy configuration URL to it:

```javascript
function FindProxyForURL(url, host) {
  if (host === "payments.svc" || shExpMatch(host, "*.stripe.com")) {
    return "PROXY localhost:1080";
  }
  return "DIRECT";
}
```

### Browsers under test

Selenium, Playwright and Puppeteer pass a proxy to the browser they start:

```text
chromium --proxy-server="http://localhost:1080"
```

### CI pipelines

Start mock-server as a service container and give the test step the proxy variables. No firewall rule is needed, so
this works on any CI:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.4.0
    ports:
      - 1080:1080

steps:
  - name: Run tests
    env:
      HTTP_PROXY: http://localhost:1080
      HTTPS_PROXY: http://localhost:1080
    run: mvn test
```

### proxychains

`proxychains-ng` intercepts the `connect()` calls of the program it starts, and sends them through mock-server as
`CONNECT` requests:

```text
# ~/.proxychains/proxychains.conf
[ProxyList]
http 127.0.0.1 1080
```

```sh
proxychains4 ./checkout
```

## On a host

From here on the traffic is redirected, so mock-server runs with `transparentProxyEnabled=true`.

### Linux iptables or nftables

Redirect the host's outgoing HTTP and HTTPS to mock-server, after letting mock-server's own user out. mock-server reads
each connection's destination with `SO_ORIGINAL_DST`:

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
iptables -t nat -A OUTPUT -p tcp --dport 80  -j REDIRECT --to-port 1080
iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
```

The same with `nftables`:

```text
table ip nat {
  chain output {
    type nat hook output priority -100;
    meta skuid 65532 return
    tcp dport { 80, 443 } redirect to :1080
  }
}
```

### TPROXY instead of REDIRECT

The `TPROXY` target delivers a connection without rewriting its destination, so mock-server reads it from the socket
itself. Set `transparentProxyTproxy=true` beside `transparentProxyEnabled=true`, give mock-server `CAP_NET_ADMIN`
(it binds its port with `IP_TRANSPARENT`), and route marked packets to the local host:

```sh
ip route add local 0.0.0.0/0 dev lo table 100
ip rule add fwmark 1 lookup 100
iptables -t mangle -A PREROUTING -p tcp --dport 80 -j TPROXY --tproxy-mark 0x1/0x1 --on-port 1080
```

Connections that still arrive through a `REDIRECT` rule are resolved with `SO_ORIGINAL_DST` as before.

### macOS and BSD pf

`pf` redirects with `rdr` rules. The kernel sources are Linux's, so mock-server takes the destination from the
`Host` header:

```text
# /etc/pf.anchors/mock-server
rdr pass on lo0 proto tcp from any to any port 80  -> 127.0.0.1 port 1080
rdr pass on lo0 proto tcp from any to any port 443 -> 127.0.0.1 port 1080
```

```sh
sudo pfctl -f /etc/pf.anchors/mock-server -e
```

Loading the anchor file like this replaces the whole active rule set, which suits a development machine. On a shared
host, add `anchor "mock-server"` and `load anchor "mock-server" from "/etc/pf.anchors/mock-server"` to
`/etc/pf.conf` and reload it with `sudo pfctl -f /etc/pf.conf`.

### Windows netsh

`netsh interface portproxy` forwards a local port to mock-server; the destination comes from the `Host` header:

```text
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=80  connectaddress=127.0.0.1 connectport=1080
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=443 connectaddress=127.0.0.1 connectport=1080
```

Tools that rewrite packets on Windows, such as WinDivert, need drivers mock-server does not include. The proxy
variables are the simpler choice there.

### mock-server's DNS server

mock-server has a DNS server. Point a host's resolver at it, and give it a DNS expectation that answers each name
you want intercepted, `payments.svc` here, with an `A` record of mock-server's own address ([Mocking DNS](dns.md)).
When a client then connects to that address, mock-server knows from its answer which name the client wanted. No
firewall rule is needed, on any operating system:

```sh
MOCKSERVER_DNS_ENABLED=true MOCKSERVER_DNS_PORT=5053 MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true \
  mock-server run -p 1080
```

Give it a fixed port: the default, `0`, takes any free port, which no resolver can be pointed at. Port 53 needs the
privilege to bind it; a free port above 1024 needs a forwarder in front, such as `dnsmasq` for one domain:

```text
server=/payments.svc/127.0.0.1#5053
```

or the whole host's resolver, when mock-server listens on 53:

```text
# /etc/resolv.conf
nameserver 127.0.0.1
```

When mock-server cannot bind its DNS port, because another resolver holds it or the process may not bind it, it does
not start, and says which port and why.

## In containers and Kubernetes

### A sidecar in the pod

An init container redirects the pod's outgoing traffic to a mock-server container of the same pod, which reads each
destination with `SO_ORIGINAL_DST`. [Transparent proxy](transparent-proxy.md#run-it-beside-an-application-in-kubernetes)
has the pod spec, and the admission webhook that adds both containers to a pod that asks for them.

### Every pod on a node

A DaemonSet runs mock-server on each node, with `hostNetwork: true` and `NET_ADMIN`, and `iptables` rules in the node's
network namespace redirect the pods' traffic:

```sh
iptables -t nat -A PREROUTING -p tcp --dport 80 -j REDIRECT --to-port 1080
```

This reaches every pod on the node unless the rule is narrowed, with `-m set --match-set` or a cgroup match. Pod
security admission may refuse `hostNetwork` and `NET_ADMIN`.

### Istio

In a mesh that already routes through Envoy, route a host to a plain mock-server Deployment and Service with a
`VirtualService`. The mesh keeps the `Host` header, so mock-server receives ordinary requests and transparent proxy
mode stays off:

```yaml
apiVersion: networking.istio.io/v1beta1
kind: VirtualService
metadata:
  name: payments-to-mock-server
spec:
  hosts:
    - payments.svc
  http:
    - route:
        - destination:
            host: mock-server
            port:
              number: 1080
```

### Docker Compose gateway

In a Compose network, make mock-server's container the network's gateway, so that the other containers' traffic
leaves through it:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.4.0
    environment:
      MOCKSERVER_TRANSPARENT_PROXY_ENABLED: "true"
    networks:
      test-net:
        ipv4_address: 192.168.100.1
  checkout:
    image: checkout:1.4.0
    networks:
      - test-net

networks:
  test-net:
    driver: bridge
    ipam:
      config:
        - subnet: 192.168.100.0/24
          gateway: 192.168.100.1
```

Traffic that passes through the gateway still has to be redirected to mock-server's port, by `iptables` rules on the
host or in the container, which needs host privileges; `SO_ORIGINAL_DST` then gives the destination. With
Testcontainers, the proxy variables are simpler.

### eBPF

A BPF program you deploy, for example from an init container, records each connection's destination before it is
rewritten, in a pinned map keyed by socket cookie; mock-server reads it with `transparentProxyEbpf=true`, from
`transparentProxyEbpfMapPath` (`/sys/fs/bpf/mockserver_orig_dst` by default). It needs Linux and `CAP_BPF`, and loads
no program itself.

## In a network or a cloud

These send a whole subnet's traffic to mock-server, with nothing set up on the clients.

### AWS Network Load Balancer

Put mock-server, on an EC2 instance or an ECS task, in a target group with the attribute
`proxy_protocol_v2.enabled=true`. The load balancer then prepends a PROXY protocol header to each connection, with the
client's and the destination's addresses, and mock-server reads it with no further setting. Set
[`proxyProtocolTrustedSources`](configuration.md#proxy-protocol-trusted-sources) to the addresses the load balancer
connects from, and no other source can send a header. With client IP preservation on, the target sees the client's
address, not the balancer's, so the list cannot name the balancer: turn preservation off for the target group, or limit
who can reach the port with a security group.

AWS Gateway Load Balancer delivers traffic in GENEVE packets over UDP port 6081, not as TCP connections, and
mock-server does not decapsulate GENEVE: use a Network Load Balancer or a route table.

### AWS route table

Run mock-server on an EC2 instance with the source/destination check turned off, so it accepts packets addressed to
others, and route the target range to its network interface. mock-server takes the destination from the `Host`
header, or from `SO_ORIGINAL_DST` when the instance redirects the traffic with `iptables`.

### Google Cloud route

A custom static route sends a range to a mock-server VM, or to an internal load balancer in front of a group of them:

```sh
gcloud compute routes create payments-to-mock-server \
  --network=test-vpc \
  --destination-range=10.20.0.0/16 \
  --next-hop-instance=mock-server-vm \
  --next-hop-instance-zone=us-east1-b \
  --priority=900
```

The destination comes from a PROXY protocol header when a load balancer or HAProxy in front sends one, else from the
`Host` header.

### Azure user-defined route

A route table entry with next-hop type `VirtualAppliance` and mock-server's private address, attached to the subnet,
with IP forwarding on mock-server's network interface. The destination comes as in Google Cloud.

### A default gateway

On any network, make mock-server's host the test subnet's default gateway or NAT instance. The destination comes from
`SO_ORIGINAL_DST` when the host redirects the traffic to mock-server's port, else from the `Host` header.

> [!IMPORTANT]
> Whenever a route makes mock-server's host the next hop (a route table, a static route, a user-defined route, a
> gateway), the host must forward packets (`sysctl -w net.ipv4.ip_forward=1`) and redirect them to mock-server's port
> with `iptables` or `nftables`. Otherwise it passes them on and mock-server never sees them.

### Network DNS

The network's resolver answers mock-server's address for some names (a split-horizon zone or an override). When the
clients ask mock-server's own DNS server, it knows the name from its answer; when another resolver hands out the
address, the destination comes from the `Host` header.

## Trust the certificate authority

mock-server answers HTTPS with certificates it makes for each name, signed by its certificate authority. Every way
on this page that carries HTTPS needs the application to trust that authority; it is the one change interception
cannot avoid. Get the certificate the server is using:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

The server also writes it to `mockserver-ca.pem` in its working directory at start, and logs the path. The
certificate is the built-in authority by default, one the server generates with
`dynamicallyCreateCertificateAuthorityCertificate=true` (or `mock-server run --proxy-setup`), or yours with
`certificateAuthorityCertificate` ([HTTPS and TLS](tls.md)). Add it to a JVM:

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem \
  -cacerts -storepass changeit -noprompt
```

or to a Debian or Ubuntu system:

```sh
sudo cp mock-server-ca.pem /usr/local/share/ca-certificates/mock-server-ca.crt
sudo update-ca-certificates
```

## Keep mock-server's own traffic out

When a firewall rule redirects outgoing traffic to mock-server, mock-server's own connections, the ones it opens to
forward requests, must not be redirected, or they come back to it and loop. On Linux, let the user mock-server runs as
out first, before any `REDIRECT` rule:

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
```

The image runs as user 65532; use the user your mock-server runs as.

## Where to go next

| To | Read |
| --- | --- |
| understand how the destination is found, and run the sidecar | [Transparent proxy](transparent-proxy.md) |
| proxy, record and verify traffic | [Getting started proxying](proxy.md), [Record and replay](record-and-replay.md) |
| answer DNS queries for the names you redirect | [DNS](dns.md) |
| break the intercepted traffic on purpose | [Chaos testing](chaos-testing.md) |
