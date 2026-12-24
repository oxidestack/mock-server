# 透明代理

<!-- languages:begin -->
[English](../../../guide/transparent-proxy.md) · [Русский](../../ru/guide/transparent-proxy.md) · **中文** · [Español](../../es/guide/transparent-proxy.md)
<!-- languages:end -->
<!-- translation of docs/guide/transparent-proxy.md: 935f4a68add5 -->

在透明代理模式下，mock-server 接收那些在前往别处的途中被防火墙规则、负载均衡器或 DNS 应答重定向过来的连接，并自行判断每个连接原本要去哪里。
匹配某个期望的请求由它应答，其余请求则转发到原始目的地。应用不需要任何代理设置，也不需要任何改动。本页讲的是这个模式本身：它如何找到目的地，以及如何在
Kubernetes 中让它与应用并排运行。[透明拦截](transparent-interception.md)为每一种把流量送到它那里的方式提供了一份操作指南。

示例围绕一个结账应用展开：它的 Pod 调用端口 80 上的 `payments.svc` 和端口 443 上的 `api.stripe.com`；mock-server 与它并排运行，应答其中一部分支付调用，其余的原样放行。

```mermaid
flowchart LR
    accTitle: 被重定向的连接到达 mock-server，由它应答或转发到原始目的地
    A[结账应用] -->|connect payments.svc:80| R[iptables REDIRECT]
    R -->|到端口 1080| M[mock-server]
    M -->|期望匹配| A
    M -->|不匹配：转发| P[payments.svc:80]
```

## 启用

把 `transparentProxyEnabled` 设为 `true`，可以用环境变量 `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`，也可以用系统属性
`-Dmockserver.transparentProxyEnabled=true`。此后每个连接都被视为正在前往另一台服务器：它的原始目的地按[下文](#如何找到目的地)的方式解析，不匹配任何期望的请求会被转发到那里。

期望的写法与其他请求相同。若只想应答支付服务的请求，就在期望中指明它的主机：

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

这样，结账应用的 `POST http://payments.svc/charges` 由 mock-server 应答，而它对 `payments.svc` 的其他调用仍到达真实服务。服务器对这些流量能做的事，与对任何被代理的请求相同：
[录制](record-and-replay.md)、[验证](proxy-verification.md)，或者[故意破坏](chaos-testing.md)。

只要应用信任 mock-server 的证书颁发机构，HTTPS 的工作方式也一样：mock-server 终止 TLS 连接，使用针对客户端所请求名称签发的证书，并读取其中的请求（[透明拦截](transparent-interception.md)）。

## 在 Kubernetes 中与应用并排运行

在 Pod 中，由一个 init 容器设置 `iptables` 规则，把 Pod 发出的 HTTP 和 HTTPS 连接送到 mock-server 的端口，而 mock-server 作为 Pod 的第二个容器运行。
init 容器需要 `NET_ADMIN` 权能（capability）；mock-server 不需要。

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
          # 先放行 mock-server 自己的连接（用户 65532），否则它们会回到 mock-server
          iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
          # 再把 HTTP 和 HTTPS 送到 mock-server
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

针对 mock-server 自身用户的 `RETURN` 规则必须放在 `REDIRECT` 规则之前。没有它，mock-server 为转发请求而打开的连接会被重定向回 mock-server，请求就会陷入循环。
镜像以用户 65532 运行，本项目的 Helm chart 也是如此（`app.runAsUser`）；请使用你的 mock-server 容器实际运行的用户。

本项目的 Helm chart 不会添加 sidecar 或 init 容器：它拒绝 `sidecar.enabled`。请按上面的方式把它们写进应用的 Pod 规范，或者让准入 webhook 来添加。

### 用准入 webhook 添加 sidecar

仓库中的准入 webhook `k8s-webhook/` 是一个变更（mutating）准入 webhook：当创建一个提出请求的 Pod 时，它会向该 Pod 添加 init 容器和 mock-server 容器。
它的镜像尚未发布：用 `make webhook-image` 构建，推送到你的镜像仓库，再连同一个 Service 和一个 `MutatingWebhookConfiguration` 一起部署，后者通过 HTTPS 把 Pod 创建请求发到它的 `/inject` 路径。
本项目的 chart 不会部署它（它拒绝 `webhook.enabled`）。

Pod 通过其模板上的一个注解来请求 sidecar：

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

随后 webhook 会添加：

- 一个 init 容器 `mockserver-iptables-init`，镜像为 `IPTABLES_IMAGE`，带有针对用户 `EXCLUDE_UID` 的 `RETURN` 规则，以及针对 `REDIRECT_PORTS` 中每个端口的 `REDIRECT` 规则；
- 一个容器 `mockserver-sidecar`，镜像为 `MOCKSERVER_IMAGE`，以用户 `EXCLUDE_UID` 运行，带有 `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true` 以及就绪和存活探针；
- 注解 `mockserver.org/injected: "true"`，因此同一个 Pod 绝不会被修改两次。

它通过环境变量配置：

| 变量 | 默认值 | 设置的内容 |
| --- | --- | --- |
| `MOCKSERVER_IMAGE` | 没有可用的默认值：务必设置 | sidecar 的镜像，`quay.io/oxidestack/mock-server:9.4.1` |
| `IPTABLES_IMAGE` | `alpine:3.19` | init 容器的镜像 |
| `MOCKSERVER_PORT` | `1080` | sidecar 的端口，也是重定向的目标 |
| `REDIRECT_PORTS` | `80,443` | 被重定向到 sidecar 的端口 |
| `EXCLUDE_UID` | `65534` | sidecar 的用户，也是 `RETURN` 规则放行的用户 |
| `LOG_LEVEL` | `INFO` | sidecar 的日志级别 |
| `WEBHOOK_PORT` | `8443` | webhook 自己的 HTTPS 端口 |
| `WEBHOOK_TLS_CERT_FILE`, `WEBHOOK_TLS_KEY_FILE` | `/etc/webhook/tls/tls.crt`, `/etc/webhook/tls/tls.key` | webhook 的证书和密钥，API 服务器必须信任它们 |

如果希望 webhook 不可用时 Pod 仍能启动，请给 `MutatingWebhookConfiguration` 设置 `failurePolicy: Ignore`；再设置一个 `namespaceSelector`（例如标签 `mockserver.org/sidecar-injection=enabled`），把它限制在你进行测试的命名空间内。

## 如何找到目的地

被重定向的连接到达时，寻址的是 mock-server，所以客户端想要的地址已不在连接上。服务器需要它两次：按主机匹配期望，以及转发请求。如果连接带有 PROXY 协议头，则一律以它为准；否则服务器依次询问一串来源，取第一个给出的答案：

```mermaid
flowchart TD
    accTitle: mock-server 查找连接原始目的地的顺序
    C[一个连接到达] --> H{以 PROXY 协议头开头？}
    H -->|是| U[使用协议头中的目的地]
    H -->|否| T{transparentProxyTproxy 已开启？}
    T -->|是| U2[使用套接字的本地地址]
    T -->|否| E{eBPF 已开启，且映射中有该套接字？}
    E -->|是| U3[使用映射中的条目]
    E -->|否| O{SO_ORIGINAL_DST 有答案？}
    O -->|是| U4[使用重定向之前的地址]
    O -->|否| K{conntrack 表中有该连接？}
    K -->|是| U6[使用表中的原始目的地]
    K -->|否| D{该地址是 DNS 服务器给出的？}
    D -->|是| U5[使用被询问的名称]
    D -->|否| HH[使用 Host 头]
```

### PROXY 协议头

位于 mock-server 前面的负载均衡器，例如开启了 `proxy_protocol_v2.enabled` 的 AWS Network Load Balancer、使用 `send-proxy` 或 `send-proxy-v2` 的 HAProxy，或使用 `proxy_protocol on` 的 nginx，可以在每个连接前面加上一个头，写明客户端的地址和它所连接的地址。
开启透明代理模式后，mock-server 会在同一个端口上读取这样的头（两个版本都支持，版本 1 是一行文本，版本 2 是二进制），其中的目的地优先于其他所有来源。

```text
PROXY TCP4 10.0.3.17 10.0.8.40 51744 80\r\n
PROXY TCP6 2001:db8::17 2001:db8::40 51744 443\r\n
PROXY UNKNOWN\r\n
```

- IPv4 和 IPv6 连接都会取得目的地。版本 2 的 `LOCAL` 头（健康检查）、Unix 套接字地址或 `PROXY UNKNOWN` 不提供目的地，此时继续查找下一个来源。
- 不以协议头开头的连接按原样读取：无需任何配置。
- 协议头之后，连接与其他连接一样处理：HTTP/1.1 和 HTTP/2 请求会被匹配，没有匹配时转发到协议头中的目的地；TLS 被终止；其他内容按二进制转发，除非有二进制期望匹配它（[配置](configuration.md)，`matchBinaryExpectationsWhenProxying`）。
- 每个请求的客户端地址，即回调和响应模板中的 `remoteAddress`，是协议头中的源地址和端口，而不是负载均衡器的。

> [!WARNING]
> 任何能直接访问 mock-server 的人都可以发送自己的协议头，从而选择其请求被转发到哪里，以及带上哪个客户端地址，包括控制平面审计日志中记录的地址。只在每个连接都经过你信任的负载均衡器的地方才开启透明代理模式，并把 [`proxyProtocolTrustedSources`](configuration.md#proxy-协议受信任来源) 设为该负载均衡器的地址：此后来自其他来源、且以协议头开头的连接会被关闭。

```text
MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true
MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES=10.0.8.0/24
```

- 版本 1 协议头中的目的地必须是该协议头所声明地址族的 IP 地址（`TCP4` 为 IPv4 地址，`TCP6` 为 IPv6 地址）；主机名或另一地址族的地址会使协议头格式错误，并被忽略。

### TPROXY

`iptables` 的 `TPROXY` 目标在不改变目的地的情况下投递连接，因此套接字的本地地址就是原始目的地，无需另行查找。通过 `transparentProxyTproxy=true` 开启它，需与 `transparentProxyEnabled` 一起设置。
此后 mock-server 用 `IP_TRANSPARENT` 绑定它的监听套接字，这需要 Linux 以及 mock-server 容器中的 `CAP_NET_ADMIN`。规则见[透明拦截](transparent-interception.md)。

### eBPF 套接字元数据

你自己的 BPF 程序可以在连接的目的地被改写之前把它记录到一个固定（pinned）的 BPF 哈希映射中，键为套接字 cookie，值为 IPv4 地址和端口（六个字节，网络字节序）。
设置 `transparentProxyEbpf=true` 后，mock-server 会读取位于 `transparentProxyEbpfMapPath` 的这个映射（默认 `/sys/fs/bpf/mockserver_orig_dst`）。它只读取映射：加载和挂载程序由你负责。需要 Linux 和 `CAP_BPF`。

### SO_ORIGINAL_DST

在 Linux 上，被 `iptables` 或 `nftables` 的 `REDIRECT` 规则投递的连接会保留规则作用之前的地址，mock-server 通过套接字选项 `SO_ORIGINAL_DST` 读取它。
上面的 Pod 就是由它给出答案的，任何带有此类规则的 Linux 主机、镜像和 Linux 二进制文件都一样，无需设置选项，mock-server 的容器中也不需要任何 capability。

### conntrack 表

在 Linux 上，当 `SO_ORIGINAL_DST` 没有给出地址时，mock-server 会在内核的连接跟踪表 `/proc/net/nf_conntrack` 中查找该连接（该文件不可读时使用旧的 `/proc/net/ip_conntrack`）。如果表中有一条已建立的 TCP 连接，从客户端的地址和端口连向原始目的地，其应答来自 mock-server 自己的地址和端口，这条记录就给出该原始目的地。每个这样的连接都会读取该表，最多 200,000 行；表不存在、不可读或更长，或没有匹配的记录，都不会给出答案，链继续往下走。IPv6 地址按内核打印的文本匹配，因此含有一段连续零组的地址（例如 `::1`）找不到记录。

### DNS 应答

当 mock-server 自己的 [DNS 服务器](dns.md)开启（`dnsEnabled=true`）并以一个地址应答了某个名称的查询时，它会记住这个地址是为哪个名称给出的。随后连接到该地址的客户端会被认为想要那个名称，
因此尽管客户端是按地址连接的，匹配和转发仍然按名称进行。上面所有来源都排在它之前，所以真正被重定向的目的地总是优先；转发请求时会重新解析该名称。

### Host 头

当其他来源都没有答案时，目的地就是请求的 `Host` 头；对于 HTTPS，则是 TLS 连接内部请求的 `Host` 头。HTTP 客户端总会发送它。

### 被重定向连接内部的隧道

客户端在被重定向的连接上发送 `CONNECT` 或 SOCKS 请求（例如因为 `HTTPS_PROXY` 也指向被重定向的端口），会像在任何其他连接上一样处理：mock-server 向自己打开隧道，匹配其中的请求，
并把没有任何期望匹配的请求转发到 `CONNECT` 或 SOCKS 请求所指明的主机和端口，而不是原始目的地。设置了 `proxyRemoteHost` 时同样如此。

## 适用场景

| 场景 | 由什么找到目的地 | 说明 |
| --- | --- | --- |
| 带有 `iptables` `REDIRECT` 的 Kubernetes Pod | `SO_ORIGINAL_DST`，然后是 `Host` 头 | 上文的模式 |
| 位于使用 PROXY 协议的 AWS NLB、HAProxy 或 nginx 之后 | PROXY 协议头 | 自动检测 |
| 带有 `iptables` 或 `nftables` 规则的 Linux 主机 | `SO_ORIGINAL_DST`，然后是 `Host` 头 | |
| 把某个子网的流量送给它的云路由 | `Host` 头 | 除非主机本身也做重定向 |
| macOS、BSD、Windows | DNS 应答，然后是 `Host` 头 | 内核来源是 Linux 才有的 |

[透明拦截](transparent-interception.md)包含这些场景以及更多场景，每个都是一份操作指南。

## 限制

- **内核来源需要 Linux。** TPROXY、eBPF、`SO_ORIGINAL_DST` 和 conntrack 表是 Linux 特有的；在其他系统上，服务器通过自己的 DNS 应答和 `Host` 头来找到目的地。
- **必须由别的东西来重定向流量。** mock-server 自己不会添加防火墙规则：这由 init 容器、准入 webhook 或你主机的配置完成。
- **Capability。** 安装 `iptables` 规则的一方需要 `NET_ADMIN`；mock-server 自己的容器只有在使用 TPROXY 时才需要 `CAP_NET_ADMIN`；使用 eBPF 时需要 `CAP_BPF`。

## 参考

| 属性 | 环境变量 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `transparentProxyEnabled` | `MOCKSERVER_TRANSPARENT_PROXY_ENABLED` | `false` | 把每个连接都视为被重定向的：解析其原始目的地，并把不匹配的请求转发到那里 |
| `transparentProxyTproxy` | `MOCKSERVER_TRANSPARENT_PROXY_TPROXY` | `false` | 以 `IP_TRANSPARENT` 绑定，并从套接字的本地地址读取目的地；Linux，`CAP_NET_ADMIN` |
| `transparentProxyEbpf` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF` | `false` | 从固定的 BPF 映射读取目的地；Linux，`CAP_BPF` |
| `transparentProxyEbpfMapPath` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH` | `/sys/fs/bpf/mockserver_orig_dst` | 该映射的路径 |
| `proxyProtocolTrustedSources` | `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES` | 空（任何来源） | 接受 PROXY 协议头的唯一来源 |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 从主机、网络、云或 CI 把流量送到 mock-server | [透明拦截](transparent-interception.md) |
| 把 mock-server 放在依赖前面而不重定向任何东西 | [Kubernetes 中的混沌代理](chaos-kubernetes.md)、[隔离单个服务](isolating-single-service.md) |
| 为被拦截的流量增加延迟和错误 | [混沌测试](chaos-testing.md) |
