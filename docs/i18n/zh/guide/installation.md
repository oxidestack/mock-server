# 安装

<!-- languages:begin -->
[English](../../../guide/installation.md) · [Русский](../../ru/guide/installation.md) · **中文** · [Español](../../es/guide/installation.md)
<!-- languages:end -->
<!-- translation of docs/guide/installation.md: 0053c6d7973c -->

mock-server 是一个静态可执行文件，名为 `mock-server`。你可以把它作为容器镜像运行，用 Helm chart 安装到 Kubernetes，
从发布版本下载，或者从本仓库构建。本页逐一介绍这些方式，说明如何配置镜像并检查其健康状况，以及 Java 测试套件如何连到服务器。

每个版本发布：

| 内容 | 位置 | 是否签名 |
| --- | --- | --- |
| 面向 `linux/amd64` 和 `linux/arm64` 的容器镜像 | `quay.io/oxidestack/mock-server`，镜像同步到 `ghcr.io/oxidestack/mock-server` | 是，附带 SBOM 和构建来源证明 |
| Helm chart | `oci://quay.io/oxidestack/charts/mock-server`，同步到 ghcr.io | 是 |
| 适用于 Linux 和 macOS 的可执行文件 | [GitHub 发布页](https://github.com/oxidestack/mock-server/releases) | 是，附带 SBOM |

本服务器没有 Homebrew formula、npm 包或 Java 归档：`brew install mockserver`、`npx mockserver-node` 和 `mockserver-netty`
jar 启动的是另一个 Java 服务器。客户端库照常使用（[客户端](clients.md)），Java 测试套件按[从 Java 测试使用](#从-java-测试使用)所示启动本服务器。

## 运行镜像

安装了 [Docker](https://docs.docker.com/get-docker/) 后，一条命令即可启动服务器：

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

镜像中只有可执行文件，别无其他。它在一个端口 `1080` 上监听，同时提供模拟、代理和控制面，HTTP、HTTPS 和 SOCKS 一视同仁；
`-p` 把它映射到你机器的端口。要让 Docker 选一个空闲端口，使用 `-P`，并从 `docker ps` 读取端口：

```sh
docker run -d --rm -P quay.io/oxidestack/mock-server:9.2.1
docker ps
```

### 拉取镜像

`docker run` 会拉取本地没有的镜像；要确保拥有该标签的最新镜像，请显式拉取：

```sh
docker pull quay.io/oxidestack/mock-server:9.2.1
```

同一个镜像，连同相同的摘要、签名和证明，也同步到了 GitHub Container Registry：

```sh
docker pull ghcr.io/oxidestack/mock-server:9.2.1
```

| 标签 | 指向 |
| --- | --- |
| `9.2.0` | 该发布版本；它的编号就是服务器所实现的 API 版本，即 9.2.0 客户端所使用的版本 |
| `mockserver-9.2.0` | 同一发布版本，使用该 API 的其他镜像所用的标签 |
| `latest` | 最新的发布版本 |
| `9.2.0-rc.1` | 候选版本，仅以其版本号作标签 |

只有一个镜像：HTTP/3 和集群都包含在内，无需选择变体。它没有 JavaScript 引擎，所以 JavaScript 响应模板会失败（[响应模板](response-templates.md)）。

### 验证镜像

每个发布的镜像都由 `oxidestack/mock-server` 的发布工作流用 [cosign](https://docs.sigstore.dev/cosign/overview/) 进行无密钥签名，
并以证明（attestation）的形式附带每种架构的 SLSA 构建来源证明和 SPDX SBOM。无需下载密钥：签名会指明生成它的工作流。
使用 cosign 和 [GitHub CLI](https://cli.github.com/)：

```sh
cosign verify quay.io/oxidestack/mock-server:9.2.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://quay.io/oxidestack/mock-server:9.2.1 --repo oxidestack/mock-server
```

会打印有效的签名，`cosign` 以 `0` 退出。同样的命令也可检查 ghcr.io 上的副本。每个发布版本的 GitHub 页面都提供对应版本的命令，
以及作为文件提供的 SBOM。

### 配置服务器

每个[配置属性](configuration.md) `mockserver.<name>` 同时也是环境变量 `MOCKSERVER_<NAME>`：

```sh
docker run -d --rm -p 1090:1090 -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_SERVER_PORT=1090 \
  quay.io/oxidestack/mock-server:9.2.1
```

超过几项时，请写一个属性文件。镜像在 `/config/mockserver.properties` 存在时读取它；把它以及它所指向的文件（期望初始化器、你自己的 CA、
证书和密钥）挂载到 `/config`：

```sh
docker run -v "$(pwd):/config" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

服务器以用户 `65532:65532` 运行，而不是 root，所以挂载的文件必须对它可读（`chmod o+r mockserver.properties`）。

### HTTP/3

HTTP/3 运行在 UDP 上，使用单独的端口。设置 `MOCKSERVER_HTTP3_PORT`，并把该端口作为 UDP 发布：

```sh
docker run -d --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 \
  quay.io/oxidestack/mock-server:9.2.1
```

无法打开其 HTTP/3 端口的服务器不会启动：它会连同原因一起退出（[HTTP/3](http3.md)）。

### 内存

没有 JVM：不需要调整堆大小，也不需要选择垃圾回收器。服务器的内存随它所保存的内容增长，首先是保留的日志条目（每条约 4.6 KiB），
其次是期望、请求体和打开的连接。保留的日志条目数 `MOCKSERVER_MAX_LOG_ENTRIES` 默认根据容器的内存限制得出（没有限制时根据机器内存），
最多 250,000。给容器设置内存限制，并按它允许的量设置条目数；chart 的默认限制是 512 MiB：

```sh
docker run -d --rm -p 1080:1080 --memory=512m -e MOCKSERVER_MAX_LOG_ENTRIES=50000 \
  quay.io/oxidestack/mock-server:9.2.1
```

`JAVA_TOOL_OPTIONS` 和其他 JVM 选项没有可配置的对象。带着它们启动的容器会打印一条警告
`JVM-only settings have no effect in mock-server: [...]` 并继续运行；堆标志（`-Xmx`、`-XX:MaxRAMPercentage=`）和
`-XX:ActiveProcessorCount=` 仍会被读取，用来确定取决于内存和处理器的默认值（[差异](../../../divergences.md)，“Startup with JVM-only input”）。
[基准测试](https://oxidestack.github.io/mock-server/benchmarks/)页面有实测数据，其余见[运维](operations.md)。

### 修改默认命令

镜像的入口点是可执行文件加上属性文件的位置；它的命令为空：

```text
ENTRYPOINT ["/mock-server", "-Dmockserver.propertyFile=/config/mockserver.properties"]
CMD []
```

镜像名称之后的参数就是服务器的命令行：

```sh
docker run --rm -p 1080:1090 quay.io/oxidestack/mock-server:9.2.1 \
  -logLevel INFO -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
```

如果你要替换入口点本身（Dockerfile 的 `ENTRYPOINT`、Compose 的 `entrypoint:`、Kubernetes 的 `command:`），请从镜像自带的入口点出发
（`docker inspect --format '{{json .Config.Entrypoint}}'` 会打印它），并保留其中的
`-Dmockserver.propertyFile=/config/mockserver.properties`，否则挂载的属性文件将不再被读取。

### 添加插件

镜像从 `/libs` 和 `/extensions` 加载[回调插件](../../../callback-plugins.md)，即 WASM 模块（`.wasm`）
（`MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions`）。以只读方式挂载一个存放它们的文件夹：

```sh
docker run -v "$(pwd)/plugins:/extensions:ro" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

每个插件在加载时会在控制台中列出名称；加载失败的插件会被报告并跳过（[运维](operations.md)）。服务器不加载 Java 类：任一文件夹中的 jar
会在控制台中列出名称并被忽略，类回调指的是由插件提供的回调，而 `MOCKSERVER_EXTENSIONS` 所指定的扩展类会使启动中止。属性所指的文件，
例如 OpenAPI 文档或文件响应体，来自文件系统或 `MOCK_SERVER_CLASS_PATH` 中的文件夹（[差异](../../../divergences.md)，“Where callback classes come from”）。

### 没有交互式 shell

镜像基于 `FROM scratch`：可执行文件、许可证和一个空的 `/config`。没有 shell，也没有包管理器，所以 `docker exec <name> sh` 会失败，
而 `docker exec <name> /mock-server healthcheck` 可以工作。镜像中没有其他东西可被攻击，也没有需要打补丁的东西。

### 健康检查

镜像的 `HEALTHCHECK` 通过可执行文件自带的子命令询问服务器是否在处理请求：

```text
HEALTHCHECK --interval=5s --timeout=3s CMD ["/mock-server", "healthcheck"]
```

它通过纯 HTTP 向 `localhost` 发送 `PUT /mockserver/status`，端口取 `MOCKSERVER_SERVER_PORT` 的第一个端口，否则取 `SERVER_PORT`，
否则取 `1080`，收到 `200` 即为健康。如果你用其他方式设置端口（`-serverPort`、属性文件），也请把 `SERVER_PORT` 设为同一值。
服务器在几毫秒内启动，所以没有启动宽限期。

在 Docker Compose 中，用 `depends_on` 等待它：

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
  app:
    image: my-app:latest
    depends_on:
      mock-server:
        condition: service_healthy
```

在 Kubernetes 中，使用 HTTP 探针。就绪路径 `/mockserver/ready` 在期望初始化器和 OpenAPI 填充完成之前返回 `503`，之后返回 `200`。
存活路径在 `MOCKSERVER_LIVENESS_HTTP_GET_PATH` 指定一个路径之前处于关闭状态；没有指定时，探针的路径返回 `404`：

```yaml
containers:
  - name: mock-server
    image: quay.io/oxidestack/mock-server:9.2.1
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

[chart](kubernetes.md) 同时设置了这两项。Amazon ECS 会自动使用镜像的 `HEALTHCHECK`；要自行设置，请直接调用可执行文件，
因为没有 shell 可供 `CMD-SHELL` 使用：

```json
{
  "containerDefinitions": [{
    "name": "mock-server",
    "image": "quay.io/oxidestack/mock-server:9.2.1",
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

服务器和其他服务一样是一个 service。通过环境变量、命令行或挂载的文件夹来配置它：

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_LOG_LEVEL: INFO
      MOCKSERVER_MAX_EXPECTATIONS: 1000
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/expectations.json
    volumes:
      - ./mock-server:/config:ro
```

要用同一文件夹中的 OpenAPI 文档来初始化，请改为设置 `MOCKSERVER_INITIALIZATION_OPENAPI_PATH:
/config/inventory.yaml`（[OpenAPI 与 WSDL](openapi.md)）。作为命令使用时，参数跟在入口点之后：

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    command: -logLevel DEBUG -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
    ports:
      - "1080:1090"
```

[运行服务器](running.md)有更多部署方式，例如录制代理和预置了期望的模拟。

## Kubernetes

chart 可把服务器安装到任何集群：

```sh
helm install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --namespace mock-server --create-namespace
```

[Helm 与 Kubernetes](kubernetes.md) 介绍它的配置、持久化、TLS、集群，以及如何访问服务器。

## 下载二进制文件

每个发布版本都会把可执行文件附加到其 [GitHub 发布页](https://github.com/oxidestack/mock-server/releases)：Linux 上是镜像自带的静态（musl）构建，
无需安装其他任何东西；macOS 上是同一构建，均内嵌了仪表盘。它无需 Docker 即可运行：在 CI 中、笔记本上、虚拟机上都可以。

| 目标 | 平台 |
|---|---|
| `linux-amd64` | Linux，x86-64 |
| `linux-arm64` | Linux，ARM64 |
| `macos-arm64` | macOS 11 或更高版本，Apple 芯片 |
| `macos-x86_64` | macOS 11 或更高版本，Intel |

每个压缩包 `mock-server-<version>-<target>.tar.gz` 包含可执行文件以及 `LICENSE`、`NOTICE` 和 `DASHBOARD-THIRD-PARTY-NOTICES.txt`。
旁边还有它的 SHA-256 校验和（`.sha256`）、签名（`.sigstore.json`）和 SBOM（`.spdx.json`、`.cdx.json`，以去掉 `.tar.gz` 的压缩包名命名）。
下载压缩包、它的校验和和签名：

```sh nocheck
VERSION=9.2.0 TARGET=linux-amd64   # or linux-arm64, macos-arm64, macos-x86_64
BASE=https://github.com/oxidestack/mock-server/releases/download/v$VERSION
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sha256"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sigstore.json"
```

先检查校验和，再检查签名；与镜像一样，签名是无密钥的，由发布工作流在该版本的标签上生成；`gh attestation verify` 检查 GitHub 为其保存的构建来源证明：

```sh nocheck
sha256sum -c "mock-server-$VERSION-$TARGET.tar.gz.sha256"   # macOS: shasum -a 256 -c
cosign verify-blob "mock-server-$VERSION-$TARGET.tar.gz" \
  --bundle "mock-server-$VERSION-$TARGET.tar.gz.sigstore.json" \
  --certificate-identity "https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v$VERSION" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify "mock-server-$VERSION-$TARGET.tar.gz" --repo oxidestack/mock-server
```

解压并启动：

```sh nocheck
tar -xzf "mock-server-$VERSION-$TARGET.tar.gz"
"./mock-server-$VERSION-$TARGET/mock-server" run -p 1080
```

macOS 构建没有经过 Apple 公证。用 `curl` 下载的文件可以直接运行；通过浏览器下载的文件会被隔离，直到你对可执行文件运行
`xattr -d com.apple.quarantine`。命令行见[运行服务器](running.md)。

## 构建二进制文件

源代码在 GitHub 上的 [oxidestack/mock-server](https://github.com/oxidestack/mock-server)，那里还有它的
[issues](https://github.com/oxidestack/mock-server/issues)、拉取请求和[发布版本](https://github.com/oxidestack/mock-server/releases)。
你需要 Rust 工具链和 git 子模块：

```sh
git clone --recursive https://github.com/oxidestack/mock-server.git
cd mock-server
cargo build --release
```

如果克隆时没有使用 `--recursive`，请运行一次 `git submodule update --init`。可执行文件是 `target/release/mock-server`；用
`target/release/mock-server run -p 1080` 启动（旧的写法 `-serverPort 1080` 也可以）。当 node 22 和 `upstream/mockserver` 子模块都存在时，
`build.rs` 会内嵌仪表盘（`/mockserver/dashboard`），否则会发出警告且不内嵌，此时该路径返回 `404`；`make dashboard` 可单独构建它。

### 从镜像中复制二进制文件

镜像中的可执行文件是静态的，所以它可以在同一架构的任何 Linux 主机上不借助 Docker 运行：

```sh
docker create --name mock-server-copy quay.io/oxidestack/mock-server:9.2.1
docker cp mock-server-copy:/mock-server ./mock-server
docker rm mock-server-copy
./mock-server run -p 1080
```

## 构建容器镜像

`make image` 针对你机器的架构构建 `Dockerfile`，仪表盘在单独的阶段中构建：

```sh
make image                    # tags mock-server:latest, :<version> and :mockserver-<version>
make image IMAGE=mine/mock-server
docker run --rm -p 1080:1080 mock-server:latest
```

它还会构建 `clustered` 目标，标签为 `clustered-latest` 和 `clustered-<version>`：同一个镜像，只是
`MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION` 的取值不同。发布版本只发布普通镜像。

| 镜像设置的内容 | |
|---|---|
| 端口 | `SERVER_PORT=1080`，`EXPOSE 1080` |
| 入口点 | `/mock-server -Dmockserver.propertyFile=/config/mockserver.properties` |
| 用户 | `65532:65532`，拥有 `/config` |
| 回调插件 | `MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions` |
| 健康检查 | `/mock-server healthcheck`，每 5 秒一次，超时 3 秒 |
| 许可证 | `/licenses/`（`LICENSE`、`NOTICE`、`DASHBOARD-THIRD-PARTY-NOTICES.txt`） |

## 从 Java 测试使用

有两种方式，都不需要修改测试代码：

- **Testcontainers。** 对本镜像使用 `MockServerContainer`，并声明它是其所期望镜像的替代品：
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1").asCompatibleSubstituteFor("mockserver/mockserver")`。
  各语言的用法见 [Testcontainers](testcontainers.md)。
- **在 JVM 内。** `java-launcher/` 模块替代 `org.mock-server:mockserver-netty`：`ClientAndServer`、JUnit 4 规则、JUnit 5 扩展和
  Spring 监听器通过同一 API 把二进制文件作为进程启动。排除 `mockserver-netty` 并添加 launcher；它依次通过系统属性 `mockServer.binary`、
  环境变量 `MOCK_SERVER_BINARY`、`PATH` 上的 `mock-server` 找到二进制文件。它尚未发布：`make java-launcher` 会测试它并安装到你本地的
  Maven 仓库。各个入口见[运行服务器](running.md)，其限制见 `docs/java-launcher.md`。

## 检查是否在运行

```sh
curl -s -X PUT http://localhost:1080/mockserver/status
```

会返回版本和服务器监听的端口。在容器中，当该请求返回 `200` 时，`docker exec <name> /mock-server
healthcheck` 以 `0` 退出。

下一步：[快速开始](../../../guide/getting-started.md)、[配置](configuration.md)、[运维](operations.md)、[故障排查](troubleshooting.md)。
