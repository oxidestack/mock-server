# Installation

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/installation.md) · [中文](../i18n/zh/guide/installation.md) · [Español](../i18n/es/guide/installation.md)
<!-- languages:end -->

mock-server is one static executable, `mock-server`, that behaves as MockServer does on the wire. The simplest way to
get it is its container image, which holds that executable and nothing else; the other ways are its Helm chart, the
executable downloaded from a release, and building it from this repository. This page runs the image, downloads the
binary, builds the binary and the image from source, and says how a Java test suite reaches the server. Every
command here is one the repository defines (`Makefile`, `Dockerfile`, `Cargo.toml`) or one its release publishes.

What a release publishes:

- the **container image**, `quay.io/oxidestack/mock-server`, for `linux/amd64` and `linux/arm64`, mirrored to
  `ghcr.io/oxidestack/mock-server` ([Run the image](#run-the-image));
- the **Helm chart**, `oci://quay.io/oxidestack/charts/mock-server`, mirrored to ghcr.io
  ([Helm and Kubernetes](kubernetes.md));
- on the GitHub release page, the **executable** for Linux and macOS ([Download the binary](#download-the-binary)),
  the chart's package, the SBOMs, and the signatures and provenance of every file.

> [!WARNING]
> **Not in this server.** MockServer is also published as jars and a WAR on Maven Central, as npm and Grunt modules,
> as a Homebrew formula and as the JVM-less bundle its clients download. Each of those is Java MockServer:
> `brew install mockserver` and `npx -p mockserver-node mockserver run` start it, not this server. MockServer's
> clients themselves are used unchanged ([From Java tests](#from-java-tests); [Clients](clients.md) for every language).

## Run the image

The image runs the server as a separate container, in any environment with Docker, without installing anything else:
it holds the one executable, and keeps the running server apart from the rest of the system.

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The typical sequence is to install Docker, pull the image, and run the container; how the container is run can be
changed with ports, environment variables, mounted files and arguments, each below.

### Install Docker

To install Docker, see [its installation instructions](https://docs.docker.com/get-docker/).

### Pull the image

```sh
docker pull quay.io/oxidestack/mock-server:9.2.0-rc.1
```

This is not strictly needed, as `docker run` pulls an image it does not have; pulling makes sure you have the tag's
current image.

The image is published to quay.io for `linux/amd64` and `linux/arm64` under one tag, and mirrored, with the same
digest, signature and attestations, to the GitHub Container Registry:

```sh
docker pull ghcr.io/oxidestack/mock-server:9.2.0-rc.1
```

A version follows the MockServer release it matches: `9.2.0` is a drop-in for MockServer 9.2.0's image. A release is
tagged `<version>`, `mockserver-<version>` (the tag MockServer's own image carries) and `latest`; a release candidate,
`9.2.0-rc.1`, is tagged only with its version.

> [!WARNING]
> **Not in this server.** MockServer's image comes from Docker Hub (`mockserver/mockserver`), GHCR and AWS ECR Public,
> in variants: `-graaljs`, `-http3`, `clustered-`, `-aot` and snapshot tags. This image is on quay.io and ghcr.io only,
> and has one variant: HTTP/3 and clustering are in every image, and there is no GraalJS (a JavaScript template fails
> here as on MockServer's standard image).

### Verifying an image

Every released image is signed with [cosign](https://docs.sigstore.dev/cosign/overview/), keyless, by the release
workflow of `oxidestack/mock-server`, and carries its SLSA build provenance and an SPDX SBOM per architecture as
attestations. There is no public key to download: the signature names the workflow that made it. With
[cosign](https://docs.sigstore.dev/cosign/system_config/installation/) and the [GitHub CLI](https://cli.github.com/):

```sh
cosign verify quay.io/oxidestack/mock-server:9.2.0-rc.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.0-rc.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://quay.io/oxidestack/mock-server:9.2.0-rc.1 --repo oxidestack/mock-server
```

A successful `cosign verify` prints the verified signature and exits with status 0. The same commands verify the
ghcr.io copy (`ghcr.io/oxidestack/mock-server:9.2.0-rc.1`). Each release's GitHub page carries the commands for its
version, and its SBOMs as files.

### Run the container

```sh
docker run -d --rm -P quay.io/oxidestack/mock-server:9.2.0-rc.1
```

`-P` maps every port the image exposes (`1080`) to a free port of the host. `docker ps` shows which:

```sh
docker ps
```

### No interactive shell

The image is `FROM scratch`: the executable, the licences, and an empty `/config` owned by the server's user. There is
no shell and no package manager, so `docker exec <name> sh` does not work; `docker exec <name> /mock-server
healthcheck` does. Nothing else in the image can be attacked or needs patching.

### Configure port mapping

The image exposes one port:

- `serverPort` `1080`, for mocks, the proxy and the control plane, over HTTP, HTTPS and SOCKS alike.

Map a host port to it with `-p <host port>:<container port>`:

```sh
docker run -d --rm -p <serverPort>:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

For example:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

### HTTP/3

The image serves HTTP/3: set `MOCKSERVER_HTTP3_PORT` and publish that port as **UDP**:

```sh
docker run -d --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

If the server cannot open the HTTP/3 port, it does not start: it exits with the reason instead of running without
HTTP/3.

> [!NOTE]
> **Only in this server.** Every image serves HTTP/3; there is no `-http3` tag to switch to, nor one being retired.

### Environment variables

The server is configured through environment variables as MockServer's image is: ports, the log level and every
[configuration property](configuration.md), each `mockserver.<name>` as `MOCKSERVER_<NAME>`. For example:

```sh
docker run -d --rm -p 1090:1090 --env MOCKSERVER_LOG_LEVEL=TRACE --env MOCKSERVER_SERVER_PORT=1090 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

`MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE` caps the request body that conversation-aware LLM matchers parse (default
1 MiB, clamped to 16 KiB to 64 MiB), as in MockServer.

### Memory

There is no JVM: no heap to size and no garbage collector to choose. Resident memory grows with what the server
holds: the retained log entries above all (about 4.6 KiB each), expectations, bodies and open connections. The number
of retained log entries, `MOCKSERVER_MAX_LOG_ENTRIES`, defaults, as MockServer's does, to a figure derived from the
heap MockServer's image would have in the same container (45% of the container's memory limit, or of the machine's
memory without one), with a ceiling of 250,000. Run the container with an explicit memory limit, and set
`MOCKSERVER_MAX_LOG_ENTRIES` to what that limit allows; the chart's default limit is 512 MiB. The
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page has the measured figures, with their machine
and load, and [Operations](operations.md#memory) the rest.

```sh
docker run -d --rm -p 1080:1080 --memory=512m --env MOCKSERVER_MAX_LOG_ENTRIES=50000 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

> [!WARNING]
> **Differs from MockServer.** `JAVA_TOOL_OPTIONS` and the other JVM options have no JVM to configure here. A container
> started with them prints one warning, `JVM-only settings have no effect in mock-server: [...]`, and runs. The heap
> flags (`-Xmx`, `-XX:MaxRAMPercentage=` and the like) are still read to size the defaults MockServer derives from the
> heap, and `-XX:ActiveProcessorCount=` the ones it derives from the processors; a collector choice is accepted and
> has nothing to choose. See [the divergences](../divergences.md) ("Startup with JVM-only input").

If the server becomes slow or unresponsive under sustained load, see [Troubleshooting](troubleshooting.md) and
[Operations](operations.md#memory).

### Modifying the default command

The image's entry point is the executable with the properties file's location, and its command is empty:

```text
ENTRYPOINT ["/mock-server", "-Dmockserver.propertyFile=/config/mockserver.properties"]
CMD []
```

`SERVER_PORT` is `1080` in the image. Arguments after the image name are the server's command line, as with
MockServer's image:

```sh
docker run --rm --name mockserver -p 1080:1090 quay.io/oxidestack/mock-server:9.2.0-rc.1 \
  -logLevel INFO -serverPort 1090 -proxyRemotePort 443 -proxyRemoteHost mock-server.com
```

To override the entry point itself (a Dockerfile `ENTRYPOINT`, a Compose `entrypoint:` list, a Kubernetes `command:`
list), start from the one the image has, which `docker inspect` prints:

```sh
docker inspect --format '{{json .Config.Entrypoint}}' quay.io/oxidestack/mock-server:9.2.0-rc.1
```

Keep `-Dmockserver.propertyFile=/config/mockserver.properties` in it: without it, a `mockserver.properties` mounted
in `/config` is no longer read. Passing arguments as the command, as above, needs no override at all.

### Adding plugins

Every image loads callback plugins from `/libs` and `/extensions` (`MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions`),
so you can add your own without building a new image. Mount the folder read-only:

```sh
docker run -v "$(pwd)/plugins:/extensions:ro" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

When nothing is mounted there, the image starts as it always does. Each plugin is reported on the console when it is
loaded, and one that fails to load is reported and skipped ([Operations](operations.md#callback-plugins)).

> [!WARNING]
> **Not in this server.** MockServer loads Java extension classes from jars in `/extensions`, named by
> `MOCKSERVER_EXTENSIONS`. This server loads no Java classes: a jar there is named on the console and ignored, and a
> named extension class refuses start-up as MockServer refuses one that is not on its class path. The static image
> loads WASM plugins (`.wasm`), not native ones. See [the divergences](../divergences.md) ("Where extension classes
> come from") and the [callback plugins](../callback-plugins.md).

### Detailed configuration

The image reads `/config/mockserver.properties` when it exists. Mount that file, and the files it names (expectation
initialisers, your own TLS CA, certificate or private key), into `/config`. For example, to use the files in the
current directory:

```sh
docker run -v "$(pwd):/config" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1 -serverPort 1080
```

[Configuration](configuration.md) lists every property. The server runs as the user `65532:65532`, not as root, so
the mounted files must be readable by that user:

```sh
chmod o+r "$(pwd)/mockserver.properties"
```

### Extending the class path

MockServer's image adds every jar in `/libs` to its class path, for class callbacks and expectation initializer
classes. Here `/libs` holds callback plugins, as `/extensions` does: a class callback names a callback a plugin
provides ([callback plugins](../callback-plugins.md)).

```sh
docker run -v "$(pwd)/plugins:/libs:ro" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1 -serverPort 1080
```

> [!WARNING]
> **Differs from MockServer.** Jars in `/libs` are not loaded: there is no class path. Callback classes come from the
> callback plugins, and resources a property names (an OpenAPI spec, a file body) from the file system or the roots of
> `MOCK_SERVER_CLASS_PATH`. See [the divergences](../divergences.md) ("Where callback classes come from", "Where
> class-path resources come from").

### Health checks

The image has a `HEALTHCHECK` that asks the server itself whether it serves requests. There is no shell and no
`curl` in it, so the check is the executable's own `healthcheck` subcommand:

```text
HEALTHCHECK --interval=5s --timeout=3s CMD ["/mock-server", "healthcheck"]
```

It sends `PUT /mockserver/status` over plain HTTP to `localhost`, on the first port of `MOCKSERVER_SERVER_PORT`, else
of `SERVER_PORT`, else `1080`, and reports healthy when the answer is 200. If you set the port another way
(`-serverPort` on the command line, `mockserver.serverPort` in a properties file), set `SERVER_PORT` to the same value
too, so the check asks the right port. Docker reports the container healthy once the server is ready for requests.

> [!WARNING]
> **Differs from MockServer.** MockServer's image runs `/mockserver-healthcheck` every 10 s, with a 5 s timeout and a
> 120 s start period. This image runs `/mock-server healthcheck` every 5 s with a 3 s timeout, and has no start period:
> it starts in milliseconds. See [the divergences](../divergences.md) ("The image's `HEALTHCHECK`").

#### With Docker Compose

The health check works with Compose's `depends_on` conditions:

```yaml
services:
  mockserver:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - "1080:1080"

  app:
    image: my-app:latest
    depends_on:
      mockserver:
        condition: service_healthy
```

To override or turn off the built-in check, use the service's `healthcheck` key.

#### Kubernetes liveness and readiness probes

In Kubernetes, use `httpGet` probes, with the liveness path turned on:

```yaml
containers:
  - name: mockserver
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - containerPort: 1080
    env:
      - name: MOCKSERVER_LIVENESS_HTTP_GET_PATH
        value: "/liveness/probe"
    livenessProbe:
      httpGet:
        path: /liveness/probe
        port: 1080
      initialDelaySeconds: 10
      periodSeconds: 5
    readinessProbe:
      httpGet:
        path: /mockserver/ready
        port: 1080
      initialDelaySeconds: 5
      periodSeconds: 5
```

`MOCKSERVER_LIVENESS_HTTP_GET_PATH` must be set, as above, for the liveness probe to work: the path is empty (off) by
default, and without it `/liveness/probe` answers 404. The readiness probe's `/mockserver/ready` is built in and needs
no setting: it answers 503 until the expectation initialisers and OpenAPI seeding are done, then 200, so no traffic
reaches the pod before its seeded mocks exist. The [chart](kubernetes.md) sets both probes.

#### Amazon ECS

An ECS task uses the image's `HEALTHCHECK` by itself. To configure one explicitly, call the executable, since there is
no shell for a `CMD-SHELL` command:

```json
{
  "containerDefinitions": [{
    "name": "mockserver",
    "image": "quay.io/oxidestack/mock-server:9.2.0-rc.1",
    "healthCheck": {
      "command": ["CMD", "/mock-server", "healthcheck"],
      "interval": 10,
      "timeout": 5,
      "retries": 3,
      "startPeriod": 120
    }
  }]
}
```

The liveness path and the other properties are in [Configuration](configuration.md).

## Docker Compose

The server runs under [Docker Compose](https://docs.docker.com/compose/) as a service:

```yaml
services:
  mockserver:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_LOG_LEVEL: INFO
```

MockServer's repository has ready-to-run recipes, one directory each (mock from an OpenAPI spec, a record and replay
proxy, a contract-validating proxy, a chaos proxy), in
[`examples/docker-compose`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose);
they name MockServer's image, and run this one with `image:` changed to it.

The image has an entry point, so the command line is the service's `command`:

```yaml
services:
  mockServer:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    command: -logLevel DEBUG -serverPort 1090 -proxyRemotePort 80 -proxyRemoteHost www.mock-server.com
    ports:
      - 1080:1090
```

or the environment:

```yaml
services:
  mockServer:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - 1080:1090
    environment:
      MOCKSERVER_SERVER_PORT: 1090
      MOCKSERVER_MAX_EXPECTATIONS: 100
      MOCKSERVER_MAX_HEADER_SIZE: 8192
      MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE: 1048576
```

or a mounted properties file or expectation initialiser:

```yaml
services:
  mockServer:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - 1080:1080
    environment:
      MOCKSERVER_PROPERTY_FILE: /config/mockserver.properties
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/initializerJson.json
    volumes:
      - type: bind
        source: .
        target: /config
```

To seed the server from an OpenAPI specification, mount it and set `MOCKSERVER_INITIALIZATION_OPENAPI_PATH`:

```yaml
services:
  mockServer:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - 1080:1080
    environment:
      MOCKSERVER_INITIALIZATION_OPENAPI_PATH: /config/petstore.yaml
    volumes:
      - type: bind
        source: .
        target: /config
```

Any `mockserver.*` property is the environment variable `MOCKSERVER_<NAME>` ([Configuration](configuration.md)).

## Kubernetes

The chart, `charts/mock-server`, is published with each release as an OCI chart of the same version, signed as the
image is, and mirrored to `oci://ghcr.io/oxidestack/charts/mock-server`:

```sh
helm install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1 \
  --namespace mock-server --create-namespace
```

Its values are named as in MockServer's chart, and MockServer's own chart runs this image too.
[Helm and Kubernetes](kubernetes.md) has the rest: verifying the chart, its configuration, persistence, TLS,
clustering, and reaching the server.

## Download the binary

Every release attaches the `mock-server` executable to its
[GitHub release](https://github.com/oxidestack/mock-server/releases): the image's own binary for Linux, static (musl)
with no runtime dependency, and the same build for macOS, the dashboard embedded in each. It runs without Docker: in
CI, on a developer's machine, on a VM.

| Target | Platform |
|---|---|
| `linux-amd64` | Linux, x86-64 |
| `linux-arm64` | Linux, ARM64 |
| `macos-arm64` | macOS 11 or later, Apple silicon |
| `macos-x86_64` | macOS 11 or later, Intel |

Each archive, `mock-server-<version>-<target>.tar.gz`, holds the executable with its `LICENSE`, `NOTICE` and
`DASHBOARD-THIRD-PARTY-NOTICES.txt`. Beside it are its SHA-256 sum (`.sha256`), its signature (`.sigstore.json`) and
its SBOMs (`.spdx.json`, `.cdx.json`, named after the archive without `.tar.gz`). Download the archive, its sum and
its signature:

```sh nocheck
VERSION=9.2.0 TARGET=linux-amd64   # or linux-arm64, macos-arm64, macos-x86_64
BASE=https://github.com/oxidestack/mock-server/releases/download/v$VERSION
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sha256"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sigstore.json"
```

Check the sum, then the signature, as for the image ([Verifying an image](#verifying-an-image)): keyless, made by the
release workflow at the version's tag. `gh attestation verify` checks the build provenance GitHub keeps for it.

```sh nocheck
sha256sum -c "mock-server-$VERSION-$TARGET.tar.gz.sha256"   # macOS: shasum -a 256 -c
cosign verify-blob "mock-server-$VERSION-$TARGET.tar.gz" \
  --bundle "mock-server-$VERSION-$TARGET.tar.gz.sigstore.json" \
  --certificate-identity "https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v$VERSION" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify "mock-server-$VERSION-$TARGET.tar.gz" --repo oxidestack/mock-server
```

Unpack and start it:

```sh nocheck
tar -xzf "mock-server-$VERSION-$TARGET.tar.gz"
"./mock-server-$VERSION-$TARGET/mock-server" -serverPort 1080
```

The command line is MockServer's ([Running the server](running.md#running-from-the-command-line)). The macOS binary
is not notarized by Apple: downloaded with `curl` it runs as is, while a browser's download is quarantined until
`xattr -d com.apple.quarantine` is run on the executable.

## Build the binary

The source is in git, at [oxidestack/mock-server](https://github.com/oxidestack/mock-server) on GitHub, which also
holds its [issues](https://github.com/oxidestack/mock-server/issues), feature requests, pull requests and
[releases](https://github.com/oxidestack/mock-server/releases).

You need a Rust toolchain (the dependency versions are locked in `Cargo.lock`) and the git submodules:

```sh
git clone --recursive https://github.com/oxidestack/mock-server.git
cd mock-server
cargo build --release
```

In a clone made without `--recursive`, run `git submodule update --init` once. The executable is
`target/release/mock-server`. The MockServer dashboard (`/mockserver/dashboard`) is embedded into the binary by
`build.rs`; without the UI bundle the binary answers that path with 404. `make dashboard` builds the bundle (node 22
and the `upstream/mockserver` submodule). When the submodule and node 22 are there, `build.rs` builds it by itself;
otherwise it warns and embeds none (`Makefile`, target `dashboard`).

Start it:

```sh
target/release/mock-server -serverPort 1080
```

The command line is MockServer's (`mock-server run -p 1080` and the legacy `-serverPort 1080` are the same). See
[Running the server](running.md#running-from-the-command-line) and [Configuration](configuration.md).

### Copy the binary out of the image

The image's executable is static (musl, Linux), so it runs on any Linux host of its architecture without the image:

```sh
docker create --name mock-server-copy quay.io/oxidestack/mock-server:9.2.0-rc.1
docker cp mock-server-copy:/mock-server ./mock-server
docker rm mock-server-copy
./mock-server -serverPort 1080
```

## Build the container image

`make image` builds the `Dockerfile` for your machine's architecture. The image is `FROM scratch`, holds the one
binary, runs as user 65532, and builds the dashboard in its own stage:

```sh
make image                 # tags mock-server:latest, :<MockServer version>, :mockserver-<MockServer version>
make image IMAGE=mine/mock-server
docker run --rm -p 1080:1080 mock-server:latest
```

`make image` also builds the `clustered` target as `clustered-latest` and `clustered-<version>`: the same image whose
only difference is the value of `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION` (`Dockerfile`; clustering itself is in
every image). The release publishes the plain image only.

What the image sets (`Dockerfile`):

| | |
|---|---|
| Port | `SERVER_PORT=1080`, `EXPOSE 1080` |
| Entry point | `/mock-server -Dmockserver.propertyFile=/config/mockserver.properties` |
| User | `65532:65532`, which owns `/config` |
| Callback plugins | `MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions` (see [Operations](operations.md)) |
| Health check | `/mock-server healthcheck` every 5 s, 3 s timeout |
| Licences | `/licenses/` (`LICENSE`, `NOTICE`, `DASHBOARD-THIRD-PARTY-NOTICES.txt`) |

## From Java tests

Two routes, both without changing test code (`docs/java-launcher.md`):

- **Testcontainers.** Use `MockServerContainer` with the image, declared as a substitute for MockServer's:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1").asCompatibleSubstituteFor("mockserver/mockserver")`.
  `make conformance` runs MockServer's Java client suite this way; [Testcontainers](testcontainers.md) covers every
  language's module.
- **In the JVM.** `java-launcher/` is a drop-in for `org.mock-server:mockserver-netty`: `ClientAndServer`, the JUnit 4
  rule, the JUnit 5 extension and the Spring listener start the binary as a process behind the same API. Exclude
  `mockserver-netty` and add the launcher; the lookup of the binary is the `mockServer.binary` system property, the
  `MOCK_SERVER_BINARY` environment variable, then `mock-server` on `PATH`. `make java-launcher` runs its tests and
  installs it into the local Maven repository; the artifact is not published yet. The limits are listed in
  `docs/java-launcher.md`, and [Running the server](running.md#client-api-starting-and-stopping) shows each entry
  point.

## Verify

```sh
curl -s -X PUT localhost:1080/mockserver/status
```

answers a JSON body naming the listening ports. In a container, `docker exec <name> /mock-server healthcheck` exits 0
when that request answers 200 (`src/main.rs`, `healthcheck`).

Next: [Configuration](configuration.md), [API](api.md), [Operations](operations.md), [Troubleshooting](troubleshooting.md).

---

*Derived from MockServer's documentation, [Downloads](https://www.mock-server.com/where/downloads.html),
[Docker](https://www.mock-server.com/where/docker.html) and
[Source Control](https://www.mock-server.com/where/github.html), © the MockServer authors, licensed under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and changed for mock-server; the changes are
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
