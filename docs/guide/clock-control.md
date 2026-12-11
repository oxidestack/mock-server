# Clock control

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/clock-control.md) · [中文](../i18n/zh/guide/clock-control.md) · [Español](../i18n/es/guide/clock-control.md)
<!-- languages:end -->

A response that carries the current time, or an expectation that stops answering after a few minutes, makes a test
depend on when it runs. The server's clock can be stopped at an instant you choose and moved forward on command, so
such a test gets the same answers every time and does not have to wait for minutes to pass.

The examples on this page mock a shop's promotions service. A promotion answers with the time it was checked and the
end of its validity, a day later; a flash sale is on for five minutes only. The test stops the clock one minute before
midnight on 31 March 2026.

```mermaid
stateDiagram-v2
    accTitle: The server clock runs in real time until it is frozen
    accDescr: Freeze stops the clock at an instant; advance moves a stopped clock forward and stops a running one first; reset returns it to real time.
    [*] --> Real: server starts
    Real --> Frozen: freeze
    Real --> Frozen: advance (stops it now, then moves it)
    Frozen --> Frozen: freeze again, or advance
    Frozen --> Real: reset the clock
```

## Freeze the clock

Freeze it at an instant, written in ISO-8601. Without an instant it stops at the moment the request arrives.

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

The server answers with the time its clock now shows:

```text
{
  "status" : "freeze",
  "currentInstant" : "2026-03-31T23:59:00Z",
  "currentEpochMillis" : 1775001540000
}
```

A [response template](response-templates.md) reads the stopped clock. This expectation answers with the time of the
check and a validity of one day from it:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/promotions/42" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 200, \"body\": {\"sku\": \"42\", \"checkedAt\": \"$!now_iso_8601\", \"validUntil\": \"$dates.plusDays(1)\"}}"
  }
}'
```

However often the test runs, the answer is the same:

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

## Move it forward

The flash sale is an expectation that lives for five minutes. Its time to live is counted on the server clock, from
the instant it was created. Send it as any expectation (`PUT /mockserver/expectation`):

```json expectation
{
  "httpRequest": { "path": "/promotions/flash-sale" },
  "httpResponse": { "body": "20% off everything" },
  "timeToLive": { "timeUnit": "MINUTES", "timeToLive": 5 }
}
```

While the clock stands still, the sale stays on:

```bash
curl -s http://localhost:1080/promotions/flash-sale
```

Instead of waiting, move the clock six minutes on. The advance is in milliseconds over the REST API and in the Node
and Python clients, and a `Duration` in Java:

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

The sale has ended, and the promotion's dates have moved on with the clock:

```bash status=404,200
curl -s -i http://localhost:1080/promotions/flash-sale
curl -s http://localhost:1080/promotions/42
```

An advance on a clock that is running stops it at the current time first, then moves it, so the clock is frozen
afterwards either way.

## Ask what time the server has

Reading the clock tells you whether it is frozen:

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

The Java client returns this JSON as a string; the Node and Python clients return it parsed.

## Back to real time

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

The answer has `"status" : "reset"` and the real time.

> [!WARNING]
> [Resetting the server](clearing-and-resetting.md) leaves the clock as it is. A test that freezes the clock resets
> the clock itself when it ends, or the next test on the same server runs at the frozen time.

## What the clock drives

The server clock is the time for:

- the date and time helpers of [response templates](response-templates.md): `now`, `now_iso_8601`, `now_epoch`,
  `now_rfc_1123`, and `dates`;
- the time to live of [expectations](creating-expectations.md): an expectation created on a frozen clock expires
  when the clock is moved past its end, and never while the clock stands still;
- the circuit breaker of forwarded requests and the timers of [chaos](chaos-testing.md) experiments.

Everything else keeps real time: the timestamps of recorded requests and of the event log, and the tokens and
assertions the mocked identity providers issue ([OAuth2 and OIDC](oauth2.md), [SAML](saml.md)).

The clock is one per server. Two servers started in one test process each have their own, so freezing one leaves the
other running.

## Reference

### `PUT /mockserver/clock`

| Field | Used with | Meaning |
| --- | --- | --- |
| `action` | all | `freeze`, `advance` or `reset` |
| `instant` | `freeze` | the ISO-8601 instant to stop at, such as `2026-03-31T23:59:00Z`; the current time when left out |
| `durationMillis` | `advance` | how far to move the clock, a positive number of milliseconds |

The answer is `200` with `status` (the action), `currentInstant` and `currentEpochMillis`. A request the server
cannot use answers `400` with an `error`:

| Request | `error` |
| --- | --- |
| an unknown `action` | `unknown action 'rewind', must be one of: freeze, advance, reset` |
| an `instant` that is not ISO-8601 | `invalid 'instant' value, must be ISO-8601 format (e.g. 2024-01-01T00:00:00Z)` |
| `advance` without a positive `durationMillis` | `'durationMillis' must be a positive number` |

### `GET /mockserver/clock`

`200` with `currentInstant`, `currentEpochMillis` and `frozen`. Both calls need the
[control-plane credentials](control-plane-auth.md) when they are switched on.

### The calls in every client

| Client | Freeze | Advance | Reset | Read |
| --- | --- | --- | --- | --- |
| Java | `freezeClock(Instant)`, `freezeClock()` | `advanceClock(Duration)` | `resetClock()` | `clockStatus()` |
| JavaScript | `freezeClock(instant?)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
| Python, Ruby | `freeze_clock(instant=None)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| Go | `FreezeClock(instant)`, `""` for now | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| .NET | `FreezeClock(instant?)` | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| Rust | `freeze_clock(Option<&str>)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| PHP | `freezeClock(?string)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
