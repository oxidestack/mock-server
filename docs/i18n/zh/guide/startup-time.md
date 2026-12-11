# 启动时间

<!-- languages:begin -->
[English](../../../guide/startup-time.md) · [Русский](../../ru/guide/startup-time.md) · **中文** · [Español](../../es/guide/startup-time.md)
<!-- languages:end -->
<!-- translation of docs/guide/startup-time.md: 0597de4c2604 -->

mock-server 需要多久才能就绪、在应答之前做了什么，以及如何在你自己的机器上计时。对测试套件而言，启动的次数比单次启动的耗时更重要：
[快速测试](../../../guide/fast-tests.md)介绍了如何每个套件只启动一次。

```mermaid
sequenceDiagram
    accTitle: mock-server 从启动到首次应答之间做了什么
    participant D as docker run
    participant M as mock-server
    participant W as 你的等待策略
    D->>M: 启动二进制文件
    M->>M: 读取配置，绑定端口 1080
    M->>M: 向自身发送 PUT /mockserver/status
    M-->>D: 日志行 "started on port: 1080"
    W->>M: PUT /mockserver/status
    M-->>W: 200 OK
```

## 启动的是什么

镜像 `quay.io/oxidestack/mock-server:9.2.1` 在空（`scratch`）基础镜像上只包含一个静态链接的二进制文件 `/mock-server`，同一标签同时提供
`linux/amd64` 和 `linux/arm64`。该二进制文件就是入口点：不会先启动任何运行时，启动时不加载也不编译任何东西，并且只有一个镜像，没有针对启动时间调优的变体。
镜像的健康检查每 5 秒运行一次 `mock-server healthcheck`。

在 Java 测试中，[Java 启动器](../../../java-launcher.md)把同一个二进制文件作为测试 JVM 的子进程启动，因此根本不会创建容器（[运行服务器](running.md)）。

## 服务器就绪之前做什么

按顺序：

1. 读取配置：命令行选项、系统属性、环境变量和属性文件。
2. 绑定端口。
3. 向自身发送一个请求 `PUT /mockserver/status`，通过纯 HTTP 发往 `127.0.0.1` 上的第一个端口，连接和读取超时均为 2 秒，并等待应答。
4. 记录日志 `started on port: 1080`（带上自己的端口），开始接受请求。

因为服务器在报告已启动之前要等待自己的请求，所以这个请求总是在你的第一个请求之前就已处理完毕。如果它失败（超时、连接被拒绝），服务器继续运行，
并且只在日志级别 `TRACE` 记录该失败。`status` 无需凭据即可应答，因此在开启[控制面认证](control-plane-auth.md)时该请求仍然有效。

若要不带它启动，使服务器在报告已启动时一个请求也没有处理过，请把 `startupWarmup` 设为 `false`：

```sh
mock-server run -p 1080 -Dmockserver.startupWarmup=false
```

或者在容器中使用环境变量 `MOCKSERVER_STARTUP_WARMUP=false`。设置属性的其他方式见[配置](configuration.md)。

### TLS 在首次使用时才设置

证书颁发机构（CA）的加载以及服务器自身证书的生成，发生在连接第一次需要 TLS 时，通常就是第一个 HTTPS 请求。只会看到纯 HTTP 的服务器两者都不会做。
若要在启动时就准备好二者，例如因为要为第一个 HTTPS 请求计时，请设置 `proactivelyInitialiseTLS=true`
（`MOCKSERVER_PROACTIVELY_INITIALISE_TLS=true`）。

转发和代理的请求与所有其他请求运行在相同的线程上，因此第一个这样的请求也不会启动任何东西。

## 等待就绪

测试应当等待 `PUT /mockserver/status` 应答 `200`，而不是等待固定的时间。Testcontainers 模块默认就是这样做的（[Testcontainers](testcontainers.md)）。
改为等待容器健康检查的等待策略，会等到下一个 5 秒的健康检查间隔，时间更长。

在 shell 脚本中，轮询该端点：

```bash
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.05; done
```

## 在你的机器上测量

测试看到的数值是从 `docker run` 到 `PUT /mockserver/status` 第一次返回 `200` 的时间。下面的脚本测量一次
（它会启动 Docker，所以本页的示例检查不会运行它，并且 `date +%s%N` 需要 GNU `date`）：

```bash nocheck
start=$(date +%s%N)
docker run -d --rm --name startup-probe -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 > /dev/null
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.002; done
echo "ready after $(( ($(date +%s%N) - start) / 1000000 )) ms"
docker rm -f startup-probe > /dev/null
```

要得到可比较的数值，仓库中的 `bench/startup.sh <image> [runs]` 会以 `--cpus 2` 启动镜像 11 次（默认），并读取 Docker 自己的时间戳。
它为每次运行输出三列：容器启动到 `started on port` 日志行、容器创建到其启动，以及 `docker run` 到该日志行
（[`bench/README.md`](../../../../bench/README.md)）。

阅读这些数字时：

- **取多次启动的中位数。** 拉取镜像后的第一次启动通常更慢，因为页缓存还是冷的。
- **只在同一台机器上比较。** 数值取决于主机、Docker 守护进程及其存储驱动。
- **大部分时间属于 Docker。** 创建容器、其网络和端口映射比服务器自身的启动花费更多时间。直接启动二进制文件 `mock-server run -p 1080`
  测量的才是服务器本身。

项目的[基准测试](https://oxidestack.github.io/mock-server/benchmarks/)页面报告吞吐量、延迟、CPU 和内存；不报告启动时间。

## 参考

| 属性 | 环境变量 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `startupWarmup` | `MOCKSERVER_STARTUP_WARMUP` | `true` | 在报告已启动之前，向服务器的第一个端口发送 `PUT /mockserver/status` |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | 在启动时加载证书颁发机构并生成服务器证书，而不是等到第一个 TLS 连接 |

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 每个套件只启动一次服务器，并在测试之间重置 | [快速测试](../../../guide/fast-tests.md) |
| 在服务器运行后查看吞吐量和延迟 | [性能](performance.md) |
| 在镜像、二进制文件、Helm 和 Java 启动器之间选择 | [运行服务器](running.md) |
| 在服务器内无需 JVM 就把 Java 类作为回调运行 | [回调插件](../../../callback-plugins.md)、[扩展](../../../guide/extensions.md) |
