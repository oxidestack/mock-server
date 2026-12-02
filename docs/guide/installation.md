# Installation

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/installation.md) · [中文](../i18n/zh/guide/installation.md) · [Español](../i18n/es/guide/installation.md)
<!-- languages:end -->

mock-server is one static executable, `mock-server`. You can run it as a container image, install it in Kubernetes
with its Helm chart, download it from a release, or build it from this repository. This page does each, says how to
configure the image and check its health, and how a Java test suite reaches the server.

Each release publishes:

| What | Where | Signed |
| --- | --- | --- |
| the container image, for `linux/amd64` and `linux/arm64` | `quay.io/oxidestack/mock-server`, mirrored to `ghcr.io/oxidestack/mock-server` | yes, with SBOMs and build provenance |
| the Helm chart | `oci://quay.io/oxidestack/charts/mock-server`, mirrored to ghcr.io | yes |
| the executable for Linux and macOS | the [GitHub release](https://github.com/oxidestack/mock-server/releases) | yes, with SBOMs |

There is no Homebrew formula, npm package or Java archive of this server: `brew install mockserver`,
`npx mockserver-node` and the `mockserver-netty` jar start a different, Java server. The client libraries are used as
they are ([Clients](clients.md)), and a Java test suite starts this server as [From Java tests](#from-java-tests)
shows.

## Run the image

With [Docker](https://docs.docker.com/get-docker/) installed, one command starts the server:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The image holds the executable and nothing else. It listens on one port, `1080`, for mocks, the proxy and the control
plane, over HTTP, HTTPS and SOCKS alike; `-p` maps it to a port of your machine. To let Docker pick a free one, use `-P`
and read the port from `docker ps`:

```sh
docker run -d --rm -P quay.io/oxidestack/mock-server:9.2.0-rc.1
docker ps
```

### Pull the image

`docker run` pulls an image it does not have; pull to be sure you have the tag's current image:

```sh
docker pull quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The same image, with the same digest, signature and attestations, is mirrored to the GitHub Container Registry:

```sh
docker pull ghcr.io/oxidestack/mock-server:9.2.0-rc.1
```

| Tag | Points at |
| --- | --- |
| `9.2.0` | the release; its number is the version of the API the server implements, the one the 9.2.0 clients speak |
| `mockserver-9.2.0` | the same release, under the tag other images of this API carry |
| `latest` | the newest release |
| `9.2.0-rc.1` | a release candidate, tagged with its version only |

There is one image: HTTP/3 and clustering are in it, and there is no variant to choose. It has no JavaScript engine,
so a JavaScript response template fails ([Response templates](response-templates.md)).

### Verifying an image

Every released image is signed with [cosign](https://docs.sigstore.dev/cosign/overview/), keyless, by the release
workflow of `oxidestack/mock-server`, and carries its SLSA build provenance and an SPDX SBOM per architecture as
attestations. There is no key to download: the signature names the workflow that made it. With cosign and the
[GitHub CLI](https://cli.github.com/):

```sh
cosign verify quay.io/oxidestack/mock-server:9.2.0-rc.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.0-rc.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://quay.io/oxidestack/mock-server:9.2.0-rc.1 --repo oxidestack/mock-server
```

A good signature is printed, and `cosign` exits with `0`. The same commands check the ghcr.io copy. Each release's
GitHub page has the commands for its version, and its SBOMs as files.

### Configure the server

Every [configuration property](configuration.md) `mockserver.<name>` is also the environment variable
`MOCKSERVER_<NAME>`:

```sh
docker run -d --rm -p 1090:1090 -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_SERVER_PORT=1090 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

For more than a few, write a properties file. The image reads `/config/mockserver.properties` when it exists; mount
it, and the files it names (expectation initialisers, your own CA, certificate and key), into `/config`:

```sh
docker run -v "$(pwd):/config" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The server runs as user `65532:65532`, not as root, so the mounted files must be readable by it
(`chmod o+r mockserver.properties`).

### HTTP/3

HTTP/3 runs over UDP, on a port of its own. Set `MOCKSERVER_HTTP3_PORT` and publish that port as UDP:

```sh
docker run -d --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

A server that cannot open its HTTP/3 port does not start: it exits with the reason ([HTTP/3](http3.md)).

### Memory

There is no JVM: no heap to size and no garbage collector to choose. The server's memory grows with what it holds,
above all the retained log entries (about 4.6 KiB each), then expectations, bodies and open connections. The number of
log entries kept, `MOCKSERVER_MAX_LOG_ENTRIES`, defaults to a figure derived from the container's memory limit (or the
machine's memory without one), at most 250,000. Give the container a memory limit and set the entries to what it
allows; the chart's default limit is 512 MiB:

```sh
docker run -d --rm -p 1080:1080 --memory=512m -e MOCKSERVER_MAX_LOG_ENTRIES=50000 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

`JAVA_TOOL_OPTIONS` and the other JVM options have nothing to configure. A container started with them prints one
warning, `JVM-only settings have no effect in mock-server: [...]`, and runs; heap flags (`-Xmx`,
`-XX:MaxRAMPercentage=`) and `-XX:ActiveProcessorCount=` are still read, to size the defaults that depend on memory and
processors ([divergences](../divergences.md), "Startup with JVM-only input"). The
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page has measured figures, and
[Operations](operations.md#memory) the rest.

### Modifying the default command

The image's entry point is the executable with the properties file's location; its command is empty:

```text
ENTRYPOINT ["/mock-server", "-Dmockserver.propertyFile=/config/mockserver.properties"]
CMD []
```

Arguments after the image name are the server's command line:

```sh
docker run --rm -p 1080:1090 quay.io/oxidestack/mock-server:9.2.0-rc.1 \
  -logLevel INFO -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
```

If you replace the entry point itself (a Dockerfile `ENTRYPOINT`, a Compose `entrypoint:`, a Kubernetes `command:`),
start from the image's, which `docker inspect --format '{{json .Config.Entrypoint}}'` prints, and keep
`-Dmockserver.propertyFile=/config/mockserver.properties` in it, or a mounted properties file is no longer read.

### Add plugins

The image loads [callback plugins](../callback-plugins.md), WASM modules (`.wasm`), from `/libs` and `/extensions`
(`MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions`). Mount a folder of them read-only:

```sh
docker run -v "$(pwd)/plugins:/extensions:ro" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

Each plugin is named on the console as it loads; one that fails is reported and skipped
([Operations](operations.md#callback-plugins)). The server loads no Java classes: a jar in either folder is named on
the console and ignored, a class callback names a callback a plugin provides, and an extension class named by
`MOCKSERVER_EXTENSIONS` stops start-up. Files a property names, such as an OpenAPI document or a file body, come from
the file system or the folders of `MOCK_SERVER_CLASS_PATH` ([divergences](../divergences.md), "Where callback classes
come from").

### No interactive shell

The image is `FROM scratch`: the executable, the licences and an empty `/config`. There is no shell and no package
manager, so `docker exec <name> sh` fails, and `docker exec <name> /mock-server healthcheck` works. Nothing else in the
image can be attacked or needs patching.

### Health checks

The image's `HEALTHCHECK` asks the server whether it serves requests, with the executable's own subcommand:

```text
HEALTHCHECK --interval=5s --timeout=3s CMD ["/mock-server", "healthcheck"]
```

It sends `PUT /mockserver/status` over plain HTTP to `localhost`, on the first port of `MOCKSERVER_SERVER_PORT`, else of
`SERVER_PORT`, else `1080`, and is healthy on `200`. If you set the port another way (`-serverPort`, a properties
file), set `SERVER_PORT` to it too. The server starts in milliseconds, so there is no start period.

With Docker Compose, wait for it with `depends_on`:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - "1080:1080"
  app:
    image: my-app:latest
    depends_on:
      mock-server:
        condition: service_healthy
```

In Kubernetes, use HTTP probes. The readiness path, `/mockserver/ready`, answers `503` until the expectation
initialisers and OpenAPI seeding are done, then `200`. The liveness path is off until `MOCKSERVER_LIVENESS_HTTP_GET_PATH`
names one; without it, the probe's path answers `404`:

```yaml
containers:
  - name: mock-server
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - containerPort: 1080
    env:
      - name: MOCKSERVER_LIVENESS_HTTP_GET_PATH
        value: /liveness/probe
    livenessProbe:
      httpGet: { path: /liveness/probe, port: 1080 }
      periodSeconds: 5
    readinessProbe:
      httpGet: { path: /mockserver/ready, port: 1080 }
      periodSeconds: 5
```

The [chart](kubernetes.md) sets both. Amazon ECS uses the image's `HEALTHCHECK` by itself; to set one, call the
executable, since there is no shell for `CMD-SHELL`:

```json
{
  "containerDefinitions": [{
    "name": "mock-server",
    "image": "quay.io/oxidestack/mock-server:9.2.0-rc.1",
    "healthCheck": {
      "command": ["CMD", "/mock-server", "healthcheck"],
      "interval": 10,
      "timeout": 5,
      "retries": 3
    }
  }]
}
```

## Docker Compose

The server is a service like any other. Configure it through the environment, the command line or a mounted folder:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_LOG_LEVEL: INFO
      MOCKSERVER_MAX_EXPECTATIONS: 1000
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/expectations.json
    volumes:
      - ./mock-server:/config:ro
```

To seed it from an OpenAPI document in the same folder, set `MOCKSERVER_INITIALIZATION_OPENAPI_PATH:
/config/inventory.yaml` instead ([OpenAPI and WSDL](openapi.md)). As a command, the arguments follow the entry point:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    command: -logLevel DEBUG -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
    ports:
      - "1080:1090"
```

[Running the server](running.md) has more set-ups, such as a recording proxy and a seeded mock.

## Kubernetes

The chart installs the server in any cluster:

```sh
helm install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1 \
  --namespace mock-server --create-namespace
```

[Helm and Kubernetes](kubernetes.md) covers its configuration, persistence, TLS, clustering and how to reach the server.

## Download the binary

Every release attaches the executable to its [GitHub release](https://github.com/oxidestack/mock-server/releases): for
Linux the image's own static (musl) build, which needs nothing else installed, and the same build for macOS, each with
the dashboard embedded. It runs without Docker: in CI, on a laptop, on a VM.

| Target | Platform |
|---|---|
| `linux-amd64` | Linux, x86-64 |
| `linux-arm64` | Linux, ARM64 |
| `macos-arm64` | macOS 11 or later, Apple silicon |
| `macos-x86_64` | macOS 11 or later, Intel |

Each archive, `mock-server-<version>-<target>.tar.gz`, holds the executable with its `LICENSE`, `NOTICE` and
`DASHBOARD-THIRD-PARTY-NOTICES.txt`. Beside it are its SHA-256 sum (`.sha256`), its signature (`.sigstore.json`) and
its SBOMs (`.spdx.json`, `.cdx.json`, named after the archive without `.tar.gz`). Download the archive, its sum and its
signature:

```sh nocheck
VERSION=9.2.0 TARGET=linux-amd64   # or linux-arm64, macos-arm64, macos-x86_64
BASE=https://github.com/oxidestack/mock-server/releases/download/v$VERSION
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sha256"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sigstore.json"
```

Check the sum, then the signature, which, as for the image, is keyless and made by the release workflow at the
version's tag; `gh attestation verify` checks the build provenance GitHub keeps for it:

```sh nocheck
sha256sum -c "mock-server-$VERSION-$TARGET.tar.gz.sha256"   # macOS: shasum -a 256 -c
cosign verify-blob "mock-server-$VERSION-$TARGET.tar.gz" \
  --bundle "mock-server-$VERSION-$TARGET.tar.gz.sigstore.json" \
  --certificate-identity "https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v$VERSION" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify "mock-server-$VERSION-$TARGET.tar.gz" --repo oxidestack/mock-server
```

Unpack it and start it:

```sh nocheck
tar -xzf "mock-server-$VERSION-$TARGET.tar.gz"
"./mock-server-$VERSION-$TARGET/mock-server" run -p 1080
```

The macOS build is not notarised by Apple. Downloaded with `curl`, it runs as it is; a browser's download is
quarantined until you run `xattr -d com.apple.quarantine` on the executable. [Running the
server](running.md#running-from-the-command-line) covers the command line.

## Build the binary

The source is at [oxidestack/mock-server](https://github.com/oxidestack/mock-server) on GitHub, with its
[issues](https://github.com/oxidestack/mock-server/issues), pull requests and
[releases](https://github.com/oxidestack/mock-server/releases). You need a Rust toolchain and the git submodules:

```sh
git clone --recursive https://github.com/oxidestack/mock-server.git
cd mock-server
cargo build --release
```

In a clone made without `--recursive`, run `git submodule update --init` once. The executable is
`target/release/mock-server`; start it with `target/release/mock-server run -p 1080` (the older form,
`-serverPort 1080`, works too). `build.rs` embeds the dashboard (`/mockserver/dashboard`) when node 22 and the
`upstream/mockserver` submodule are there, and otherwise warns and embeds none, so the path answers `404`;
`make dashboard` builds it on its own.

### Copy the binary out of the image

The image's executable is static, so it runs on any Linux host of its architecture without Docker:

```sh
docker create --name mock-server-copy quay.io/oxidestack/mock-server:9.2.0-rc.1
docker cp mock-server-copy:/mock-server ./mock-server
docker rm mock-server-copy
./mock-server run -p 1080
```

## Build the container image

`make image` builds the `Dockerfile` for your machine's architecture, with the dashboard built in a stage of its own:

```sh
make image                    # tags mock-server:latest, :<version> and :mockserver-<version>
make image IMAGE=mine/mock-server
docker run --rm -p 1080:1080 mock-server:latest
```

It also builds the `clustered` target, as `clustered-latest` and `clustered-<version>`: the same image with another
value of `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION`. Releases publish the plain image only.

| What the image sets | |
|---|---|
| Port | `SERVER_PORT=1080`, `EXPOSE 1080` |
| Entry point | `/mock-server -Dmockserver.propertyFile=/config/mockserver.properties` |
| User | `65532:65532`, which owns `/config` |
| Callback plugins | `MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions` |
| Health check | `/mock-server healthcheck` every 5 s, 3 s timeout |
| Licences | `/licenses/` (`LICENSE`, `NOTICE`, `DASHBOARD-THIRD-PARTY-NOTICES.txt`) |

## From Java tests

Two ways, neither changing test code:

- **Testcontainers.** Use `MockServerContainer` with this image, declared a substitute for the one it expects:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1").asCompatibleSubstituteFor("mockserver/mockserver")`.
  [Testcontainers](testcontainers.md) covers every language.
- **Inside the JVM.** The `java-launcher/` module stands in for `org.mock-server:mockserver-netty`: `ClientAndServer`,
  the JUnit 4 rule, the JUnit 5 extension and the Spring listener start the binary as a process behind the same API.
  Exclude `mockserver-netty` and add the launcher; it finds the binary through the `mockServer.binary` system
  property, then the `MOCK_SERVER_BINARY` environment variable, then `mock-server` on the `PATH`. It is not published
  yet: `make java-launcher` tests it and installs it into your local Maven repository. [Running the
  server](running.md#client-api-starting-and-stopping) shows each entry point, and `docs/java-launcher.md` its limits.

## Check that it runs

```sh
curl -s -X PUT http://localhost:1080/mockserver/status
```

answers with the version and the ports the server listens on. In a container, `docker exec <name> /mock-server
healthcheck` exits `0` when that request answers `200`.

Next: [Getting started](getting-started.md), [Configuration](configuration.md), [Operations](operations.md),
[Troubleshooting](troubleshooting.md).
