# 时钟控制

<!-- languages:begin -->
[English](../../../guide/clock-control.md) · [Русский](../../ru/guide/clock-control.md) · **中文** · [Español](../../es/guide/clock-control.md)
<!-- languages:end -->
<!-- translation of docs/guide/clock-control.md: ae8208bd9234 -->

响应中带有当前时间，或者期望（expectation）在几分钟后停止应答，都会让测试依赖于运行时间。服务器的时钟可以停在你选定的时刻，
并按命令向前拨动，这样这类测试每次得到的回答都相同，也不必等待几分钟过去。

本页的示例模拟一家商店的促销服务。一次促销的回答包含检查时间和有效期的结束时间（一天之后）；限时特卖只持续五分钟。测试把时钟
停在 2026 年 3 月 31 日午夜前一分钟。

```mermaid
stateDiagram-v2
    accTitle: 服务器时钟按真实时间运行，直到被冻结
    accDescr: freeze 把时钟停在某个时刻；advance 把已停止的时钟向前拨动，并先停止正在运行的时钟；reset 让时钟恢复真实时间。
    [*] --> Real: 服务器启动
    Real --> Frozen: freeze
    Real --> Frozen: advance（先立即停止，再拨动）
    Frozen --> Frozen: 再次 freeze，或 advance
    Frozen --> Real: 重置时钟
```

## 冻结时钟

在以 ISO-8601 写出的某个时刻冻结它。不给出时刻时，它停在请求到达的那一刻。

<!-- tabs -->

**Java**

```java
import java.time.Instant;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.freezeClock(Instant.parse("2026-03-31T23:59:00Z"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.freezeClock('2026-03-31T23:59:00Z');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.freeze_clock("2026-03-31T23:59:00Z")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{
  "action": "freeze",
  "instant": "2026-03-31T23:59:00Z"
}'
```

<!-- /tabs -->

服务器返回其时钟现在显示的时间：

```text
{
  "status" : "freeze",
  "currentInstant" : "2026-03-31T23:59:00Z",
  "currentEpochMillis" : 1775001540000
}
```

[响应模板](../../../guide/response-templates.md)会读取停止的时钟。下面这个期望返回检查时间，以及自该时间起一天的有效期：

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/promotions/42" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 200, \"body\": {\"sku\": \"42\", \"checkedAt\": \"$!now_iso_8601\", \"validUntil\": \"$dates.plusDays(1)\"}}"
  }
}'
```

无论测试运行多少次，回答都相同：

```bash
curl -s http://localhost:1080/promotions/42
```

```text
{
  "sku" : "42",
  "checkedAt" : "2026-03-31T23:59:00Z",
  "validUntil" : "2026-04-01T23:59:00Z"
}
```

## 向前拨动

限时特卖是一个存活五分钟的期望。它的存活时间按服务器时钟计算，从创建的那一刻起。像发送任何期望一样发送它
（`PUT /mockserver/expectation`）：

```json expectation
{
  "httpRequest": { "path": "/promotions/flash-sale" },
  "httpResponse": { "body": "20% off everything" },
  "timeToLive": { "timeUnit": "MINUTES", "timeToLive": 5 }
}
```

只要时钟不动，特卖就一直有效：

```bash
curl -s http://localhost:1080/promotions/flash-sale
```

不必等待，直接把时钟向前拨六分钟。通过 REST API 以及 Node 和 Python 客户端，拨动量以毫秒为单位；在 Java 中则是 `Duration`：

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.advanceClock(Duration.ofMinutes(6));
```

**JavaScript**

```javascript
await mockServer.advanceClock(6 * 60 * 1000);
```

**Python**

```python
mock_server.advance_clock(6 * 60 * 1000)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{
  "action": "advance",
  "durationMillis": 360000
}'
```

<!-- /tabs -->

```text
{
  "status" : "advance",
  "currentInstant" : "2026-04-01T00:05:00Z",
  "currentEpochMillis" : 1775001900000
}
```

特卖已经结束，促销的日期也随时钟前移：

```bash status=404,200
curl -s -i http://localhost:1080/promotions/flash-sale
curl -s http://localhost:1080/promotions/42
```

对正在运行的时钟执行 advance 时，会先把它停在当前时间，再拨动，因此无论哪种情况，之后时钟都是冻结的。

## 询问服务器的时间

读取时钟可以得知它是否已冻结：

<!-- tabs -->

**Java**

```java
String clock = mockServer.clockStatus();
```

**JavaScript**

```javascript
const clock = await mockServer.clockStatus();
```

**Python**

```python
clock = mock_server.clock_status()
```

**REST API**

```bash
curl -s http://localhost:1080/mockserver/clock
```

<!-- /tabs -->

```text
{
  "currentInstant" : "2026-04-01T00:05:00Z",
  "currentEpochMillis" : 1775001900000,
  "frozen" : true
}
```

Java 客户端以字符串形式返回这段 JSON；Node 和 Python 客户端返回解析后的结果。

## 回到真实时间

<!-- tabs -->

**Java**

```java
mockServer.resetClock();
```

**JavaScript**

```javascript
await mockServer.resetClock();
```

**Python**

```python
mock_server.reset_clock()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

<!-- /tabs -->

回答中包含 `"status" : "reset"` 和真实时间。

> [!WARNING]
> [重置服务器](clearing-and-resetting.md)不会改动时钟。冻结了时钟的测试要在结束时自己重置时钟，否则同一服务器上的下一个测试
> 会在冻结的时间下运行。

## 时钟驱动什么

服务器时钟是以下各项使用的时间：

- [响应模板](../../../guide/response-templates.md)的日期和时间辅助函数：`now`、`now_iso_8601`、`now_epoch`、`now_rfc_1123` 和 `dates`；
- [期望](creating-expectations.md)的存活时间：在冻结的时钟上创建的期望，会在时钟被拨过其结束时刻时过期，而时钟不动时永远不会过期；
- 转发请求的熔断器，以及[混沌](chaos-testing.md)实验的计时器。

其余一切都使用真实时间：记录的请求和事件日志的时间戳，以及被模拟的身份提供方签发的令牌和断言（[OAuth2 和 OIDC](../../../guide/oauth2.md)、
[SAML](../../../guide/saml.md)）。

每个服务器有一个时钟。在同一个测试进程中启动的两个服务器各有自己的时钟，所以冻结其中一个不会影响另一个继续运行。

## 参考

### `PUT /mockserver/clock`

| 字段 | 适用于 | 含义 |
| --- | --- | --- |
| `action` | 全部 | `freeze`、`advance` 或 `reset` |
| `instant` | `freeze` | 要停在的 ISO-8601 时刻，例如 `2026-03-31T23:59:00Z`；省略时为当前时间 |
| `durationMillis` | `advance` | 把时钟拨动多远，一个正的毫秒数 |

回答为 `200`，包含 `status`（即动作）、`currentInstant` 和 `currentEpochMillis`。服务器无法使用的请求会得到 `400` 和一个 `error`：

| 请求 | `error` |
| --- | --- |
| 未知的 `action` | `unknown action 'rewind', must be one of: freeze, advance, reset` |
| 不是 ISO-8601 的 `instant` | `invalid 'instant' value, must be ISO-8601 format (e.g. 2024-01-01T00:00:00Z)` |
| 没有正数 `durationMillis` 的 `advance` | `'durationMillis' must be a positive number` |

### `GET /mockserver/clock`

返回 `200`，包含 `currentInstant`、`currentEpochMillis` 和 `frozen`。两个调用在启用[控制面凭据](control-plane-auth.md)时都需要提供凭据。

### 各客户端中的调用

| 客户端 | 冻结 | 拨动 | 重置 | 读取 |
| --- | --- | --- | --- | --- |
| Java | `freezeClock(Instant)`、`freezeClock()` | `advanceClock(Duration)` | `resetClock()` | `clockStatus()` |
| JavaScript | `freezeClock(instant?)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
| Python、Ruby | `freeze_clock(instant=None)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| Go | `FreezeClock(instant)`，`""` 表示现在 | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| .NET | `FreezeClock(instant?)` | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| Rust | `freeze_clock(Option<&str>)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| PHP | `freezeClock(?string)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
