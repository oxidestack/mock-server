# Mocking DNS

How to mock DNS: A, AAAA, CNAME, MX, SRV, TXT and PTR records from the server's built-in UDP DNS server, matched and
verified with the same expectation API as HTTP.

<!-- example-env: MOCKSERVER_DNS_ENABLED=true -->

## See it in action

The server can run a built-in UDP DNS server alongside its HTTP(S) port, so a test can mock DNS resolution (an A record
pointing a hostname at a test double, an MX record, a deliberately missing record, and so on) with the same
expectation, matching and verification API it uses for HTTP. A DNS expectation matches on a `DnsRequestDefinition`
(the queried name, record type and class) and answers with a `DnsResponse` action (answer, authority and additional
records, and a response code).

1. **Enable DNS mocking.** The DNS server is off by default. Turn it on and, optionally, pick a port:

   ```java
   ClientAndServer mockServer = ClientAndServer.startClientAndServer(
       configuration().dnsEnabled(true).dnsPort(5353)
   );
   ```

   or, for the binary or the image, `MOCKSERVER_DNS_ENABLED=true` and `MOCKSERVER_DNS_PORT=5353` (publish the port
   over UDP: `-p 5353:5353/udp`). [DNS configuration](#dns-configuration) gives every way to set `dnsEnabled` and
   `dnsPort`, and what happens if the server cannot bind the port.

2. **Create a DNS expectation.** Match a query by name (and, optionally, record type) and answer with one or more
   records:

### DNS mocking code examples

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.DnsRequestDefinition.dnsRequest;
import static org.mockserver.model.DnsResponse.dnsResponse;
import static org.mockserver.model.DnsRecord.aRecord;
import static org.mockserver.model.DnsRecordType.A;

new MockServerClient("localhost", 1080)
    .when(
        dnsRequest("example.com", A)
    )
    .respondWithDns(
        dnsResponse()
            .withAnswerRecord(aRecord("example.com", "127.0.0.1"))
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).respondWithDns(
    { dnsName: "example.com", dnsType: "A" },
    {
        answerRecords: [
            { name: "example.com", type: "A", value: "127.0.0.1" }
        ],
        responseCode: "NOERROR"
    }
).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Unlike the other tabs, this JavaScript example answers only the first matching DNS query.** `respondWithDns` (and
every other `respondWith...` convenience method of the Node client) defaults its own `times` argument to
`{ remainingTimes: 1, unlimited: false }` when it is left out, unlike the server's own default (unlimited) that the
REST API, Java, Python, Ruby, Go and .NET examples get by leaving `times` out of the request. Pass an explicit `times`
as the third argument (a number, or `{ unlimited: true }`) to match more than once:
`respondWithDns(requestMatcher, dnsResponse, { unlimited: true })`.

**Python**

```python
from mockserver import MockServerClient, DnsRequestDefinition, DnsResponse, DnsRecord

client = MockServerClient("localhost", 1080)
client.when(
    DnsRequestDefinition.dns_request("example.com", dns_type="A")
).respond_with_dns(
    DnsResponse(
        answer_records=[DnsRecord.a_record("example.com", "127.0.0.1")],
        response_code="NOERROR"
    )
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.dns_request('example.com', dns_type: 'A')
).respond_with_dns(
  DnsResponse.new(
    answer_records: [DnsRecord.a_record('example.com', '127.0.0.1')],
    response_code: 'NOERROR'
  )
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.Upsert(mockserver.Expectation{
    HttpRequest: &mockserver.HttpRequest{DnsName: "example.com", DnsType: "A"},
    DnsResponse: &mockserver.DnsResponse{
        ResponseCode:  "NOERROR",
        AnswerRecords: []mockserver.DnsRecord{mockserver.ARecord("example.com", "127.0.0.1")},
    },
})
```

The Go client's fluent `Request()` builder has no DNS-matcher setter yet, so the DNS fields are set on the exported
`HttpRequest` struct and sent with `Upsert` instead of `When(...).RespondDns(...)`.

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    new HttpRequest { DnsName = "example.com", DnsType = "A" }
).RespondWithDns(
    DnsResponse.Response()
        .WithResponseCode("NOERROR")
        .WithAnswerRecord(DnsRecord.ARecord("example.com", "127.0.0.1"))
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "dnsName": "example.com",
    "dnsType": "A"
  },
  "dnsResponse": {
    "answerRecords": [
      { "name": "example.com", "type": "A", "value": "127.0.0.1" }
    ],
    "responseCode": "NOERROR"
  }
}'
```

A non-blank `dnsName` under `httpRequest` is what makes an expectation a DNS matcher rather than an HTTP one: it is not
a separate top-level field, which is why the matcher is still sent under the `httpRequest` key.

<!-- /tabs -->

**Rust and PHP expose only the `dnsResponse` action builder** (used, for example, with scenario state machines or an
expectation built from imported JSON): their `HttpRequest` type has no DNS-matcher fields yet, so they have no tab
above. Use the REST API form (or, in Rust, the client's raw JSON upsert) to set `dnsName`, `dnsType` and `dnsClass`.
Go's `HttpRequest` struct does carry these fields (shown above with `Upsert`), although its fluent `Request()` builder
has no setter for them yet. The [API reference](api.md) has the full JSON of an expectation.

## Supported record types

Each answer, authority or additional record (`org.mockserver.model.DnsRecord`) has a `name`, a `type`, an optional
`dnsClass` (`IN` when left out) and an optional `ttl` (300 seconds when left out, as in every example on this page),
plus fields for its type:

| Type | Fields | Java factory | Example value |
| --- | --- | --- | --- |
| A | `value` (IPv4 address) | `DnsRecord.aRecord(name, ip)` | `127.0.0.1` |
| AAAA | `value` (IPv6 address) | `DnsRecord.aaaaRecord(name, ip)` | `::1` |
| CNAME | `value` (target name) | `DnsRecord.cnameRecord(name, cname)` | `alias.example.com` |
| MX | `priority`, `value` (exchange) | `DnsRecord.mxRecord(name, priority, exchange)` | priority 10, `mail.example.com` |
| SRV | `priority`, `weight`, `port`, `value` (target) | `DnsRecord.srvRecord(name, priority, weight, port, target)` | `_sip._tcp.example.com` |
| TXT | `value` (text) | `DnsRecord.txtRecord(name, text)` | `v=spf1 -all` |
| PTR | `value` (pointer name) | `DnsRecord.ptrRecord(name, pointer)` | `host.example.com` |

A `DnsResponse` can also set `responseCode` (for example `NXDOMAIN` or `SERVFAIL`, to mock a resolution failure) and
carry `authorityRecords` and `additionalRecords` lists beside `answerRecords`. A query that no expectation matches is
answered `NXDOMAIN`. [DNS response size and record limits](#dns-response-size-and-record-limits) covers UDP truncation
and encoding failures.

An MX and a TXT record for one name, in one expectation:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "dnsName": "example.com",
    "dnsType": "MX"
  },
  "dnsResponse": {
    "answerRecords": [
      { "name": "example.com", "type": "MX", "priority": 10, "value": "mail.example.com" }
    ],
    "additionalRecords": [
      { "name": "example.com", "type": "TXT", "value": "v=spf1 -all" }
    ],
    "responseCode": "NOERROR"
  }
}'
```

## Verifying DNS requests

DNS queries are logged like any other request, so they can be verified with the same `verify(...)` API as HTTP
requests:

```java
import static org.mockserver.model.DnsRequestDefinition.dnsRequest;
import static org.mockserver.model.DnsRecordType.A;
import static org.mockserver.verify.VerificationTimes.once;

mockServerClient.verify(
    dnsRequest("example.com", A),
    once()
);
```

Over the REST API, the matcher goes in `httpRequest`, as in an expectation:

```sh nocheck
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
  "httpRequest": { "dnsName": "example.com", "dnsType": "A" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

It needs a DNS query to have been sent (with `dig`, below), which the example check cannot send.

## Querying the mock

Point a resolver at the DNS mock's host and UDP port, for example with `dig`:

```sh nocheck
dig @127.0.0.1 -p 5353 example.com A +short
```

Or make it the resolver of a client under test (for example by running the DNS listener on port 53 and pointing
`/etc/resolv.conf` at it in a container, since `resolv.conf` cannot set a port; a custom resolver in Java or Go; or
`dns.setServers([...])` in Node.js), so that your application's real DNS lookups resolve against the mock during a
test.

## DNS configuration

Each property can be set as a system property (`-Dmockserver.<name>=...` on the server's command line), an
environment variable, or in the properties file ([Configuration](configuration.md)).

### Enable DNS mocking

Turn the DNS mock server on or off. When on, the server starts a UDP DNS server that matches incoming DNS queries
against expectations. DNS expectations match with `DnsRequestDefinition` and answer with `DnsResponse`. Supported
record types: A, AAAA, CNAME, MX, SRV, TXT, PTR.

If DNS mocking is on and the server cannot open its [DNS port](#dns-port), the server **does not start**.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.dnsEnabled(boolean enable)`
- System property: `-Dmockserver.dnsEnabled=...`
- Environment variable: `MOCKSERVER_DNS_ENABLED=...`
- Property file: `mockserver.dnsEnabled=...`
- Example: `-Dmockserver.dnsEnabled="true"`

### DNS port

The UDP port of the DNS mock server. Set it to `0` to let the server choose a free port; it passes over a port another
application already uses, so queries to the chosen port on `127.0.0.1` reach the server. The port it chose can be
read:

- from the `dnsPort` field of the answer to `PUT /mockserver/status`, for example
  `{"ports":[1080],"dnsPort":53053,...}`, which leaves the field out while DNS mocking is off;
- from the start-up log line `DNS mock server started on port: ...`.

On this page's server, started with DNS mocking on:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/status" | jq .dnsPort
```

> [!WARNING]
> **Not in this server.** MockServer also hands out the chosen port in-process: `ClientAndServer.getDnsPort()`,
> `MockServer.getDnsPort()`, `MockServerRule.getDnsPort()`, the `${mockServerDnsPort}` Spring placeholder and the
> `@MockServerDnsPort` field. Through the [Java launcher](../java-launcher.md), which runs this server as a process,
> `getDnsPort()` throws `UnsupportedOperationException`; read `dnsPort` from `PUT /mockserver/status` instead, or set
> a fixed `dnsPort`.

The DNS port listens on the address set by `localBoundIP`, as the HTTP(S) port does, or on every address when that is
not set.

This setting is used only when [DNS mocking is on](#enable-dns-mocking). If the server cannot open the port, it **does
not start**: it closes the HTTP(S) port it had already opened and reports one line naming the port and the cause, for
example:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: BindException: Address already in use)
```

The text after `underlying error:` is the error as reported for the platform, so its exact wording varies; look in it
for `Address already in use` or `Permission denied`.

The usual causes are:

- **Another application is using the port.** On port 53 that is often the host's own resolver (for example
  systemd-resolved or dnsmasq); port 5353 belongs to mDNS and is normally in use on macOS, and on Linux hosts that run
  Avahi. On macOS this includes an application that listens on the port for IPv4 only (`0.0.0.0`): the operating
  system would let the server open the port too, but queries sent to `127.0.0.1` would then go to that application,
  so the server refuses the port, and the underlying error names the conflict and gives an `lsof` command that finds
  the application.
- **Another server was started with the same `dnsPort`**: test forks running in parallel that share one
  `mockserver.dnsPort` system property or properties file, or several instances on one host started from the same
  configuration. Every one but the first fails to start. Give each instance its own port, or use `0`.
- **The process is not allowed to use the port** (the underlying error is `Permission denied`): on Linux a port below
  1024, such as 53, can only be used by root, unless `net.ipv4.ip_unprivileged_port_start` allows it. The image runs
  as a non-root user, so this happens with `--network host` or wherever that setting is 1024 (Docker itself sets it to
  0 inside a container, so port 53 normally works there). For a port below 1024 the message says so and lists the
  fixes: choose a port of 1024 or above and publish it as the port you want (for example `-p 53:5053/udp` with
  `dnsPort=5053`), run the server as root (`--user 0`), or lower that setting
  (`--sysctl net.ipv4.ip_unprivileged_port_start=53`). Adding the `NET_BIND_SERVICE` capability with `--cap-add` does
  not help: Docker does not give it to a non-root user.

What you see depends on how you run the server:

- **Command line, Docker and Helm**: the process exits with a non-zero status after printing that line, so a
  container stops (and under Kubernetes restarts and reports `CrashLoopBackOff`) instead of running without DNS. Read
  the container log for the line. A `dnsPort` that is not a port number (above 65535, for example) fails the same way;
  the line then reads `its server could not start on UDP port ...`.
- **Started from Java tests** (`ClientAndServer.startClientAndServer(...)`, the JUnit 4 rule, the JUnit 5 extension
  and the Spring test listener, through the [Java launcher](../java-launcher.md)): the start throws
  `org.mockserver.netty.dns.DnsStartupException` carrying that message, as an HTTP port already in use does.

> [!WARNING]
> **Not in this server.** MockServer's Maven plugin and Spring Boot starter start Java MockServer; neither starts this
> server.

To run without DNS mocking, set `dnsEnabled` to `false` (the default).

- Type: `integer`, default `0`
- Java code: `ConfigurationProperties.dnsPort(int port)`
- System property: `-Dmockserver.dnsPort=...`
- Environment variable: `MOCKSERVER_DNS_PORT=...`
- Property file: `mockserver.dnsPort=...`
- Example: `-Dmockserver.dnsPort="5053"`

### DNS response size and record limits

The DNS mock listens on **UDP only**. A DNS response that does not fit the client's UDP payload limit is sent
truncated, with the TC ("truncated") flag set, carrying as many complete records as fit. The limit is 512 bytes, or the
larger buffer size the client advertises if it uses EDNS(0); most modern resolvers advertise 4096.

Standard resolvers answer the TC flag by retrying the query over TCP. Because the server does not serve DNS over TCP,
that retry has nowhere to go. If you need to return many records, keep the response under the limit or make sure your
client uses EDNS(0).

TXT values longer than 255 bytes are split across several character-strings, as RFC 1035 requires; resolvers rejoin
them, so a long value such as a DKIM key is delivered intact.

A record that cannot be encoded as valid DNS (an unparseable IP address, an A record given an IPv6 value, a name label
longer than 63 bytes, or a name longer than 255 bytes) makes the query be answered `SERVFAIL`, and the reason is
logged. This is deliberate: a successful-looking response built from unencodable configuration would hide the mistake.

---

*Derived from MockServer's documentation, [Mocking DNS](https://www.mock-server.com/mock_server/dns_mocking.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
