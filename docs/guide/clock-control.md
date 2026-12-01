# Clock control

The server has a controllable clock that lets you **freeze time at a specific instant**, **advance it by a
duration**, or **reset it to real wall-clock time**. This is useful for deterministic testing of date-sensitive
responses, such as:

- Response templates that embed timestamps via `now_iso_8601`, `now_epoch`, `now_rfc_1123`, or the `dates`
  helper ([Response templates](response-templates.md))
- [Expectation TimeToLive](creating-expectations.md) expiry — freezing the clock prevents expectations from expiring
  during a test

The clock is controlled via two endpoints:

- **PUT `/mockserver/clock`** — freeze, advance, or reset the clock
- **GET `/mockserver/clock`** — query the current clock status

Both endpoints are protected by [Control plane authentication](control-plane-auth.md) (JWT or mTLS) when it is configured.

**Limitation:** the controllable clock affects response template date/time helpers and expectation TimeToLive expiry.
Event-log timestamps and JWT token issuance use a separate time source and are **not** affected by clock control.

> [!WARNING]
> **Differs from MockServer.** The clock is one per server, not one per process: two servers started in one test
> process are frozen and moved apart. See [the divergences](../divergences.md) ("`TimeService` scope").

## Freeze the clock at a specific instant

Freeze the server clock at a given ISO-8601 instant. If `instant` is omitted, the clock freezes at the current real
time.

<!-- tabs -->

**Java**

```java
// freeze at a specific instant
new MockServerClient("localhost", 1080)
    .freezeClock(Instant.parse("2025-01-15T09:30:00Z"));

// freeze at the current real time
new MockServerClient("localhost", 1080)
    .freezeClock();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .freezeClock("2025-01-15T09:30:00Z")
    .then(
        function () {
            console.log("clock frozen");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
client.freeze_clock("2025-01-15T09:30:00Z")
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.freeze_clock('2025-01-15T09:30:00Z')
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.FreezeClock("2025-01-15T09:30:00Z")
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.FreezeClock("2025-01-15T09:30:00Z");
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.freeze_clock(Some("2025-01-15T09:30:00Z")).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->freezeClock('2025-01-15T09:30:00Z');
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clock" \
  -H "Content-Type: application/json" \
  -d '{
    "action": "freeze",
    "instant": "2025-01-15T09:30:00Z"
}'
```

Response:

```json
{
  "status" : "freeze",
  "currentInstant" : "2025-01-15T09:30:00Z",
  "currentEpochMillis" : 1736933400000
}
```

<!-- /tabs -->

## Advance the frozen clock by a duration

Advance the frozen clock forward by the specified number of milliseconds. If the clock is not already frozen, it is
first frozen at the current real time, then advanced.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .advanceClock(Duration.ofHours(1));
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .advanceClock(3600000)
    .then(
        function () {
            console.log("clock advanced");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
client.advance_clock(3600000)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.advance_clock(3600000)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.AdvanceClock(3600000)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.AdvanceClock(3600000);
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.advance_clock(3600000).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->advanceClock(3600000);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clock" \
  -H "Content-Type: application/json" \
  -d '{
    "action": "advance",
    "durationMillis": 3600000
}'
```

Response:

```json
{
  "status" : "advance",
  "currentInstant" : "2025-01-15T10:30:00Z",
  "currentEpochMillis" : 1736937000000
}
```

<!-- /tabs -->

## Reset the clock to real time

Reset the server clock back to real wall-clock time.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .resetClock();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .resetClock()
    .then(
        function () {
            console.log("clock reset");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
client.reset_clock()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.reset_clock
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.ResetClock()
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.ResetClock();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.reset_clock().unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->resetClock();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clock" \
  -H "Content-Type: application/json" \
  -d '{
    "action": "reset"
}'
```

Response:

```json
{
  "status" : "reset",
  "currentInstant" : "2026-05-30T12:00:00Z",
  "currentEpochMillis" : 1780228800000
}
```

<!-- /tabs -->

## Query the current clock status

Check whether the clock is frozen and what time it currently reports.

<!-- tabs -->

**Java**

```java
String clockJson = new MockServerClient("localhost", 1080)
    .clockStatus();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .clockStatus()
    .then(
        function (clock) {
            console.log(clock);
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
print(client.clock_status())
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
puts client.clock_status
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
clockJson, _ := client.ClockStatus()
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var clockJson = client.ClockStatus();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let clock_json = client.clock_status().unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$clockJson = $client->clockStatus();
```

**REST API**

```bash
curl -v -X GET "http://localhost:1080/mockserver/clock"
```

Response:

```json
{
  "currentInstant" : "2025-01-15T09:30:00Z",
  "currentEpochMillis" : 1736933400000,
  "frozen" : true
}
```

<!-- /tabs -->

---

*Derived from MockServer's documentation, [Clock Control](https://www.mock-server.com/mock_server/clock_control.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
