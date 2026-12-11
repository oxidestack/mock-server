# CORS

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/cors.md) · [中文](../i18n/zh/guide/cors.md) · [Español](../i18n/es/guide/cors.md)
<!-- languages:end -->

A web application running in a browser can call mock-server only when the server's answers carry the CORS headers
that browser expects. This page shows how to turn them on for the responses you mock, how to narrow them to one
origin, and which web pages may use the server's own API, which is protected separately.

The examples follow a shop's single-page app, served at `https://shop.example.com`, whose code reads the cart from
`GET /cart` and, before sending a `POST /checkout` with a custom header, makes the browser ask permission first:

```mermaid
sequenceDiagram
    accTitle: A browser asks permission before a cross-origin request
    accDescr: The page on shop.example.com sends a preflight OPTIONS to mock-server, gets the allowed methods and headers back, then sends the real POST.
    participant B as Browser, page on https://shop.example.com
    participant M as mock-server
    B->>M: OPTIONS /checkout, Origin and Access-Control-Request-Method: POST
    M-->>B: 200, Access-Control-Allow-Origin and Allow-Methods
    B->>M: POST /checkout, Origin: https://shop.example.com
    M-->>B: 201, Access-Control-Allow-Origin: https://shop.example.com
```

The server keeps two policies apart:

| Requests to | Get CORS headers | Set by |
| --- | --- | --- |
| Mocked and proxied responses (the data plane) | only when you turn them on | `enableCORSForAllResponses` and the `cors*` properties |
| The server's own API, under `/mockserver/`, and its WebSockets (the control plane) | always, but only for web pages it trusts | `controlPlaneCorsAllowOrigin`, `controlPlaneTrustedHostSuffixes` |

## Let a web app read mocked responses

Mock the cart:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/cart" },
  "httpResponse": { "body": "{\"items\": 2}" }
}'
```

The response carries no CORS headers yet, so a browser would hand the page an error instead of the cart:

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 12

{"items": 2}
```

Turn CORS on for every mocked and proxied response. On a running server, send the setting to the configuration
endpoint; it applies to every response written after it:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "enableCORSForAllResponses": true
}'
```

To have it from the start, set it when the server starts, as an environment variable of the image or a `-D` option
of the binary:

```sh nocheck
docker run --rm -p 1080:1080 -e MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=true quay.io/oxidestack/mock-server:9.2.1
```

```sh nocheck
mock-server run -p 1080 -Dmockserver.enableCORSForAllResponses=true
```

These two start a server, which is why the example check does not run them. Now the same request gets the page's
origin back, with the methods and headers the browser may use:

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-expose-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-max-age: 0
connection: keep-alive
content-length: 12

{"items": 2}
```

With the `cors*` properties left blank, as here, the server sends back whatever `Origin` the request carries, and
`*` when it carries none. Any web site a browser visits can then read the mocked responses; that is usually what a
test environment wants, and [Allow one origin only](#allow-one-origin-only) narrows it.

## Answer the browser's preflight

Before a request that is not a plain `GET` or form post, such as a `POST` with a JSON body or a custom header, the
browser sends a **preflight**: an `OPTIONS` request with `Origin` and `Access-Control-Request-Method` headers. When
no expectation matches a preflight, the server answers it itself, with `200` and the CORS headers, on every path:

```bash
curl -i -X OPTIONS http://localhost:1080/checkout \
  -H "Origin: https://shop.example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: X-Basket-Id"
```

```text
HTTP/1.1 200 OK
version: 9.2.0
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: X-Basket-Id
access-control-expose-headers: X-Basket-Id
access-control-max-age: 0
connection: keep-alive
content-length: 0
```

The headers the browser asked to send (`Access-Control-Request-Headers`) are allowed and exposed. An expectation
whose matcher has no `method`, or `OPTIONS`, matches the preflight too, and then its action answers it instead: give
your expectations a method when a browser calls them.

## Allow one origin only

Set `corsAllowOrigin` to the one origin your app runs at, and narrow the methods and headers to what it uses. Every
response then names that origin, whatever the request's `Origin` was, so a browser lets no other site read it:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "corsAllowOrigin": "https://shop.example.com",
  "corsAllowMethods": "GET, POST",
  "corsAllowHeaders": "Content-Type",
  "corsMaxAgeInSeconds": 600
}'
```

```bash
curl -i http://localhost:1080/cart -H "Origin: https://other.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: GET, POST
access-control-allow-headers: Content-Type
access-control-expose-headers: Content-Type
access-control-max-age: 600
```

A preflight that asks for more headers still gets them added to `corsAllowHeaders`: one asking for `X-Basket-Id` is
answered with `access-control-allow-headers: Content-Type, X-Basket-Id`. `corsMaxAgeInSeconds` lets the browser reuse
a preflight's answer for that many seconds instead of asking again before every request.

## Send cookies with cross-origin requests

A page that calls with `credentials: 'include'` (cookies or HTTP authentication) needs
`access-control-allow-credentials: true`, and the browser then refuses a `*` origin. Set `corsAllowCredentials`, and
the server answers with the request's own `Origin` in place of `corsAllowOrigin`:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "corsAllowCredentials": true
}'
```

```bash
curl -i http://localhost:1080/cart -H "Origin: https://other.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://other.example.com
access-control-allow-credentials: true
access-control-allow-methods: GET, POST
```

> [!WARNING]
> With credentials on, every origin's request is answered with that origin, so any site a browser visits can read
> the mocked responses with that browser's cookies. Use it where the mocked data is not sensitive.

## Which web pages can use the server's own API

The server's own API (every path under `/mockserver/`, including MCP and metrics), the dashboard's live log and the
callback WebSocket answer a browser only when the page that sends the request is one the server trusts. With
`controlPlaneCorsAllowOrigin` blank, the default, a page is trusted when it is:

- on `localhost`, `127.0.0.1` or `[::1]`, at any port, over http or https: a front-end dev server on
  `http://localhost:5173`, a browser test;
- served by the server itself, at the host and port the request goes to, such as the dashboard, when that host is
  `localhost`, an IP address, a single-word name (a Docker, Compose or Kubernetes short service name such as
  `http://mockserver:1080`), or a name ending in `.svc`, `.svc.cluster.local` or `.internal` (`host.docker.internal`,
  a cloud provider's private DNS name).

Tools that are not browsers (curl, the client libraries, your tests' HTTP clients) send no `Origin` and are not
affected. The settings in the sections above change nothing here.

A page on `localhost` gets its origin back:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: http://localhost:5173"
```

Any other page is refused with `403`, before the server handles the request and before an expectation could answer
it, whatever its method. Its preflight is answered with no `Access-Control-Allow-*` headers, so the browser does not
send the request at all. `Origin: null`, which sandboxed frames and pages opened from a file send, is refused too.

```bash status=403
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 403 Forbidden
content-type: text/plain; charset=utf-8
version: 9.2.0
connection: keep-alive
content-length: 98

Forbidden for control plane - this browser origin is not allowed (see controlPlaneCorsAllowOrigin)
```

A WebSocket connection from such a page is refused the same way.

### Let another page use the API

When a page on another host must drive the server, an admin tool at `https://admin.example.com` for example, list
its origin in `controlPlaneCorsAllowOrigin` when the server starts. The list replaces the `localhost` default: name
every origin you need, separated by commas.

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN="https://admin.example.com, http://localhost:5173" \
  quay.io/oxidestack/mock-server:9.2.1
```

It can be set only at start: `PUT /mockserver/configuration` ignores it and logs a warning, so a request to the
server cannot widen who may send it requests. `*` lets every web site read and change the server through its
visitors' browsers; use it only where nothing reachable from the server matters.

### Open the dashboard at another name

The dashboard is a page the server serves itself, so it is trusted at the names listed above. Reached at any other
name, `https://mocks.example.com` behind an ingress for example, it is refused like a foreign page, even when
`controlPlaneCorsAllowOrigin` lists other origins. Either list that address in `controlPlaneCorsAllowOrigin`, or, for
a private domain your network resolves (a Kubernetes cluster domain other than `cluster.local`, a corporate zone),
add its ending to `controlPlaneTrustedHostSuffixes`:

```sh nocheck
mock-server run -p 1080 -Dmockserver.controlPlaneTrustedHostSuffixes=corp.example
```

The dashboard at `https://mocks.corp.example` is then trusted. A suffix covers the names below it, not the suffix
itself; `corp.example`, `.corp.example` and `*.corp.example` mean the same. A public suffix, one under which anyone
can register a name (`com`, `co.uk`, `github.io`), trusts nothing: the server logs an error for it at start-up, and a
warning for any other entry it cannot use. Like the origin list, it is fixed at start.

### What the check protects against

The trust rule stops other web sites from using the server's API and WebSockets through a visitor's browser,
including by **DNS rebinding**: a malicious site points its own name at the server's address, so that its page
looks like one the server served. That is why a page served at an arbitrary name is not trusted. The rule does not
stop:

- someone who controls how your machine resolves names (a hostile Wi-Fi network, a spoofing host on your local
  network, write access to your cluster's DNS), who can rebind any trusted name except an IP address or `localhost`;
- a rebinding attack on a public name you chose to trust;
- a site visited in a browser that uses the server as its proxy, because that page is then same-origin with the
  server.

Where any of these can happen, on a laptop on public Wi-Fi or where untrusted pages run in a browser that reaches the
server, also require [control plane authentication](control-plane-auth.md).

A preflight to a path the server's API serves (anything under `/mockserver/`, and an old unprefixed path such as
`/reset` with a method the API serves there) is answered under this rule, never by an expectation. A preflight for
another method on such a path, `POST /graphql` to a mocked GraphQL API for example, that no expectation matches is
answered with that one method allowed.

## Reference

Each property is set as an environment variable, a `-Dmockserver.<name>=` option, or a line of the properties file
([Configuration](configuration.md)). The data-plane properties can also be changed on a running server with
`PUT /mockserver/configuration`; the two control-plane ones cannot.

| Property | Environment variable | Default | What it does |
| --- | --- | --- | --- |
| `enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | `false` | Adds the CORS headers below to every mocked and proxied response. |
| `enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | `false` | Answers a preflight no expectation matches with the CORS headers below, on every path. The server turns it on itself at the first such preflight, so it is in effect always on. |
| `corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | blank | `access-control-allow-origin`. Blank sends back the request's `Origin`, or `*` without one. Ignored while `corsAllowCredentials` is on. |
| `corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | blank | `access-control-allow-methods`. Blank sends `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`. |
| `corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | blank | `access-control-allow-headers` and `access-control-expose-headers`, plus the headers a preflight asks for. Blank, and nothing asked for, sends `Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`. |
| `corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | `false` | `access-control-allow-credentials`. When `true`, the allowed origin is the request's `Origin`. |
| `corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | `0` | `access-control-max-age`: how long a browser may cache a preflight's answer. `0` asks it not to. |
| `controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | blank | The origins, comma-separated, that may use the server's own API and WebSockets. Blank allows pages on `localhost`, `127.0.0.1` and `[::1]`. Set at start only. |
| `controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | blank | Name endings, comma-separated, at which a page the server serves itself is trusted. Public suffixes are rejected. Set at start only. |

## Where to go next

| To | Read |
| --- | --- |
| require a token, a client certificate or a password for the server's own API | [Control plane authentication](control-plane-auth.md) |
| serve the mocks over HTTPS, as most web apps expect | [HTTPS and TLS](tls.md) |
| mock the login flow of a browser app | [OAuth2](oauth2.md) |
| set any property, and see how its value is read | [Configuration](configuration.md) |
