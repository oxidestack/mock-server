# 无需改动应用的流量拦截

<!-- languages:begin -->
[English](../../../guide/transparent-interception.md) · [Русский](../../ru/guide/transparent-interception.md) · **中文** · [Español](../../es/guide/transparent-interception.md)
<!-- languages:end -->
<!-- translation of docs/guide/transparent-interception.md: 9ba8dc32d66f -->

在不改动应用的前提下，把应用的出站流量送经 mock-server 的各种方式：代理设置、主机上的防火墙规则、Pod 中的 sidecar、云网络中的路由、DNS 应答。
每个方案都说明 mock-server 需要如何设置，以及它随后如何找出每个连接原本要去的地方。它如何找出这一点，见[透明代理](transparent-proxy.md)。

示例沿用该页面的结账应用，它调用 `payments.svc` 和 `api.stripe.com`，并带有一个应答其发往 `payments.svc` 的 `POST /charges` 的期望：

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

## 选择方式

这些方式分为两类：

- **应用把 mock-server 用作它的代理。** 它发送每个请求，或为 HTTPS 发送 `CONNECT`，其中带有目标地址。无需恢复任何东西，透明代理模式保持关闭。这是最简单的一类，
  凡是应用遵守代理设置的地方都能用。
- **流量被重定向到 mock-server。** 防火墙规则、路由、负载均衡器或 DNS 应答把连接送到 mock-server，而不是它的目标。设置 `transparentProxyEnabled=true`
  （`MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`），使 mock-server 恢复目标地址。

```mermaid
flowchart TD
    accTitle: 选择如何让应用的流量经过 mock-server
    Q{应用是否遵守代理设置？} -->|是| P[代理设置：HTTP_PROXY、JVM 属性、PAC]
    Q -->|否| K{它运行在哪里？}
    K -->|Kubernetes Pod| S[带 iptables REDIRECT 的 sidecar]
    K -->|Linux 主机| I[iptables 或 nftables REDIRECT]
    K -->|macOS、Windows| D[mock-server 的 DNS 服务器，或 pf、netsh]
    K -->|云子网| L[带 PROXY 协议的 NLB，或路由]
```

| 方式 | 平台 | 需要 | 目标地址来自 | 范围 |
| --- | --- | --- | --- | --- |
| [`HTTP_PROXY`、`HTTPS_PROXY`](#代理环境变量) | 任意 | 无 | 请求 | 一个进程或容器 |
| [JVM 代理属性](#java-应用) | 任意 | 无 | 请求 | 一个 JVM |
| [PAC 文件](#pac-文件) | 任意 | 无 | 请求 | 浏览器或系统 |
| [浏览器启动标志](#被测浏览器) | 任意 | 无 | 请求 | 一个浏览器 |
| [CI 服务容器](#ci-流水线) | 任意 CI | 无 | 请求 | 一个作业 |
| [proxychains](#proxychains) | Linux、macOS | 需要安装 | 请求 | 一条命令 |
| [mock-server 的 DNS 服务器](#mock-server-的-dns-服务器) | 任意 | 端口 53，或转发器 | DNS 应答 | 主机的解析器 |
| [`iptables`、`nftables`](#linux-iptables-或-nftables) | Linux | root | `SO_ORIGINAL_DST` | 一台主机 |
| [TPROXY](#用-tproxy-代替-redirect) | Linux | root；mock-server 需要 `CAP_NET_ADMIN` | 套接字的地址 | 一台主机 |
| [pf](#macos-和-bsd-pf) | macOS、BSD | root | `Host` 头 | 一台主机 |
| [netsh portproxy](#windows-netsh) | Windows | 管理员 | `Host` 头 | 一台主机 |
| [Pod sidecar](#pod-中的-sidecar) | Kubernetes | init 容器中的 `NET_ADMIN` | `SO_ORIGINAL_DST` | 一个 Pod |
| [DaemonSet](#节点上的每个-pod) | Kubernetes | `NET_ADMIN`、`hostNetwork` | `SO_ORIGINAL_DST` | 一个节点 |
| [Istio `VirtualService`](#istio) | 带 Istio 的 Kubernetes | 服务网格配置 | 请求 | 一个主机名 |
| [Compose 网关](#docker-compose-网关) | Linux 上的 Docker | 主机特权 | `SO_ORIGINAL_DST` | 一个网络 |
| [eBPF](#ebpf) | Linux | `CAP_BPF`、一个 BPF 程序 | BPF 映射 | 一台主机或一个 Pod |
| [AWS NLB](#aws-network-load-balancer) | AWS | 网络管理员 | PROXY 协议头 | 一个目标组 |
| [AWS 路由表](#aws-路由表) | AWS | 网络管理员 | `Host` 头，或 `SO_ORIGINAL_DST` | 一个子网 |
| [GCP 路由](#google-cloud-路由) | GCP | 网络管理员 | `Host` 头，或 PROXY 头 | 一个 VPC |
| [Azure 路由](#azure-用户定义路由) | Azure | 网络管理员 | `Host` 头，或 PROXY 头 | 一个子网 |
| [默认网关](#默认网关) | 任意网络 | 网络管理员 | `SO_ORIGINAL_DST`，或 `Host` 头 | 一个子网 |
| [网络 DNS](#网络-dns) | 任意 | DNS 管理员 | DNS 应答，或 `Host` 头 | 一个区域 |

对于 HTTPS，每种方式都需要应用[信任 mock-server 的证书颁发机构](#信任证书颁发机构)；每条防火墙规则都需要[让 mock-server 自己的流量放行](#让-mock-server-自己的流量不被重定向)。

## 代理设置

应用把请求发送给 mock-server，并自己指明它们的目标。mock-server 对它们进行匹配，并转发没有匹配项的请求。

### 代理环境变量

大多数 HTTP 客户端读取 `HTTP_PROXY`、`HTTPS_PROXY` 和 `NO_PROXY`：

```sh
export HTTP_PROXY=http://localhost:1080
export HTTPS_PROXY=http://localhost:1080
export NO_PROXY=localhost,127.0.0.1
```

`curl` 遵守它们，其 `-x` 选项也一样。结账应用的支付调用由上面的期望应答：

```bash status=201
curl -i -x http://localhost:1080 -X POST http://payments.svc/charges -d '{"amount": 1999}'
```

```text
HTTP/1.1 201 Created
connection: keep-alive
content-length: 37

{"id": "ch_1", "status": "succeeded"}
```

### Java 应用

JVM 读取它自己的属性，而不是这些变量：

```sh
java -Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080 \
     -Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080 \
     -jar checkout.jar
```

Node.js 自带的 `http` 模块两者都不读取；`global-agent` 包为它添加这些变量：

```sh
GLOBAL_AGENT_HTTP_PROXY=http://localhost:1080 node -r global-agent/bootstrap checkout.js
```

### PAC 文件

代理自动配置文件只把部分主机送经 mock-server。从任意 Web 服务器提供它，并把系统或浏览器的代理配置 URL 设为它：

```javascript
function FindProxyForURL(url, host) {
  if (host === "payments.svc" || shExpMatch(host, "*.stripe.com")) {
    return "PROXY localhost:1080";
  }
  return "DIRECT";
}
```

### 被测浏览器

Selenium、Playwright 和 Puppeteer 会把代理传给它们所启动的浏览器：

```text
chromium --proxy-server="http://localhost:1080"
```

### CI 流水线

把 mock-server 作为服务容器启动，并给测试步骤提供代理变量。不需要防火墙规则，因此在任何 CI 上都能用：

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.3.0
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

`proxychains-ng` 拦截它所启动程序的 `connect()` 调用，并把它们作为 `CONNECT` 请求送经 mock-server：

```text
# ~/.proxychains/proxychains.conf
[ProxyList]
http 127.0.0.1 1080
```

```sh
proxychains4 ./checkout
```

## 在主机上

从这里开始流量是被重定向的，所以 mock-server 以 `transparentProxyEnabled=true` 运行。

### Linux iptables 或 nftables

在放行 mock-server 自己的用户之后，把主机的出站 HTTP 和 HTTPS 重定向到 mock-server。mock-server 用 `SO_ORIGINAL_DST` 读取每个连接的目标地址：

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
iptables -t nat -A OUTPUT -p tcp --dport 80  -j REDIRECT --to-port 1080
iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
```

用 `nftables` 同样可以做到：

```text
table ip nat {
  chain output {
    type nat hook output priority -100;
    meta skuid 65532 return
    tcp dport { 80, 443 } redirect to :1080
  }
}
```

### 用 TPROXY 代替 REDIRECT

`TPROXY` 目标在不改写连接目标地址的情况下投递连接，因此 mock-server 直接从套接字读取它。在 `transparentProxyEnabled=true` 之外再设置 `transparentProxyTproxy=true`，
给 mock-server `CAP_NET_ADMIN`（它用 `IP_TRANSPARENT` 绑定端口），并把带标记的数据包路由到本地主机：

```sh
ip route add local 0.0.0.0/0 dev lo table 100
ip rule add fwmark 1 lookup 100
iptables -t mangle -A PREROUTING -p tcp --dport 80 -j TPROXY --tproxy-mark 0x1/0x1 --on-port 1080
```

仍通过 `REDIRECT` 规则到达的连接，照旧用 `SO_ORIGINAL_DST` 解析。

### macOS 和 BSD pf

`pf` 用 `rdr` 规则进行重定向。内核源码属于 Linux，因此 mock-server 从 `Host` 头获取目标地址：

```text
# /etc/pf.anchors/mock-server
rdr pass on lo0 proto tcp from any to any port 80  -> 127.0.0.1 port 1080
rdr pass on lo0 proto tcp from any to any port 443 -> 127.0.0.1 port 1080
```

```sh
sudo pfctl -f /etc/pf.anchors/mock-server -e
```

像这样加载锚点文件会替换整个生效的规则集，适合开发机。在共享主机上，请把 `anchor "mock-server"` 和
`load anchor "mock-server" from "/etc/pf.anchors/mock-server"` 添加到 `/etc/pf.conf`，并用 `sudo pfctl -f /etc/pf.conf` 重新加载。

### Windows netsh

`netsh interface portproxy` 把本地端口转发到 mock-server；目标地址来自 `Host` 头：

```text
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=80  connectaddress=127.0.0.1 connectport=1080
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=443 connectaddress=127.0.0.1 connectport=1080
```

Windows 上改写数据包的工具，例如 WinDivert，需要 mock-server 不包含的驱动程序。在那里，代理变量是更简单的选择。

### mock-server 的 DNS 服务器

mock-server 有一个 DNS 服务器。把主机的解析器指向它，并给它一个 DNS 期望，对你想拦截的每个名称（这里是 `payments.svc`）用带有 mock-server 自身地址的 `A` 记录应答
（[模拟 DNS](dns.md)）。当客户端随后连接到该地址时，mock-server 通过它的应答得知客户端想要的是哪个名称。在任何操作系统上都不需要防火墙规则：

```sh
MOCKSERVER_DNS_ENABLED=true MOCKSERVER_DNS_PORT=5053 MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true \
  mock-server run -p 1080
```

给它一个固定的端口：默认值 `0` 取任意空闲端口，而没有解析器能被指向这样的端口。端口 53 需要有绑定它的特权；1024 以上的空闲端口则需要在前面放一个转发器，例如针对一个域的 `dnsmasq`：

```text
server=/payments.svc/127.0.0.1#5053
```

或者在 mock-server 监听 53 端口时，设置整台主机的解析器：

```text
# /etc/resolv.conf
nameserver 127.0.0.1
```

当 mock-server 无法绑定它的 DNS 端口，因为另一个解析器占用了它，或进程无权绑定时，它不会启动，并说明是哪个端口以及原因。

## 在容器和 Kubernetes 中

### Pod 中的 sidecar

init 容器把 Pod 的出站流量重定向到同一 Pod 中的 mock-server 容器，该容器用 `SO_ORIGINAL_DST` 读取每个目标地址。[透明代理](transparent-proxy.md)提供了 Pod 规约，
以及把这两个容器添加到有此请求的 Pod 的准入 webhook。

### 节点上的每个 Pod

DaemonSet 在每个节点上以 `hostNetwork: true` 和 `NET_ADMIN` 运行 mock-server，节点网络命名空间中的 `iptables` 规则重定向各个 Pod 的流量：

```sh
iptables -t nat -A PREROUTING -p tcp --dport 80 -j REDIRECT --to-port 1080
```

除非用 `-m set --match-set` 或 cgroup 匹配收窄规则，否则它会覆盖节点上的每个 Pod。Pod 安全准入可能拒绝 `hostNetwork` 和 `NET_ADMIN`。

### Istio

在已经通过 Envoy 路由的服务网格中，用 `VirtualService` 把某个主机路由到一个普通的 mock-server Deployment 和 Service。网格保留 `Host` 头，因此 mock-server 收到的是普通请求，
透明代理模式保持关闭：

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

### Docker Compose 网关

在 Compose 网络中，把 mock-server 的容器设为该网络的网关，使其他容器的流量经由它离开：

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.3.0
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

经过网关的流量仍然需要由主机上或容器中的 `iptables` 规则重定向到 mock-server 的端口，这需要主机特权；然后由 `SO_ORIGINAL_DST` 给出目标地址。
使用 Testcontainers 时，代理变量更简单。

### eBPF

你部署的 BPF 程序，例如从 init 容器部署，会在每个连接的目标地址被改写之前，把它记录在以套接字 cookie 为键的固定映射中；mock-server 在 `transparentProxyEbpf=true` 时从
`transparentProxyEbpfMapPath`（默认 `/sys/fs/bpf/mockserver_orig_dst`）读取它。它需要 Linux 和 `CAP_BPF`，并且自己不加载任何程序。

## 在网络或云中

这些方式把整个子网的流量送到 mock-server，而无需在客户端上做任何设置。

### AWS Network Load Balancer

把 EC2 实例或 ECS 任务上的 mock-server 放入属性为 `proxy_protocol_v2.enabled=true` 的目标组。这样负载均衡器会在每个连接前加上带有客户端和目标地址的 PROXY 协议头，
mock-server 无需进一步设置即可读取它。把 [`proxyProtocolTrustedSources`](configuration.md#proxy-协议受信任来源) 设为负载均衡器发起连接所用的地址，其他来源就无法发送协议头。开启客户端 IP 保留后，目标看到的是客户端地址而不是负载均衡器地址，因此列表无法写出负载均衡器：请为目标组关闭保留，或用安全组限制谁能访问该端口。

AWS Gateway Load Balancer 以 UDP 端口 6081 上的 GENEVE 数据包而不是 TCP 连接来投递流量，而 mock-server 不对 GENEVE 解封装：请使用 Network Load Balancer 或路由表。

### AWS 路由表

在 EC2 实例上运行 mock-server，并关闭源/目标检查，使其接受发往他人的数据包，然后把目标范围路由到它的网络接口。mock-server 从 `Host` 头获取目标地址，
当实例用 `iptables` 重定向流量时则从 `SO_ORIGINAL_DST` 获取。

### Google Cloud 路由

自定义静态路由把一个范围送到 mock-server 虚拟机，或送到一组此类虚拟机前面的内部负载均衡器：

```sh
gcloud compute routes create payments-to-mock-server \
  --network=test-vpc \
  --destination-range=10.20.0.0/16 \
  --next-hop-instance=mock-server-vm \
  --next-hop-instance-zone=us-east1-b \
  --priority=900
```

当前面的负载均衡器或 HAProxy 发送 PROXY 协议头时，目标地址来自该头，否则来自 `Host` 头。

### Azure 用户定义路由

路由表条目的下一跳类型为 `VirtualAppliance`，地址为 mock-server 的私有地址，附加到子网，并在 mock-server 的网络接口上开启 IP 转发。目标地址的来源与 Google Cloud 相同。

### 默认网关

在任何网络上，让 mock-server 所在主机成为测试子网的默认网关或 NAT 实例。当主机把流量重定向到 mock-server 的端口时，目标地址来自 `SO_ORIGINAL_DST`，否则来自 `Host` 头。

> [!IMPORTANT]
> 每当路由使 mock-server 所在主机成为下一跳（路由表、静态路由、用户定义路由、网关）时，该主机必须转发数据包（`sysctl -w net.ipv4.ip_forward=1`），
> 并用 `iptables` 或 `nftables` 把它们重定向到 mock-server 的端口。否则它会把数据包继续转发出去，mock-server 永远看不到它们。

### 网络 DNS

网络的解析器对某些名称应答 mock-server 的地址（分割视图区域或覆盖记录）。当客户端询问 mock-server 自己的 DNS 服务器时，它通过自己的应答得知名称；
当由另一个解析器分发该地址时，目标地址来自 `Host` 头。

## 信任证书颁发机构

mock-server 用它为每个名称生成、并由它的证书颁发机构签发的证书来应答 HTTPS。本页中每种承载 HTTPS 的方式都需要应用信任该机构；这是拦截无法避免的一项改动。
获取服务器正在使用的证书：

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

服务器在启动时还会把它写入其工作目录中的 `mockserver-ca.pem`，并在日志中记录路径。该证书默认是内置的机构，也可以是服务器在 `dynamicallyCreateCertificateAuthorityCertificate=true`
（或 `mock-server run --proxy-setup`）时生成的机构，或是你用 `certificateAuthorityCertificate` 指定的机构（[TLS 与 HTTPS](tls.md)）。把它添加到 JVM：

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem \
  -cacerts -storepass changeit -noprompt
```

或添加到 Debian 或 Ubuntu 系统：

```sh
sudo cp mock-server-ca.pem /usr/local/share/ca-certificates/mock-server-ca.crt
sudo update-ca-certificates
```

## 让 mock-server 自己的流量不被重定向

当防火墙规则把出站流量重定向到 mock-server 时，mock-server 自己的连接，即它为转发请求而打开的连接，不能被重定向，否则它们会回到它自己而形成循环。在 Linux 上，
先于任何 `REDIRECT` 规则放行 mock-server 所用的用户：

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
```

镜像以用户 65532 运行；请使用你的 mock-server 所用的用户。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 了解如何找到目标地址，并运行 sidecar | [透明代理](transparent-proxy.md) |
| 代理、记录和验证流量 | [开始使用代理](proxy.md)、[记录与回放](record-and-replay.md) |
| 为你重定向的名称应答 DNS 查询 | [DNS](dns.md) |
| 有意破坏被拦截的流量 | [混沌测试](chaos-testing.md) |
