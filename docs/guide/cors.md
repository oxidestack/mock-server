# CORS support

How the server answers cross-origin (CORS) requests from browsers: to its own API and to mocked and proxied responses,
and how to configure both.

The server and its proxy support CORS with two separate policies:

- **The server's own API** (every `/mockserver/...` path, the dashboard's live log and the callback WebSocket) always
  answers CORS requests, but only from web pages it trusts: by default, pages on `localhost`, `127.0.0.1` or `[::1]`
  (any port, http or https), and pages the server serves itself, such as the dashboard, when the server is reached by
  localhost, an IP address, a single-word name, a name ending in `.svc`, `.svc.cluster.local` or `.internal`, or a
  `controlPlaneTrustedHostSuffixes` entry. Set `controlPlaneCorsAllowOrigin` to allow other origins. See
  [which web pages can use the server's own API](#which-web-pages-can-use-the-servers-own-api).
- **Mocked and proxied responses** only get CORS headers when `enableCORSForAllResponses` is on, and then follow
  `corsAllowOrigin`.

When CORS is on for mocked responses and `corsAllowMethods`, `corsAllowHeaders` and `corsAllowOrigin` are left at
their defaults (blank), the server sends:

```text
Access-Control-Allow-Origin: <request Origin>   # the requesting Origin is reflected; "*" when there is no Origin
Access-Control-Allow-Methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
Access-Control-Allow-Headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
Access-Control-Expose-Headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
Access-Control-Allow-Credentials: false
Access-Control-Max-Age: 0
```

> [!NOTE]
> For mocked responses the requesting `Origin` is reflected by default, so any site can read them. Set an explicit
> `corsAllowOrigin` to restrict which origin is permitted. This does not open the server's own API, which only
> `controlPlaneCorsAllowOrigin` does.

To reduce the risk from cross-site requests, configure the CORS headers to the minimum your use case needs, with the
[CORS configuration properties](#cors-configuration) below.

A more permissive approach, which suits most use cases, configures the CORS headers as follows:

```text
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
Access-Control-Allow-Headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
Access-Control-Expose-Headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
Access-Control-Max-Age: 300
```

For example, to enable that approach from Java, set it with MockServer's `ConfigurationProperties` class before the
server starts (the [Java launcher](../java-launcher.md) passes these to the server it starts):

```java
ConfigurationProperties.enableCORSForAllResponses(true);
ConfigurationProperties.corsAllowOrigin("*");
ConfigurationProperties.corsAllowMethods("CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
ConfigurationProperties.corsAllowHeaders("Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
ConfigurationProperties.corsMaxAgeInSeconds(300);
```

## CORS configuration

Every property below can be set as a system property (`-Dmockserver.<name>=...` on the server's command line), an
environment variable, or in the properties file; [Configuration](configuration.md) says how a value is read.

### Which web pages can use the server's own API

The server's own API (every `/mockserver/...` path, including MCP and metrics), the dashboard's live log and the
callback WebSocket only answer browser pages they trust. This is set by
[`controlPlaneCorsAllowOrigin`](#control-plane-cors-allow-origin). Left blank (the default), a page is trusted when it
is:

- on `localhost`, `127.0.0.1` or `[::1]`, on any port, over http or https (for example a front-end dev server on
  `http://localhost:3000` or a browser test), or
- served by the same server, at the same host and port, such as the dashboard, when you reach the server by
  `localhost`, an IP address, a single-word name such as a Docker, Compose or Kubernetes short service name
  (`http://mockserver:1080`), a Kubernetes service name ending in `.svc` or `.svc.cluster.local`, or a name ending in
  `.internal` (such as `host.docker.internal` or an AWS EC2 private DNS name).

A page the server serves at any other name, for example `https://mockserver.example.com`, is not trusted unless you
list it in `controlPlaneCorsAllowOrigin`, or its name ends in a suffix listed in
[`controlPlaneTrustedHostSuffixes`](#control-plane-trusted-host-suffixes). This is so even when
`controlPlaneCorsAllowOrigin` already lists other origins. It is what stops a DNS-rebinding attack from an ordinary
malicious web site, which points its own name at the server so that its page looks like one the server served.

A request to the server's own API, or a WebSocket connection, from any other page is refused with `403`, whatever its
method, before the server handles it and before any expectation can answer it; its preflight gets no
`Access-Control-Allow-*` headers. That includes `Origin: null`, which sandboxed iframes and pages opened from a file
send. Tools that are not browsers (curl, the client libraries, your tests' HTTP clients) send no `Origin` and are not
affected.

A refused request from another page, here one claiming `https://evil.example.com`:

```bash status=403
curl -i -X PUT "http://localhost:1080/mockserver/status" -H "Origin: https://evil.example.com"
```

answers:

```text
HTTP/1.1 403 Forbidden
content-type: text/plain; charset=utf-8

Forbidden for control plane - this browser origin is not allowed (see controlPlaneCorsAllowOrigin)
```

while the same request from a page on `localhost` is answered, with its origin reflected:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/status" -H "Origin: http://localhost:3000"
```

If a page on another host needs to call the server's API, for example a front-end served from
`https://app.example.com`, or the dashboard pointed at a server on another host, set `controlPlaneCorsAllowOrigin`
on that server to the page's origin. The same applies when the server sits behind a reverse proxy or Kubernetes
ingress that changes the `Host` header: the dashboard then looks like a page on another host, so set it to the address
you open the dashboard at, for example `https://mockserver.example.com`.

Mocked and proxied responses are separate: they only get CORS headers when
[`enableCORSForAllResponses`](#enable-cors-for-all-responses) is on, and then follow
[`corsAllowOrigin`](#cors-allow-origin-value), which does not affect the server's own API. A CORS preflight for a
request the server's own API serves (any `/mockserver/...` path, or a legacy path such as `/reset` or `/graphql` with
a method the API serves there) is answered by the server under its own rule, not by an expectation. An unmatched
preflight for another method on such a legacy path, for example `POST /graphql` to a mocked GraphQL API, allows only
the requested method.

This check stops other web sites using the server's API or WebSockets through a visitor's browser, including through
DNS rebinding. It does not stop:

- an attacker who controls how your machine looks up names (a hostile Wi-Fi network, a spoofing machine on the same
  local network, or someone who can change your cluster's DNS), who can still rebind any trusted name except an IP
  address or `localhost`;
- a rebinding attack on a public name you have chosen to trust;
- a site visited in a browser that uses the server as its proxy, because the page is then same-origin with the server.

If any of these applies, for example when you run the server on a laptop on public Wi-Fi, or untrusted pages may run
in a browser that can reach the server, also turn on
[control-plane authentication](control-plane-auth.md).

### Enable CORS for MockServer REST API

Answer CORS preflight (`OPTIONS`) requests that no expectation matches, for every path, using the
[`corsAllowOrigin`](#cors-allow-origin-value) policy. In practice it is always on once a preflight has been received:
the first CORS preflight the server answers itself turns it on. The server's own API answers preflights under its own
rule (see [which web pages can use the server's own API](#which-web-pages-can-use-the-servers-own-api)) whatever this
is set to.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.enableCORSForAPI(boolean enableCORSForAPI)`
- System property: `-Dmockserver.enableCORSForAPI=...`
- Environment variable: `MOCKSERVER_ENABLE_CORS_FOR_API=...`
- Property file: `mockserver.enableCORSForAPI=...`
- Example: `-Dmockserver.enableCORSForAPI="true"`

### Enable CORS for all responses

Enable CORS for mocked and proxied responses, using the [`corsAllowOrigin`](#cors-allow-origin-value) policy. The
server's own API always answers [trusted pages](#which-web-pages-can-use-the-servers-own-api), whatever this is set to.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.enableCORSForAllResponses(boolean enableCORSForAllResponses)`
- System property: `-Dmockserver.enableCORSForAllResponses=...`
- Environment variable: `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=...`
- Property file: `mockserver.enableCORSForAllResponses=...`
- Example: `-Dmockserver.enableCORSForAllResponses="true"`

### CORS allow origin value

The value of the `access-control-allow-origin` header of mocked and proxied responses (when
[`enableCORSForAllResponses`](#enable-cors-for-all-responses) is on). When blank, the request's `origin` is sent back.
It does not affect the server's own API, the dashboard or the callback WebSocket; use
[`controlPlaneCorsAllowOrigin`](#control-plane-cors-allow-origin) for those.

> [!NOTE]
> So that `access-control-allow-credentials` works, when [`corsAllowCredentials`](#cors-allow-credentials-value) is
> `true` the `access-control-allow-origin` header takes its value from the request's `origin` header instead of
> `corsAllowOrigin`.

- Type: `string`, default `""`
- Java code: `ConfigurationProperties.corsAllowOrigin(String corsAllowOrigin)`
- System property: `-Dmockserver.corsAllowOrigin=...`
- Environment variable: `MOCKSERVER_CORS_ALLOW_ORIGIN=...`
- Property file: `mockserver.corsAllowOrigin=...`
- Example: `-Dmockserver.corsAllowOrigin="*"`

### Control plane CORS allow origin

The browser origins allowed to use the server's own API (every `/mockserver/...` path), the dashboard's live log and
the callback WebSocket, as a comma-separated list such as `https://app.example.com, http://ci-browser:8080`. An allowed
page gets its `origin` sent back in `access-control-allow-origin`; any other page's requests and WebSocket connections
are refused with `403`, and its preflights get no CORS headers.

When blank (the default), pages on `localhost`, `127.0.0.1` or `[::1]` (http or https, any port) are allowed. Pages
the server serves itself, such as the dashboard, are also allowed when the server is reached by localhost, an IP
address, a single-word name, a name ending in `.svc`, `.svc.cluster.local` or `.internal`, or a
`controlPlaneTrustedHostSuffixes` entry, whatever this is set to (see
[`controlPlaneTrustedHostSuffixes`](#control-plane-trusted-host-suffixes)); to open the dashboard at any other name,
list its origin here, for example `https://mockserver.example.com`. `*` allows every web site to read from and change
the server through a visitor's browser, so only use it when nothing sensitive can be reached. See
[which web pages can use the server's own API](#which-web-pages-can-use-the-servers-own-api).

It can only be set when the server starts: `PUT /mockserver/configuration` ignores it and logs a warning, so a request
to the control plane cannot widen it.

- Type: `string`, default `""`
- Java code: `ConfigurationProperties.controlPlaneCorsAllowOrigin(String controlPlaneCorsAllowOrigin)`
- System property: `-Dmockserver.controlPlaneCorsAllowOrigin=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN=...`
- Property file: `mockserver.controlPlaneCorsAllowOrigin=...`
- Example: `-Dmockserver.controlPlaneCorsAllowOrigin="https://app.example.com"`

### Control plane trusted host suffixes

Extra host-name endings, as a comma-separated list such as `corp.example, k8s.example`, at which a page the server
serves itself, such as the dashboard, may use the server's own API and WebSockets. Use it when your Kubernetes cluster
uses a custom domain instead of `cluster.local`, or when you reach the server by a private name such as
`mockserver.corp.example`.

Without it, a page the server serves is trusted only when the server is reached by `localhost`, an IP address, a
single-word name (a Docker, Compose or Kubernetes short service name) or a name ending in `.svc`,
`.svc.cluster.local` or `.internal`. A suffix covers names below it (`mockserver.corp.example`), not the suffix
itself; `corp.example`, `.corp.example` and `*.corp.example` mean the same. A public suffix, under which anyone can
register a name, such as `com`, `co.uk` or `github.io`, is rejected: it trusts nothing and the server logs an error at
startup. The server also logs a warning for an entry it cannot use. Only list names public DNS cannot resolve: a
malicious site that can make a listed name point at the server can use the server's API through a visitor's browser
(DNS rebinding). Even a private name can be rebound by someone who controls your network's name lookups, so use
control-plane authentication where that matters.

It can only be set when the server starts: `PUT /mockserver/configuration` ignores it and logs a warning.

- Type: `string`, default `""`
- Java code: `ConfigurationProperties.controlPlaneTrustedHostSuffixes(String controlPlaneTrustedHostSuffixes)`
- System property: `-Dmockserver.controlPlaneTrustedHostSuffixes=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES=...`
- Property file: `mockserver.controlPlaneTrustedHostSuffixes=...`
- Example: `-Dmockserver.controlPlaneTrustedHostSuffixes="corp.example"`

### CORS allow methods value

The value of the `access-control-allow-methods` header.

The property's default is blank. When blank, the server does not send an empty header; it applies a built-in fallback
of `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`, so the control-plane API and the dashboard work
cross-origin out of the box. Set this property only if you need a narrower list of methods.

- Type: `string`, default `""` (effective default `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`)
- Java code: `ConfigurationProperties.corsAllowMethods(String corsAllowMethods)`
- System property: `-Dmockserver.corsAllowMethods=...`
- Environment variable: `MOCKSERVER_CORS_ALLOW_METHODS=...`
- Property file: `mockserver.corsAllowMethods=...`
- Example: `-Dmockserver.corsAllowMethods="CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE"`

### CORS allow headers value

The default value of the `access-control-allow-headers` and `access-control-expose-headers` headers.

Besides this value, any header named in a request's `access-control-request-headers` header is added to
`access-control-allow-headers` and `access-control-expose-headers` in the CORS response.

The property's default is blank. When blank **and** the preflight request carries no `access-control-request-headers`
header, the server applies a built-in fallback of
`Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`
rather than sending an empty header. When blank and the preflight does carry `access-control-request-headers`, the
server echoes back exactly the headers the browser asked to send. Setting it makes the listed headers always allowed;
any headers a preflight requests are still added to them.

- Type: `string`, default `""` (effective default
  `Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`)
- Java code: `ConfigurationProperties.corsAllowHeaders(String corsAllowHeaders)`
- System property: `-Dmockserver.corsAllowHeaders=...`
- Environment variable: `MOCKSERVER_CORS_ALLOW_HEADERS=...`
- Property file: `mockserver.corsAllowHeaders=...`
- Example:
  `-Dmockserver.corsAllowHeaders="Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization"`

### CORS allow credentials value

The value of the `access-control-allow-credentials` header.

> [!NOTE]
> So that `access-control-allow-credentials` works, when `corsAllowCredentials` is `true` the
> `access-control-allow-origin` header takes its value from the request's `origin` header instead of
> [`corsAllowOrigin`](#cors-allow-origin-value).

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.corsAllowCredentials(boolean allow)`
- System property: `-Dmockserver.corsAllowCredentials=...`
- Environment variable: `MOCKSERVER_CORS_ALLOW_CREDENTIALS=...`
- Property file: `mockserver.corsAllowCredentials=...`
- Example: `-Dmockserver.corsAllowCredentials="true"`

### CORS max age value

The value, in seconds, of the `access-control-max-age` header, which tells the browser how long it may cache a CORS
preflight (`OPTIONS`) response before sending another. Raise it to reduce the number of preflight requests a
browser-based client sends to a long-running server; the default of `0` tells the browser not to cache preflights at
all.

- Type: `int`, default `0`
- Java code: `ConfigurationProperties.corsMaxAgeInSeconds(int maxAgeInSeconds)`
- System property: `-Dmockserver.corsMaxAgeInSeconds=...`
- Environment variable: `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS=...`
- Property file: `mockserver.corsMaxAgeInSeconds=...`
- Example: `-Dmockserver.corsMaxAgeInSeconds=300`

## Examples

CORS is configured for the server, not per expectation. The examples below start (or configure) the server with the
same CORS settings in each language. The *Command Line* tab starts this server; the launchers in the client tabs
download and start Java MockServer, so against this server pass the same settings to the image or the binary, as the
*Command Line* tab does. The REST API tab changes a running server: the `enableCORS*` flags, the `corsAllow*` values
and `corsMaxAgeInSeconds` apply to every response written after the update. `controlPlaneCorsAllowOrigin` and
`controlPlaneTrustedHostSuffixes` are the exception: they can only be set at start.

### Enabled permissive CORS for all responses

<!-- tabs -->

**Java**

```java
ConfigurationProperties.enableCORSForAllResponses(true);
ConfigurationProperties.corsAllowMethods("CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
ConfigurationProperties.corsAllowHeaders("Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
ConfigurationProperties.corsAllowCredentials(true);
ConfigurationProperties.corsMaxAgeInSeconds(300);
```

Set these before the [Java launcher](../java-launcher.md) starts the server; it passes them to the process.

**JavaScript: mockserver-node**

```javascript
var mockserver = require('mockserver-node');
mockserver.start_mockserver({
    serverPort: 1080,
    systemProperties: "-Dmockserver.enableCORSForAllResponses=true " +
        "-Dmockserver.corsAllowMethods=\"CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE\" " +
        "-Dmockserver.corsAllowHeaders=\"Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization\" " +
        "-Dmockserver.corsAllowCredentials=\"true\" " +
        "-Dmockserver.corsMaxAgeInSeconds=\"300\""
});
```

`mockserver-node` starts Java MockServer; start this server as the *Command Line* tab does.

**Python**

```python
from mockserver import start_server

# the launcher passes these JVM system properties straight through to the server
server = start_server(port=1080, extra_args=[
    "-Dmockserver.enableCORSForAllResponses=true",
    "-Dmockserver.corsAllowMethods=CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE",
    "-Dmockserver.corsAllowHeaders=Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization",
    "-Dmockserver.corsAllowCredentials=true",
    "-Dmockserver.corsMaxAgeInSeconds=300",
])
```

The Python launcher starts Java MockServer; start this server as the *Command Line* tab does.

**Ruby**

```ruby
require 'mockserver-client'

# the launcher passes these JVM system properties straight through to the server
server = MockServer::BinaryLauncher.start(port: 1080, extra_args: [
    '-Dmockserver.enableCORSForAllResponses=true',
    '-Dmockserver.corsAllowMethods=CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE',
    '-Dmockserver.corsAllowHeaders=Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization',
    '-Dmockserver.corsAllowCredentials=true',
    '-Dmockserver.corsMaxAgeInSeconds=300'
])
```

The Ruby launcher starts Java MockServer; start this server as the *Command Line* tab does.

**Go**

```go
import (
    "os"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

// the launched server inherits these environment variables
os.Setenv("MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES", "true")
os.Setenv("MOCKSERVER_CORS_ALLOW_METHODS", "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE")
os.Setenv("MOCKSERVER_CORS_ALLOW_HEADERS", "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization")
os.Setenv("MOCKSERVER_CORS_ALLOW_CREDENTIALS", "true")
os.Setenv("MOCKSERVER_CORS_MAX_AGE_IN_SECONDS", "300")

server, _ := mockserver.StartServer(1080, "", nil)
```

The Go launcher starts Java MockServer; this server reads the same environment variables (the *Command Line* tab).

**.NET**

```csharp
using System;
using MockServer.Client;

// the launched server inherits these environment variables
Environment.SetEnvironmentVariable("MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES", "true");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_ALLOW_METHODS", "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_ALLOW_HEADERS", "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_ALLOW_CREDENTIALS", "true");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_MAX_AGE_IN_SECONDS", "300");

var server = MockServerBinaryLauncher.Start(port: 1080);
```

The .NET launcher starts Java MockServer; this server reads the same environment variables (the *Command Line* tab).

**Rust**

```rust
use mockserver_client::launcher;

// the launched server inherits these environment variables
std::env::set_var("MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES", "true");
std::env::set_var("MOCKSERVER_CORS_ALLOW_METHODS", "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
std::env::set_var("MOCKSERVER_CORS_ALLOW_HEADERS", "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
std::env::set_var("MOCKSERVER_CORS_ALLOW_CREDENTIALS", "true");
std::env::set_var("MOCKSERVER_CORS_MAX_AGE_IN_SECONDS", "300");

let server = launcher::start(1080).unwrap();
```

The Rust launcher starts Java MockServer; this server reads the same environment variables (the *Command Line* tab).

**PHP**

```php
use MockServer\BinaryLauncher;

// the launcher passes these JVM system properties straight through to the server
$server = (new BinaryLauncher())->start(1080, [
    '-Dmockserver.enableCORSForAllResponses=true',
    '-Dmockserver.corsAllowMethods=CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE',
    '-Dmockserver.corsAllowHeaders=Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization',
    '-Dmockserver.corsAllowCredentials=true',
    '-Dmockserver.corsMaxAgeInSeconds=300',
]);
```

The PHP launcher starts Java MockServer; start this server as the *Command Line* tab does.

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/configuration" -d '{
    "enableCORSForAllResponses": true,
    "corsAllowMethods": "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE",
    "corsAllowHeaders": "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization",
    "corsAllowCredentials": true,
    "corsMaxAgeInSeconds": 300
}'
```

**Command Line**

```sh nocheck
mock-server -Dmockserver.enableCORSForAllResponses=true \
  -Dmockserver.corsAllowMethods="CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE" \
  -Dmockserver.corsAllowHeaders="Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization" \
  -Dmockserver.corsAllowCredentials="true" \
  -Dmockserver.corsMaxAgeInSeconds="300" \
  -serverPort 1080
```

or the image, with the same settings as environment variables:

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=true \
  -e MOCKSERVER_CORS_ALLOW_METHODS="CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE" \
  -e MOCKSERVER_CORS_ALLOW_HEADERS="Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization" \
  -e MOCKSERVER_CORS_ALLOW_CREDENTIALS=true \
  -e MOCKSERVER_CORS_MAX_AGE_IN_SECONDS=300 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

These start a server, which the example check does not do.

<!-- /tabs -->

With that configuration, a mocked response to a page on `https://app.example.com` carries its CORS headers:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest":{"path":"/some/path"},"httpResponse":{"body":"some_response_body"}}'
-->

```bash
curl -i "http://localhost:1080/some/path" -H "Origin: https://app.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://app.example.com
access-control-allow-credentials: true
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-expose-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-max-age: 300
```

The next example answers CORS preflights on every path and sets permissive methods and headers. It does not let
another origin use the server's own API; for that, also set `controlPlaneCorsAllowOrigin` to that origin when the
server starts.

### Enabled permissive CORS preflights for every path

<!-- tabs -->

**Java**

```java
ConfigurationProperties.enableCORSForAPI(true);
ConfigurationProperties.corsAllowMethods("CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
ConfigurationProperties.corsAllowHeaders("Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
ConfigurationProperties.corsAllowCredentials(true);
ConfigurationProperties.corsMaxAgeInSeconds(300);
```

Set these before the [Java launcher](../java-launcher.md) starts the server; it passes them to the process.

**JavaScript: mockserver-node**

```javascript
var mockserver = require('mockserver-node');
mockserver.start_mockserver({
    serverPort: 1080,
    systemProperties: "-Dmockserver.enableCORSForAPI=true " +
        "-Dmockserver.corsAllowMethods=\"CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE\" " +
        "-Dmockserver.corsAllowHeaders=\"Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization\" " +
        "-Dmockserver.corsAllowCredentials=\"true\" " +
        "-Dmockserver.corsMaxAgeInSeconds=\"300\""
});
```

`mockserver-node` starts Java MockServer; start this server as the *Command Line* tab does.

**Python**

```python
from mockserver import start_server

# the launcher passes these JVM system properties straight through to the server
server = start_server(port=1080, extra_args=[
    "-Dmockserver.enableCORSForAPI=true",
    "-Dmockserver.corsAllowMethods=CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE",
    "-Dmockserver.corsAllowHeaders=Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization",
    "-Dmockserver.corsAllowCredentials=true",
    "-Dmockserver.corsMaxAgeInSeconds=300",
])
```

The Python launcher starts Java MockServer; start this server as the *Command Line* tab does.

**Ruby**

```ruby
require 'mockserver-client'

# the launcher passes these JVM system properties straight through to the server
server = MockServer::BinaryLauncher.start(port: 1080, extra_args: [
    '-Dmockserver.enableCORSForAPI=true',
    '-Dmockserver.corsAllowMethods=CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE',
    '-Dmockserver.corsAllowHeaders=Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization',
    '-Dmockserver.corsAllowCredentials=true',
    '-Dmockserver.corsMaxAgeInSeconds=300'
])
```

The Ruby launcher starts Java MockServer; start this server as the *Command Line* tab does.

**Go**

```go
import (
    "os"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

// the launched server inherits these environment variables
os.Setenv("MOCKSERVER_ENABLE_CORS_FOR_API", "true")
os.Setenv("MOCKSERVER_CORS_ALLOW_METHODS", "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE")
os.Setenv("MOCKSERVER_CORS_ALLOW_HEADERS", "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization")
os.Setenv("MOCKSERVER_CORS_ALLOW_CREDENTIALS", "true")
os.Setenv("MOCKSERVER_CORS_MAX_AGE_IN_SECONDS", "300")

server, _ := mockserver.StartServer(1080, "", nil)
```

The Go launcher starts Java MockServer; this server reads the same environment variables (the *Command Line* tab).

**.NET**

```csharp
using System;
using MockServer.Client;

// the launched server inherits these environment variables
Environment.SetEnvironmentVariable("MOCKSERVER_ENABLE_CORS_FOR_API", "true");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_ALLOW_METHODS", "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_ALLOW_HEADERS", "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_ALLOW_CREDENTIALS", "true");
Environment.SetEnvironmentVariable("MOCKSERVER_CORS_MAX_AGE_IN_SECONDS", "300");

var server = MockServerBinaryLauncher.Start(port: 1080);
```

The .NET launcher starts Java MockServer; this server reads the same environment variables (the *Command Line* tab).

**Rust**

```rust
use mockserver_client::launcher;

// the launched server inherits these environment variables
std::env::set_var("MOCKSERVER_ENABLE_CORS_FOR_API", "true");
std::env::set_var("MOCKSERVER_CORS_ALLOW_METHODS", "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE");
std::env::set_var("MOCKSERVER_CORS_ALLOW_HEADERS", "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization");
std::env::set_var("MOCKSERVER_CORS_ALLOW_CREDENTIALS", "true");
std::env::set_var("MOCKSERVER_CORS_MAX_AGE_IN_SECONDS", "300");

let server = launcher::start(1080).unwrap();
```

The Rust launcher starts Java MockServer; this server reads the same environment variables (the *Command Line* tab).

**PHP**

```php
use MockServer\BinaryLauncher;

// the launcher passes these JVM system properties straight through to the server
$server = (new BinaryLauncher())->start(1080, [
    '-Dmockserver.enableCORSForAPI=true',
    '-Dmockserver.corsAllowMethods=CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE',
    '-Dmockserver.corsAllowHeaders=Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization',
    '-Dmockserver.corsAllowCredentials=true',
    '-Dmockserver.corsMaxAgeInSeconds=300',
]);
```

The PHP launcher starts Java MockServer; start this server as the *Command Line* tab does.

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/configuration" -d '{
    "enableCORSForAPI": true,
    "corsAllowMethods": "CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE",
    "corsAllowHeaders": "Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization",
    "corsAllowCredentials": true,
    "corsMaxAgeInSeconds": 300
}'
```

**Command Line**

```sh nocheck
mock-server -Dmockserver.enableCORSForAPI=true \
  -Dmockserver.corsAllowMethods="CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE" \
  -Dmockserver.corsAllowHeaders="Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization" \
  -Dmockserver.corsAllowCredentials="true" \
  -Dmockserver.corsMaxAgeInSeconds="300" \
  -serverPort 1080
```

This starts a server, which the example check does not do.

<!-- /tabs -->

A preflight to a path no expectation matches is then answered with those headers, the headers the browser asked to
send added to the allowed ones:

```bash
curl -i -X OPTIONS "http://localhost:1080/some/other/path" \
  -H "Origin: https://app.example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: X-Trace-Id"
```

## See also

- [Configuration](configuration.md): how a configuration property is read, and the properties file.
- [Control plane authentication](control-plane-auth.md#control-plane-and-cors): restrict cross-origin access to
  the server's own API in shared or exposed environments.
- [HTTPS and TLS](tls.md): serve cross-origin requests securely over HTTPS.
- [OAuth2](oauth2.md): mock OAuth2 endpoints for browser-based clients that rely on CORS.

---

*Derived from MockServer's documentation, [CORS Support](https://www.mock-server.com/mock_server/CORS_support.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
