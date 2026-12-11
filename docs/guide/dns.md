# Mocking DNS

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/dns.md) · [中文](../i18n/zh/guide/dns.md) · [Español](../i18n/es/guide/dns.md)
<!-- languages:end -->

mock-server can answer DNS queries on a UDP port, from expectations you create and verify with the same API as HTTP
ones. Use it when the code under test resolves names itself: to point a hostname at a test double, to serve the MX or
SRV records a client looks up, or to make a lookup fail and see what the code does.

<!-- example-env: MOCKSERVER_DNS_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: A test mocks a DNS lookup and verifies it
    participant T as Your test
    participant M as mock-server
    participant C as Code under test
    T->>M: PUT /mockserver/expectation, dnsName inventory.example.com
    M-->>T: 201 Created
    T->>C: run the scenario
    C->>M: UDP query: inventory.example.com, type A
    M-->>C: inventory.example.com A 10.0.0.42
    T->>M: PUT /mockserver/verify, dnsName inventory.example.com
    M-->>T: 202 Accepted
```

The examples on this page follow one scenario: the code under test finds its inventory service by resolving
`inventory.example.com`, and the test points that name at `10.0.0.42`.

## Turn DNS on

The DNS listener is off by default. Set `dnsEnabled` to `true`, and `dnsPort` to the UDP port it should listen on.
With the image, publish that port as UDP:

```sh
docker run --rm -p 1080:1080 -p 5053:5053/udp \
  -e MOCKSERVER_DNS_ENABLED=true -e MOCKSERVER_DNS_PORT=5053 \
  quay.io/oxidestack/mock-server:9.2.1
```

From Java tests, set both on the `Configuration` the [Java launcher](../java-launcher.md) starts the server with:

```java
import static org.mockserver.configuration.Configuration.configuration;

ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    configuration().dnsEnabled(true).dnsPort(5053)
);
```

When `dnsPort` is left at `0`, the server picks a free port. Read it from the server's status:

```bash
curl -s -X PUT http://localhost:1080/mockserver/status | jq .dnsPort
```

The status answer carries `dnsPort` only while DNS is on. The start-up log names the port too:
`DNS mock server started on port: 53053`. Through the Java launcher, `getDnsPort()` cannot read the port (the server
runs as its own process) and throws `UnsupportedOperationException`: read the status, or set a fixed `dnsPort`.

The DNS listener binds the address `localBoundIP` names, like the HTTP port, or every address when it is not set. It
serves UDP only.

## Answer a lookup

A DNS expectation's matcher has a `dnsName`, and optionally a `dnsType` and a `dnsClass`; its action is a
`dnsResponse` with the records to answer. This one answers the `A` lookup of `inventory.example.com`:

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

The matcher sits under `httpRequest`, like every request matcher: a `dnsName` in it is what makes it a DNS matcher.
The Node client's `respondWith…` methods answer once unless given a `times`, hence the `{ unlimited: true }`; every
other way leaves `times` out and the expectation answers every matching query.

Ask the listener, here on port 5053:

```sh nocheck
dig @127.0.0.1 -p 5053 inventory.example.com A +noall +answer
```

```text
inventory.example.com.	300	IN	A	10.0.0.42
```

How a query is matched:

- `dnsName` is compared without regard to case, and a trailing dot on either side is ignored: the query
  `INVENTORY.example.com.` matches.
- `dnsType` and `dnsClass`, when set, must be equal to the query's; left out, any type or class matches.
- `"not": true` in the matcher inverts it, as in an HTTP matcher.
- Only the first question of a query is answered.
- A query that no expectation matches is answered `NXDOMAIN`; so is the `AAAA` query for a name whose only
  expectation is for `A`.

Priorities, `times` and `timeToLive` work as for any expectation ([Creating expectations](creating-expectations.md)).

## Point the code under test at it

The code under test has to send its queries to the listener:

- a resolver your code or its library lets you configure: a custom resolver in Java or Go,
  `dns.setServers(['127.0.0.1:5053'])` in Node.js;
- in a container, the listener on port 53 and `/etc/resolv.conf` naming its address, since `resolv.conf` cannot name a
  port (see [Ports below 1024](#ports-below-1024) for running on 53).

## Serve other records

A `dnsResponse` has three record lists, `answerRecords`, `authorityRecords` and `additionalRecords`, and a
`responseCode`, `NOERROR` when left out. Every record has a `name`, a `type`, a `dnsClass` (`IN` when left out), a
`ttl` in seconds (`300` when left out) and the fields of its type:

| `type` | Fields | Java factory |
| --- | --- | --- |
| `A` | `value`: an IPv4 address | `DnsRecord.aRecord(name, ip)` |
| `AAAA` | `value`: an IPv6 address | `DnsRecord.aaaaRecord(name, ip)` |
| `CNAME` | `value`: the canonical name | `DnsRecord.cnameRecord(name, cname)` |
| `MX` | `priority`, `value`: the mail exchange | `DnsRecord.mxRecord(name, priority, exchange)` |
| `SRV` | `priority`, `weight`, `port`, `value`: the target | `DnsRecord.srvRecord(name, priority, weight, port, target)` |
| `TXT` | `value`: the text | `DnsRecord.txtRecord(name, text)` |
| `PTR` | `value`: the name pointed to | `DnsRecord.ptrRecord(name, pointer)` |

The inventory service also publishes an SRV record, which says on which port it listens; the `A` record of the target
goes in the additional section, so the client needs no second lookup:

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

A TXT value longer than 255 bytes, such as a DKIM key, is split into several character strings, as DNS requires;
resolvers join them again.

## Make a lookup fail

Set `responseCode` to the failure the code under test should see: `NXDOMAIN` (no such name), `SERVFAIL`, `REFUSED`,
`NOTIMP` or `FORMERR`. To test what happens when the inventory service's name stops resolving:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com" },
  "dnsResponse": { "responseCode": "SERVFAIL" },
  "priority": 10,
  "times": { "remainingTimes": 1 }
}'
```

With a higher priority and one use, this answers the next lookup with `SERVFAIL`, and the lookups after it get the
address again: the code under test can be checked to retry.

An expectation whose records cannot be written as DNS also answers `SERVFAIL`, and the reason goes to the log: an IP
address that does not parse, an `A` record given an IPv6 address, a label longer than 63 bytes, a name longer than 255.
A mistake in a record never turns into an answer that looks right.

## Verify the lookups

The server records each DNS query, so a verification can count them. The matcher is the one from the expectation:

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationTimes.atLeast;

mockServer.verify(dnsRequest("inventory.example.com", A), atLeast(1));
```

**JavaScript**

```javascript
// at least once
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

The REST example is not run by the page's check, which cannot send a DNS query first. To see the queries themselves,
retrieve them with a DNS matcher; a retrieval with no matcher lists HTTP requests only:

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

## Large answers

The listener answers over UDP only. An answer larger than the client's UDP limit, 512 bytes or the larger size the
client offers through EDNS(0) (usually 4096), is sent with as many whole records as fit and the TC (truncated) flag
set. A resolver retries a truncated answer over TCP, which the server does not serve, so the retry fails. Keep the
answer under the limit, or use a client that offers EDNS(0).

## When the server will not start

If DNS is on and the UDP port cannot be bound, the server does not start without DNS: it closes the HTTP port it had
opened and logs one line naming the port and the cause:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: BindException: Address already in use)
```

The wording after `underlying error:` depends on the platform; look for `Address already in use` or
`Permission denied`. A `dnsPort` that is not a port number at all, above 65535 for example, fails the same way, with
`its server could not start on UDP port …`.

The binary and the image exit with a non-zero status, so a container stops (on Kubernetes it restarts, then shows
`CrashLoopBackOff`). A server started from Java tests through the Java launcher fails its start with
`org.mockserver.netty.dns.DnsStartupException`, carrying the same message.

### The port is in use

- **The host's own DNS services.** Port 53 is often held by the host's resolver (systemd-resolved, dnsmasq). Port
  5353 is mDNS: in use on macOS, and on Linux hosts that run Avahi.
- **An application listening on IPv4 only, on macOS.** macOS would let the server bind the port beside it, but
  queries to `127.0.0.1` would reach that application, so the server refuses the port; the error names the conflict and
  gives an `lsof` command that finds the application.
- **Another server from the same configuration**: parallel test forks sharing one `mockserver.dnsPort`, or several
  instances on one host. All but the first fail. Give each its own port, or use `0`.

### Ports below 1024

On Linux, only root may bind a port below 1024, such as 53, unless `net.ipv4.ip_unprivileged_port_start` allows it. The
image runs as a user other than root. Docker sets that limit to `0` inside a container, so port 53 normally works
there; it fails with `--network host`, or wherever the limit is 1024. The error then says so and lists the ways out:

- listen on a port of 1024 or above and publish it as the port you want: `dnsPort=5053` with `-p 53:5053/udp`;
- run as root: `--user 0`;
- lower the limit: `--sysctl net.ipv4.ip_unprivileged_port_start=53`.

Adding the `NET_BIND_SERVICE` capability with `--cap-add` does not help: Docker does not grant it to a user other than
root.

## Reference

| Property | Default | What it sets |
| --- | --- | --- |
| `dnsEnabled` | `false` | whether the DNS listener runs |
| `dnsPort` | `0` (a free port) | its UDP port |

Each is also an environment variable (`MOCKSERVER_DNS_ENABLED`, `MOCKSERVER_DNS_PORT`), a system property
(`-Dmockserver.dnsEnabled=true`) and a line of the properties file ([Configuration](configuration.md)).

| Matcher field | Meaning |
| --- | --- |
| `dnsName` | the name queried, compared without regard to case or a trailing dot; required |
| `dnsType` | `A`, `AAAA`, `CNAME`, `MX`, `SRV`, `TXT` or `PTR`; any when left out |
| `dnsClass` | `IN`, `CH`, `HS` or `ANY`; any when left out |
| `not` | `true` inverts the match |

| `dnsResponse` field | Meaning |
| --- | --- |
| `answerRecords`, `authorityRecords`, `additionalRecords` | the records of each section, as in [Serve other records](#serve-other-records) |
| `responseCode` | `NOERROR` (default), `FORMERR`, `SERVFAIL`, `NXDOMAIN`, `NOTIMP` or `REFUSED` |

The full JSON of an expectation is in the [API reference](api.md).
