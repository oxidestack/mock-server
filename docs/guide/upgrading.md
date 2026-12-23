# Upgrading

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/upgrading.md) · [中文](../i18n/zh/guide/upgrading.md) ·
[Español](../i18n/es/guide/upgrading.md)
<!-- languages:end -->

This page takes a deployment of mock-server from the release it runs to a newer one. It has one section per release,
newest first, saying what that release asks of you; the steps that are the same for every upgrade come first.
Switching a project from the Java server to this one is [Moving from MockServer](migrating.md).

```mermaid
flowchart TD
    accTitle: Upgrading across several releases
    A[Find the release you run] --> B[Read the section of every newer release, oldest first]
    B --> C[Make each Action required change]
    C --> D[Replace the image or binary with the newest release, in one step]
    D --> E{First requests and health check fine?}
    E -->|yes| F[Done]
    E -->|no| G[Put the previous version back]
```

## How to read the sections

Apply the sections of every release newer than yours, the oldest first: going from 9.2.0 to a later release takes the
section of each release in between, then that of the release you install. Install only the newest: a release never
needs an earlier one installed first. Each section has three lists:

- **Action required**: a change to make before or with the upgrade;
- **Deprecated**: something that still works and will stop working in a later release;
- **Removed**: something that no longer works.

A release with nothing in a list says so. Everything else a release changed is in the
[changelog](https://github.com/oxidestack/mock-server/blob/main/CHANGELOG.md). Only releases have sections: a
release candidate (`-rc.N`) is described on its GitHub release, and what it changes appears here under the release
that ships it. The version picker at the top of this site switches to the documentation of the release you run.

## How to upgrade

The server keeps expectations and recorded requests in memory and writes no files unless you configure persistence or
recording. An upgrade therefore replaces the container or the binary and nothing else, and a rollback is the same step
with the version you had. There is no JVM to upgrade along with it. Expectations that are not loaded again at
start-up, from an initializer file or from your tests, are gone after the restart; initializer files are read as
9.2.0 reads them.

1. Make the **Action required** changes of every section newer than your release to your configuration, environment
   variables, chart values and tests.
2. Replace the server:
   - **`docker run` or Docker Compose**: change the image's tag, `quay.io/oxidestack/mock-server:<version>`, and
     start it again (`docker compose up -d`).
   - **Helm**: upgrade the release to the chart of the new version, which installs the image of the same version:
     `helm upgrade mock-server oci://quay.io/oxidestack/charts/mock-server --version <version>`, with your values
     file ([Helm and Kubernetes](kubernetes.md)).
   - **Testcontainers**: change the image's tag in the image name your tests give the module
     ([Testcontainers](testcontainers.md#pin-the-images-version)).
   - **The binary**: download the new release's archive and verify it ([Installation](installation.md#download-the-binary)),
     then replace the executable; for the Java launcher, point `mockServer.binary` or `MOCK_SERVER_BINARY` at it.
3. Watch the first minutes: the health check, the status codes of the first requests and, if you scrape them, the
   metrics at `/mockserver/metrics`. To roll back, repeat step 2 with the previous version.

Run your test suite against the new release before it serves anyone else's.

## Upgrading to 9.4.1

### Action required

- **`initializationJsonPath` and `initializationOpenAPIPath` are now start-up only.** A `PUT /mockserver/configuration`
  that supplies a different value for either is accepted but does not change it: the server logs a warning, and
  `GET /mockserver/configuration` keeps reporting the value it started with. Set both as properties or environment
  variables when the server starts. If a test or script pointed them at other files while the server ran, load those
  expectations instead with `PUT /mockserver/expectation`, or with `PUT /mockserver/openapi` for an OpenAPI
  specification.

### Deprecated

Nothing.

### Removed

Nothing.

## Upgrading to 9.4.0

### Action required

- **`customJsonUnitMatchersClass` is now start-up only.** A `PUT /mockserver/configuration` that supplies another
  value is ignored with a warning, and `GET /mockserver/configuration` reports the value in force. Set it as a
  property or environment variable when the server starts. The server loads no Java classes, so the setting still
  does nothing.

### Deprecated

Nothing.

### Removed

Nothing.

## Upgrading to 9.3.0

### Action required

- **Proxied requests that look like API calls.** A request a proxy client sends through the server to another host,
  in absolute form (`PUT http://upstream/mockserver/clear`) or inside a `CONNECT` or SOCKS tunnel (`PUT /clear`), is
  matched against expectations and forwarded, even when its path is one of the server's own API routes; before, the
  control plane served it. A client that managed the server through the proxy under another host's name must address
  the server itself instead: its own address, a port it listens on, or loopback. A request that another server
  forwarded as a proxy (`x-forwarded-by: MockServer_…`) is no longer served by any control plane: it is answered `404`
  on a control-plane path. The `x-forwarded-by` header no longer appears in recorded expectations
  ([Debugging proxied traffic](debugging-proxied-traffic.md#calls-that-look-like-the-servers-own-api)).

- **Proxy credentials cover every proxy protocol.** With `proxyAuthenticationUsername` and
  `proxyAuthenticationPassword` set, a SOCKS5 client must authenticate with that username and password, a SOCKS4
  client is refused (SOCKS4 has no password), and an HTTP/3 `CONNECT-UDP` needs a `Proxy-Authorization` header.
  Configure the client with the credentials, or leave them unset for an open proxy.
- **Settings that are now start-up only.** `velocityDisallowClassLoading`, `javascriptAllowedClasses`,
  `javascriptDisallowedClasses` and the AsyncAPI Kafka and MQTT TLS stores (`asyncKafkaSsl*`, `asyncMqttSsl*`) are
  read at start-up only. A `PUT /mockserver/configuration` that supplies another value is ignored with a warning,
  and an AsyncAPI request that names a key or trust store is refused. Set them as properties or environment
  variables when the server starts.

### Deprecated

Nothing.

### Removed

- `http1PipeliningInOrder`: pipelined HTTP/1.1 requests are now always answered in the order they arrived. A
  configuration that still sets it starts, with a warning.

## Upgrading to 9.2.0

The first release of mock-server. It serves the REST API, the data plane and the configuration of the 9.2.0 release
it is numbered after, the `version` response header included, so clients of version 9.2.0 work unchanged; every known
difference is a row of [`docs/divergences.md`](../divergences.md). A deployment moving from the Java image makes the
changes below; [Moving from MockServer](migrating.md) has the whole move.

### Action required

- **JavaScript templates.** A `JAVASCRIPT` response or forward template fails: the server has no JavaScript engine,
  and no image variant adds one. Rewrite such templates in Velocity or Mustache
  ([Response templates](response-templates.md)).
- **Java classes.** Callback classes (`httpResponseClassCallback`, `httpForwardClassCallback`), an
  `initializationClass` and server extensions are not loaded from jars in `/libs` or `/extensions`: the server names
  each jar it finds there in a warning and ignores it. A callback or an initializer is a
  [callback plugin](../callback-plugins.md), native or WASM, named in `MOCKSERVER_CALLBACK_PLUGINS`; write it before
  you upgrade a deployment that needs one.
- **JVM settings.** `JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `MOCKSERVER_JAVA_OPTS`, the thread-pool counts and the
  `javascript*` properties have no effect, and the server names the ones it finds in one `WARN` line at start-up.
  Move any `-Dmockserver.<name>=<value>` inside those variables to `MOCKSERVER_<NAME>` or the properties file;
  `mock-server migrate` does this rewrite. Memory is bounded by the container's limit and by `maxExpectations` and
  `maxLogEntries`, at about 4.6 KiB of resident memory for each log entry kept ([Operations](operations.md#memory)).
- **Metrics.** `/mockserver/metrics` serves the standard `process_*` series and `mock_server_native_build_info` in
  place of the `jvm_gc_*`, `jvm_memory_*` and `jvm_threads_*` series; the `mock_server_*` request and chaos series are
  unchanged. Change any dashboard panel or alert that reads a `jvm_*` series.

### Deprecated

Nothing.

### Removed

- **Image variants.** One image is published per version, for amd64 and arm64; there are no `graaljs`, `snapshot`,
  `root`, `root-snapshot`, `local`, `aot` or `clustered` variants. Clustering and HTTP/3 are in the one image.
- **WAR packages.** `mockserver-war` and `mockserver-proxy-war` have no counterpart: run the container beside the
  servlet container ([Running the server](running.md#web-archive-war)).
- **Dashboard analytics.** `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` and `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` are empty
  in the image, so the dashboard sends no analytics unless you set both ([Dashboard privacy](dashboard-privacy.md)).
- **The console log's layout.** Console lines are the server's own: a UTC timestamp, the level, the source and the
  port, then the message. The line a Testcontainers wait reads, `started on port: 1080`, is kept, and the event log
  (`retrieve?type=LOGS`, `LOG_ENTRIES`, the dashboard) is unchanged; a pipeline that parses the other console lines
  needs new patterns ([Operations](operations.md#logging)).
