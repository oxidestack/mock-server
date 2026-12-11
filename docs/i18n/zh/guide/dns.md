# 模拟 DNS

<!-- languages:begin -->
[English](../../../guide/dns.md) · [Русский](../../ru/guide/dns.md) · **中文** · [Español](../../es/guide/dns.md)
<!-- languages:end -->
<!-- translation of docs/guide/dns.md: 5d7ec6f58b9d -->

mock-server 可以在一个 UDP 端口上应答 DNS 查询，应答依据你创建的期望，并用与 HTTP 期望相同的 API 来验证。
当被测代码自己解析域名时使用它：把某个主机名指向测试替身，提供客户端查询的 MX 或 SRV 记录，或者让某次查询失败，
看看代码会怎么做。

<!-- example-env: MOCKSERVER_DNS_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: 测试模拟一次 DNS 查询并验证它
    participant T as 你的测试
    participant M as mock-server
    participant C as 被测代码
    T->>M: PUT /mockserver/expectation, dnsName inventory.example.com
    M-->>T: 201 Created
    T->>C: 运行场景
    C->>M: UDP 查询：inventory.example.com，类型 A
    M-->>C: inventory.example.com A 10.0.0.42
    T->>M: PUT /mockserver/verify, dnsName inventory.example.com
    M-->>T: 202 Accepted
```

本页的示例沿用同一个场景：被测代码通过解析 `inventory.example.com` 找到它的库存服务，而测试把这个名字指向 `10.0.0.42`。

## 开启 DNS

DNS 监听器默认关闭。把 `dnsEnabled` 设为 `true`，并用 `dnsPort` 指定它监听的 UDP 端口。
使用镜像时，要把该端口按 UDP 发布：

```sh
docker run --rm -p 1080:1080 -p 5053:5053/udp \
  -e MOCKSERVER_DNS_ENABLED=true -e MOCKSERVER_DNS_PORT=5053 \
  quay.io/oxidestack/mock-server:9.2.1
```

在 Java 测试中，把两者都设在 [Java 启动器](../../../java-launcher.md)启动服务器所用的 `Configuration` 上：

```java
import static org.mockserver.configuration.Configuration.configuration;

ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    configuration().dnsEnabled(true).dnsPort(5053)
);
```

当 `dnsPort` 保持为 `0` 时，服务器会选一个空闲端口。可以从服务器的状态中读取它：

```bash
curl -s -X PUT http://localhost:1080/mockserver/status | jq .dnsPort
```

只有在 DNS 开启时，状态应答才带有 `dnsPort`。启动日志也会写出该端口：
`DNS mock server started on port: 53053`。通过 Java 启动器时，`getDnsPort()` 无法读取该端口（服务器作为独立进程运行），
并会抛出 `UnsupportedOperationException`：请读取状态，或设置固定的 `dnsPort`。

DNS 监听器绑定 `localBoundIP` 指定的地址（与 HTTP 端口相同），未设置时绑定所有地址。它只提供 UDP 服务。

## 应答一次查询

DNS 期望的匹配器有一个 `dnsName`，以及可选的 `dnsType` 和 `dnsClass`；它的动作是带有应答记录的 `dnsResponse`。
下面这个期望应答 `inventory.example.com` 的 `A` 查询：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.DnsRecord.aRecord;
import static org.mockserver.model.DnsRecordType.A;
import static org.mockserver.model.DnsRequestDefinition.dnsRequest;
import static org.mockserver.model.DnsResponse.dnsResponse;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(dnsRequest("inventory.example.com", A))
    .respondWithDns(
        dnsResponse()
            .withAnswerRecord(aRecord("inventory.example.com", "10.0.0.42"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.respondWithDns(
  { dnsName: 'inventory.example.com', dnsType: 'A' },
  { answerRecords: [{ name: 'inventory.example.com', type: 'A', value: '10.0.0.42' }] },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import MockServerClient, DnsRecord, DnsRequestDefinition, DnsResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    DnsRequestDefinition.dns_request("inventory.example.com", dns_type="A")
).respond_with_dns(
    DnsResponse(answer_records=[DnsRecord.a_record("inventory.example.com", "10.0.0.42")])
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com", "dnsType": "A" },
  "dnsResponse": {
    "answerRecords": [
      { "name": "inventory.example.com", "type": "A", "value": "10.0.0.42" }
    ]
  }
}'
```

<!-- /tabs -->

与所有请求匹配器一样，匹配器位于 `httpRequest` 之下：其中的 `dnsName` 使它成为 DNS 匹配器。
Node 客户端的 `respondWith…` 方法在没有给出 `times` 时只应答一次，所以才有 `{ unlimited: true }`；
其他所有方式都不写 `times`，期望会应答每一个匹配的查询。

向监听器发起查询，这里端口是 5053：

```sh nocheck
dig @127.0.0.1 -p 5053 inventory.example.com A +noall +answer
```

```text
inventory.example.com.	300	IN	A	10.0.0.42
```

查询如何匹配：

- `dnsName` 的比较不区分大小写，两侧末尾的点都会被忽略：查询 `INVENTORY.example.com.` 能够匹配。
- `dnsType` 和 `dnsClass` 一旦设置，就必须与查询的相等；不写则任何类型或类都能匹配。
- 匹配器中的 `"not": true` 将其取反，与 HTTP 匹配器相同。
- 一次查询只应答其中的第一个问题。
- 没有任何期望匹配的查询，应答 `NXDOMAIN`；某个名字若只有 `A` 的期望，对它的 `AAAA` 查询也是如此。

优先级、`times` 和 `timeToLive` 的作用与任何期望相同（[创建期望](creating-expectations.md)）。

## 让被测代码指向它

被测代码必须把它的查询发送到监听器：

- 代码或其库允许你配置的解析器：Java 或 Go 中的自定义解析器，Node.js 中的 `dns.setServers(['127.0.0.1:5053'])`；
- 在容器中，让监听器使用 53 端口，并让 `/etc/resolv.conf` 写上它的地址，因为 `resolv.conf` 无法指定端口
  （在 53 端口上运行见[1024 以下的端口](#1024-以下的端口)）。

## 提供其他记录

`dnsResponse` 有三个记录列表 `answerRecords`、`authorityRecords` 和 `additionalRecords`，以及一个 `responseCode`，
不写时为 `NOERROR`。每条记录都有 `name`、`type`、`dnsClass`（不写时为 `IN`）、以秒为单位的 `ttl`（不写时为 `300`），
以及其类型自己的字段：

| `type` | 字段 | Java 工厂方法 |
| --- | --- | --- |
| `A` | `value`：IPv4 地址 | `DnsRecord.aRecord(name, ip)` |
| `AAAA` | `value`：IPv6 地址 | `DnsRecord.aaaaRecord(name, ip)` |
| `CNAME` | `value`：规范名称 | `DnsRecord.cnameRecord(name, cname)` |
| `MX` | `priority`、`value`：邮件交换器 | `DnsRecord.mxRecord(name, priority, exchange)` |
| `SRV` | `priority`、`weight`、`port`、`value`：目标 | `DnsRecord.srvRecord(name, priority, weight, port, target)` |
| `TXT` | `value`：文本 | `DnsRecord.txtRecord(name, text)` |
| `PTR` | `value`：所指向的名称 | `DnsRecord.ptrRecord(name, pointer)` |

库存服务还发布了一条 SRV 记录，说明它监听哪个端口；目标的 `A` 记录放在附加部分，这样客户端无需再做第二次查询：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "_inventory._tcp.example.com", "dnsType": "SRV" },
  "dnsResponse": {
    "answerRecords": [
      { "name": "_inventory._tcp.example.com", "type": "SRV",
        "priority": 10, "weight": 5, "port": 8080, "value": "inventory.example.com" }
    ],
    "additionalRecords": [
      { "name": "inventory.example.com", "type": "A", "value": "10.0.0.42", "ttl": 30 }
    ]
  }
}'
```

```sh nocheck
dig @127.0.0.1 -p 5053 _inventory._tcp.example.com SRV +noall +answer +additional
```

```text
_inventory._tcp.example.com. 300 IN	SRV	10 5 8080 inventory.example.com.
inventory.example.com.	30	IN	A	10.0.0.42
```

超过 255 字节的 TXT 值（例如 DKIM 密钥）会按 DNS 的要求拆成多个字符串；解析器会再把它们拼接起来。

## 让查询失败

把 `responseCode` 设为被测代码应当看到的失败：`NXDOMAIN`（没有这个名字）、`SERVFAIL`、`REFUSED`、`NOTIMP` 或 `FORMERR`。
要测试库存服务的名字不再能解析时会发生什么：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com" },
  "dnsResponse": { "responseCode": "SERVFAIL" },
  "priority": 10,
  "times": { "remainingTimes": 1 }
}'
```

优先级更高且只用一次，它会让下一次查询得到 `SERVFAIL`，之后的查询又得到原来的地址：由此可以检查被测代码是否会重试。

如果一个期望的记录无法写成 DNS，它同样应答 `SERVFAIL`，原因则写入日志：无法解析的 IP 地址、给 `A` 记录提供了 IPv6 地址、
长于 63 字节的标签、长于 255 的名称。记录中的错误绝不会变成一个看起来正确的应答。

## 验证查询

服务器会记录每次 DNS 查询，所以验证可以对它们计数。匹配器与期望中使用的相同：

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationTimes.atLeast;

mockServer.verify(dnsRequest("inventory.example.com", A), atLeast(1));
```

**JavaScript**

```javascript
// 至少一次
await mockServer.verify({ dnsName: 'inventory.example.com', dnsType: 'A' }, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    DnsRequestDefinition.dns_request("inventory.example.com", dns_type="A"),
    VerificationTimes.at_least(1),
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "dnsName": "inventory.example.com", "dnsType": "A" },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

REST 示例不会被本页的检查运行，因为检查无法先发出一次 DNS 查询。要查看查询本身，请用 DNS 匹配器检索它们；
不带匹配器的检索只列出 HTTP 请求：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "dnsName": "inventory.example.com" }'
```

```text
[ {
  "dnsClass" : "IN",
  "dnsName" : "inventory.example.com.",
  "dnsType" : "A"
} ]
```

## 大型应答

监听器只通过 UDP 应答。大于客户端 UDP 上限的应答（512 字节，或客户端通过 EDNS(0) 提供的更大尺寸，通常为 4096），
会放入尽可能多的完整记录并设置 TC（截断）标志。解析器会通过 TCP 重试被截断的应答，而服务器不提供 TCP，所以重试会失败。
请让应答保持在上限以内，或使用提供 EDNS(0) 的客户端。

## 服务器无法启动时

如果 DNS 已开启而 UDP 端口无法绑定，服务器不会在没有 DNS 的情况下启动：它会关闭已经打开的 HTTP 端口，
并记录一行日志，写明端口和原因：

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: BindException: Address already in use)
```

`underlying error:` 之后的措辞取决于平台；请找 `Address already in use` 或 `Permission denied`。
完全不是端口号的 `dnsPort`（例如大于 65535）也以同样的方式失败，信息为 `its server could not start on UDP port …`。

二进制文件和镜像以非零状态退出，所以容器会停止（在 Kubernetes 上会重启，随后显示 `CrashLoopBackOff`）。
通过 Java 启动器从 Java 测试启动的服务器，启动时会失败并抛出 `org.mockserver.netty.dns.DnsStartupException`，附带同样的消息。

### 端口被占用

- **主机自己的 DNS 服务。** 53 端口常被主机的解析器（systemd-resolved、dnsmasq）占用。5353 端口是 mDNS：
  在 macOS 上，以及运行 Avahi 的 Linux 主机上，它都在使用中。
- **在 macOS 上，只监听 IPv4 的应用。** macOS 会允许服务器在它旁边绑定该端口，但发往 `127.0.0.1` 的查询会到达那个应用，
  所以服务器拒绝该端口；错误信息会指出冲突，并给出可找到该应用的 `lsof` 命令。
- **同一配置下的另一个服务器**：并行的测试分叉共用一个 `mockserver.dnsPort`，或同一主机上的多个实例。除第一个之外都会失败。
  请给每个实例各自的端口，或使用 `0`。

### 1024 以下的端口

在 Linux 上，只有 root 才能绑定 1024 以下的端口（例如 53），除非 `net.ipv4.ip_unprivileged_port_start` 允许。
镜像以非 root 用户运行。Docker 在容器内把该限制设为 `0`，所以 53 端口通常可用；
使用 `--network host`，或在限制为 1024 的地方，它会失败。此时错误信息会这样说明，并列出解决办法：

- 监听 1024 或更高的端口，再把它发布为你想要的端口：`dnsPort=5053` 配合 `-p 53:5053/udp`；
- 以 root 运行：`--user 0`；
- 降低限制：`--sysctl net.ipv4.ip_unprivileged_port_start=53`。

用 `--cap-add` 添加 `NET_BIND_SERVICE` 能力没有帮助：Docker 不会把它授予非 root 用户。

## 参考

| 属性 | 默认值 | 设置什么 |
| --- | --- | --- |
| `dnsEnabled` | `false` | DNS 监听器是否运行 |
| `dnsPort` | `0`（空闲端口） | 它的 UDP 端口 |

每个属性也可以通过环境变量（`MOCKSERVER_DNS_ENABLED`、`MOCKSERVER_DNS_PORT`）、系统属性（`-Dmockserver.dnsEnabled=true`）
和属性文件中的一行来设置（[配置](configuration.md)）。

| 匹配器字段 | 含义 |
| --- | --- |
| `dnsName` | 被查询的名称，比较时不区分大小写，也忽略末尾的点；必填 |
| `dnsType` | `A`、`AAAA`、`CNAME`、`MX`、`SRV`、`TXT` 或 `PTR`；不写则任意 |
| `dnsClass` | `IN`、`CH`、`HS` 或 `ANY`；不写则任意 |
| `not` | `true` 将匹配取反 |

| `dnsResponse` 字段 | 含义 |
| --- | --- |
| `answerRecords`、`authorityRecords`、`additionalRecords` | 各部分的记录，见[提供其他记录](#提供其他记录) |
| `responseCode` | `NOERROR`（默认）、`FORMERR`、`SERVFAIL`、`NXDOMAIN`、`NOTIMP` 或 `REFUSED` |

期望的完整 JSON 见 [API 参考](api.md)。
