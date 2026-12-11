# Network latency

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/network-latency.md) · [中文](../i18n/zh/guide/network-latency.md) · [Español](../i18n/es/guide/network-latency.md)
<!-- languages:end -->

When a service is slow, or slow now and then, the first question is where the time goes: in reaching the service, in
the service working out its answer, or in the answer's transfer. mock-server, in the path as a proxy, times every
request it forwards and can flag the slow ones and count them in its metrics. This page finds the slow calls of the
order service of [Getting started proxying](proxy.md), whose inventory service sometimes takes most of a second to
answer.

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true -->

```mermaid
sequenceDiagram
    accTitle: The three phases mock-server times for a forwarded request
    participant M as mock-server
    participant I as Inventory service
    Note over M: request started
    M->>I: TCP connect, TLS handshake
    Note over M: connection established (connect time)
    M->>I: GET /inventory/42
    Note over I: the service works out its answer
    I-->>M: first byte of the response (time to first byte)
    I-->>M: rest of the body
    Note over M: response received (total time)
```

## Start the server with timing on

Every forwarded request is timed; nothing needs turning on for that. Flagging slow requests and the latency metrics
are settings. Start the server with a threshold of 500 ms and metrics on:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true \
  quay.io/oxidestack/mock-server:9.2.1
```

To reproduce a slow service with the stand-in of [Getting started proxying](proxy.md#start-the-server-and-a-service-to-proxy),
give its answer a delay of 600 ms, and send a request through the proxy (the example check has no service on port 8081,
so it does not run this block):

```bash nocheck
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 600 }
  }
}'
curl -s -x http://localhost:1080 http://localhost:8081/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}", "delay": {"timeUnit": "MILLISECONDS", "value": 600}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## See the timing of each request

The server keeps a `timing` with each forwarded response, in the log entry for the forward. Retrieve the log entries of
the traffic and pick it out:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=LOG_ENTRIES" \
  -d '{ "path": "/inventory/42" }' | jq '.[] | select(.type == "FORWARDED_REQUEST") | .httpResponse.timing'
```

```json
{
  "connectionEstablishedMillis": 1796178700561,
  "connectionTimeInMillis": 2,
  "requestStartedMillis": 1796178700559,
  "responseReceivedMillis": 1796178701164,
  "timeToFirstByteInMillis": 605,
  "totalTimeInMillis": 605
}
```

| Field | What it measures |
| --- | --- |
| `requestStartedMillis` | when the server started the forward, in milliseconds since the epoch |
| `connectionEstablishedMillis` | when the connection to the service was ready |
| `responseReceivedMillis` | when the whole response had arrived |
| `connectionTimeInMillis` | from the start to a ready connection: name lookup, TCP connect and, for HTTPS, the TLS handshake |
| `timeToFirstByteInMillis` | from the start to the first byte of the response: the connection time plus the time the service took to answer |
| `totalTimeInMillis` | from the start to the last byte of the response |

From those, each phase of the request:

- **Connect**, `connectionTimeInMillis`: high values point at the network, name resolution or a slow TLS handshake.
- **Wait**, `timeToFirstByteInMillis − connectionTimeInMillis`: the time the service spent before it answered; here
  603 ms, nearly all of it the stand-in's delay. Slowness inside the service shows up here.
- **Receive**, `totalTimeInMillis − timeToFirstByteInMillis`: the transfer of the body; high values point at a large
  answer or a slow link.

The timing is in the log entries (`format=LOG_ENTRIES`, also `GET /mockserver/retrieve?type=LOGS`) and in the
dashboard's log. The plain JSON of `REQUEST_RESPONSES` leaves it out, and the HAR export leaves each entry's `timings`
empty (`wait`, `receive` and `send` `0`, the others `-1`), so take the figures from the log entries.

## Flag slow requests

Scanning every timing for the slow ones is slow work. With `slowRequestThresholdMillis` above `0`, the server flags
each forwarded request whose total time is over it: it logs a `WARN` entry, which the dashboard and the log retrieval
show, and counts it in the `mock_server_slow_requests_total` metric when metrics are on.

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" | grep -A10 'slow forwarded request'
```

The entry names the request, its time and the threshold:

```text
slow forwarded request

  GET /inventory/42

 took

  605

 ms (threshold

  500

 ms)
```

The threshold is `0`, off, by default. Set it as an environment variable, `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS`,
on the command line, `-Dmockserver.slowRequestThresholdMillis=500`, or in the properties file,
`mockserver.slowRequestThresholdMillis=500` ([Configuration](configuration.md)). It applies to forwarded and proxied
requests only.

## Latency percentiles from the metrics

With metrics on (`metricsEnabled`), `GET /mockserver/metrics` serves Prometheus metrics, among them histograms of how
long requests took:

| Metric | What it times |
| --- | --- |
| `mock_server_request_duration_seconds` | every request the server handles, mocked, forwarded or to the control plane, until the response is handed over to be written |
| `mock_server_request_transport_duration_seconds` | the same requests, from reading the request's headers to writing the response's last byte |
| `mock_server_request_duration_by_method_seconds` | as the first, with a `method` label; only with `metricsRequestDurationRouteLabels` on |
| `mock_server_slow_requests_total` | the forwarded requests over `slowRequestThresholdMillis` |

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^mock_server_(slow_requests_total|request_duration_seconds_count)'
```

```text
mock_server_request_duration_seconds_count 7
mock_server_slow_requests_total 1.0
```

The `method` label takes the standard HTTP methods only, so it cannot multiply the number of series. Queries for
Prometheus:

```text
# 95th percentile over every request, in a 15-minute window
histogram_quantile(0.95, rate(mock_server_request_duration_seconds_bucket[15m]))

# 95th percentile of GET requests
histogram_quantile(0.95, rate(mock_server_request_duration_by_method_seconds_bucket{method="GET"}[15m]))

# slow forwarded requests per second, in a 5-minute window
rate(mock_server_slow_requests_total[5m])
```

[Observability](observability.md) lists every metric and how to scrape them.

## In Kubernetes

Put the server in the path of the dependency you want to time, by any of the patterns of [Chaos proxy in
Kubernetes](chaos-kubernetes.md): a Service that sends the calls to mock-server, which forwards them to the real
backend; `HTTP_PROXY` and `HTTPS_PROXY` on the application; or a sidecar in the application's pod. Then set the same
environment on the mock-server container:

```yaml
env:
  - name: MOCKSERVER_METRICS_ENABLED
    value: "true"
  - name: MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS
    value: "500"
  - name: MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS
    value: "true"
```

and have Prometheus scrape `/mockserver/metrics`. The same server can inject faults into some forwards while it times
all of them ([Chaos testing](chaos-testing.md)).

## What the timing does not show

The server works at the HTTP layer, and times its own connection to the service. It does not show:

- what happens between the client and mock-server: the timing starts when the server forwards;
- name resolution on its own: it is part of the connect time;
- packets: retransmissions, packet loss and congestion need a packet capture or TCP analysis tool, beside this view;
- traffic not sent to it: the server times only what passes through it.
