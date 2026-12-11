# Установка

<!-- languages:begin -->
[English](../../../guide/installation.md) · **Русский** · [中文](../../zh/guide/installation.md) · [Español](../../es/guide/installation.md)
<!-- languages:end -->
<!-- translation of docs/guide/installation.md: 0053c6d7973c -->

mock-server — это один статический исполняемый файл, `mock-server`. Его можно запустить как образ контейнера,
установить в Kubernetes с помощью Helm-чарта, скачать из выпуска или собрать из этого репозитория. Эта страница
описывает каждый способ, говорит, как настроить образ и проверить его работоспособность и как Java-набор тестов
добирается до сервера.

Каждый выпуск публикует:

| Что | Где | Подпись |
| --- | --- | --- |
| образ контейнера для `linux/amd64` и `linux/arm64` | `quay.io/oxidestack/mock-server`, зеркало — `ghcr.io/oxidestack/mock-server` | да, с SBOM и происхождением сборки |
| Helm-чарт | `oci://quay.io/oxidestack/charts/mock-server`, зеркало — в ghcr.io | да |
| исполняемый файл для Linux и macOS | [выпуск на GitHub](https://github.com/oxidestack/mock-server/releases) | да, с SBOM |

Формулы Homebrew, пакета npm и Java-архива этого сервера нет: `brew install mockserver`, `npx mockserver-node` и jar
`mockserver-netty` запускают другой, Java-сервер. Клиентские библиотеки используются как есть ([Клиенты](clients.md)),
а Java-набор тестов запускает этот сервер так, как показано в разделе [Из Java-тестов](#из-java-тестов).

## Запуск образа

Если установлен [Docker](https://docs.docker.com/get-docker/), сервер запускается одной командой:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

В образе только исполняемый файл и ничего больше. Он слушает один порт, `1080`, для моков, прокси и control plane —
одинаково по HTTP, HTTPS и SOCKS; `-p` сопоставляет его с портом вашей машины. Чтобы Docker выбрал свободный порт,
используйте `-P` и узнайте порт из `docker ps`:

```sh
docker run -d --rm -P quay.io/oxidestack/mock-server:9.2.1
docker ps
```

### Загрузка образа

`docker run` загружает образ, которого у вас нет; выполните pull, чтобы убедиться, что у вас актуальный образ тега:

```sh
docker pull quay.io/oxidestack/mock-server:9.2.1
```

Тот же образ с тем же дайджестом, подписью и аттестациями зеркалируется в GitHub Container Registry:

```sh
docker pull ghcr.io/oxidestack/mock-server:9.2.1
```

| Тег | На что указывает |
| --- | --- |
| `9.2.0` | выпуск; его номер — версия API, которую реализует сервер, та, на которой говорят клиенты 9.2.0 |
| `mockserver-9.2.0` | тот же выпуск под тегом, который носят другие образы этого API |
| `latest` | новейший выпуск |
| `9.2.0-rc.1` | релиз-кандидат, помеченный только своей версией |

Образ один: HTTP/3 и кластеризация в нём есть, выбирать вариант не нужно. В нём нет движка JavaScript, поэтому шаблон
ответа на JavaScript завершается ошибкой ([Шаблоны ответов](response-templates.md)).

### Проверка образа

Каждый выпущенный образ подписан [cosign](https://docs.sigstore.dev/cosign/overview/) без ключа рабочим процессом
выпуска `oxidestack/mock-server` и несёт в виде аттестаций происхождение сборки SLSA и SBOM SPDX для каждой
архитектуры. Скачивать ключ не нужно: подпись называет рабочий процесс, который её создал. С cosign и
[GitHub CLI](https://cli.github.com/):

```sh
cosign verify quay.io/oxidestack/mock-server:9.2.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://quay.io/oxidestack/mock-server:9.2.1 --repo oxidestack/mock-server
```

Выводится корректная подпись, а `cosign` завершается с кодом `0`. Те же команды проверяют копию в ghcr.io. На странице
каждого выпуска на GitHub есть команды для его версии и его SBOM в виде файлов.

### Настройка сервера

Каждое [свойство конфигурации](configuration.md) `mockserver.<name>` — это также переменная окружения
`MOCKSERVER_<NAME>`:

```sh
docker run -d --rm -p 1090:1090 -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_SERVER_PORT=1090 \
  quay.io/oxidestack/mock-server:9.2.1
```

Если их больше нескольких, напишите файл свойств. Образ читает `/config/mockserver.properties`, если он существует;
смонтируйте его и файлы, которые он называет (инициализаторы ожиданий, ваш собственный центр сертификации, сертификат и
ключ), в `/config`:

```sh
docker run -v "$(pwd):/config" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Сервер работает от пользователя `65532:65532`, а не от root, поэтому смонтированные файлы должны читаться им
(`chmod o+r mockserver.properties`).

### HTTP/3

HTTP/3 работает по UDP на отдельном порту. Задайте `MOCKSERVER_HTTP3_PORT` и опубликуйте этот порт как UDP:

```sh
docker run -d --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 \
  quay.io/oxidestack/mock-server:9.2.1
```

Сервер, который не может открыть свой порт HTTP/3, не запускается: он завершается с указанием причины
([HTTP/3](http3.md)).

### Память

JVM нет: не нужно подбирать кучу и выбирать сборщик мусора. Память сервера растёт вместе с тем, что он хранит, прежде
всего с сохраняемыми записями журнала (около 4,6 КиБ каждая), затем с ожиданиями, телами и открытыми соединениями.
Число сохраняемых записей журнала, `MOCKSERVER_MAX_LOG_ENTRIES`, по умолчанию вычисляется из лимита памяти контейнера
(а без него — из памяти машины) и не превышает 250 000. Задайте контейнеру лимит памяти и установите число записей
по этому лимиту; лимит чарта по умолчанию — 512 МиБ:

```sh
docker run -d --rm -p 1080:1080 --memory=512m -e MOCKSERVER_MAX_LOG_ENTRIES=50000 \
  quay.io/oxidestack/mock-server:9.2.1
```

`JAVA_TOOL_OPTIONS` и другие параметры JVM настраивать нечего. Контейнер, запущенный с ними, выводит одно
предупреждение, `JVM-only settings have no effect in mock-server: [...]`, и работает; флаги кучи (`-Xmx`,
`-XX:MaxRAMPercentage=`) и `-XX:ActiveProcessorCount=` по-прежнему читаются, чтобы подобрать значения по умолчанию,
зависящие от памяти и процессоров ([расхождения](../../../divergences.md), «Startup with JVM-only input»). На странице
[Бенчмарки](https://oxidestack.github.io/mock-server/benchmarks/) есть измеренные значения, а остальное — в разделе
[Эксплуатация](operations.md).

### Изменение команды по умолчанию

Точка входа образа — исполняемый файл с указанием расположения файла свойств; команда пуста:

```text
ENTRYPOINT ["/mock-server", "-Dmockserver.propertyFile=/config/mockserver.properties"]
CMD []
```

Аргументы после имени образа — это командная строка сервера:

```sh
docker run --rm -p 1080:1090 quay.io/oxidestack/mock-server:9.2.1 \
  -logLevel INFO -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
```

Если вы заменяете саму точку входа (`ENTRYPOINT` в Dockerfile, `entrypoint:` в Compose, `command:` в Kubernetes),
начните с точки входа образа, которую выводит `docker inspect --format '{{json .Config.Entrypoint}}'`, и оставьте в ней
`-Dmockserver.propertyFile=/config/mockserver.properties`, иначе смонтированный файл свойств перестанет читаться.

### Добавление плагинов

Образ загружает [плагины callback](../../../callback-plugins.md), модули WASM (`.wasm`), из `/libs` и `/extensions`
(`MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions`). Смонтируйте папку с ними только для чтения:

```sh
docker run -v "$(pwd)/plugins:/extensions:ro" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Каждый плагин называется в консоли при загрузке; плагин, который не загрузился, сообщается и пропускается
([Эксплуатация](operations.md)). Сервер не загружает классы Java: jar в любой из папок называется в консоли и
игнорируется, class callback называет callback, который предоставляет плагин, а класс расширения, указанный в
`MOCKSERVER_EXTENSIONS`, останавливает запуск. Файлы, названные свойством, например документ OpenAPI или файл тела,
берутся из файловой системы или из папок `MOCK_SERVER_CLASS_PATH` ([расхождения](../../../divergences.md),
«Where callback classes come from»).

### Нет интерактивной оболочки

Образ собран `FROM scratch`: исполняемый файл, лицензии и пустой `/config`. Оболочки и менеджера пакетов нет, поэтому
`docker exec <name> sh` завершается ошибкой, а `docker exec <name> /mock-server healthcheck` работает. Ничего
другого в образе нельзя атаковать или нужно обновлять.

### Проверки работоспособности

`HEALTHCHECK` образа спрашивает сервер, обслуживает ли он запросы, с помощью собственной подкоманды исполняемого файла:

```text
HEALTHCHECK --interval=5s --timeout=3s CMD ["/mock-server", "healthcheck"]
```

Она отправляет `PUT /mockserver/status` по обычному HTTP на `localhost`, на первый порт из `MOCKSERVER_SERVER_PORT`,
иначе из `SERVER_PORT`, иначе `1080`, и считается успешной при ответе `200`. Если вы задаёте порт иначе
(`-serverPort`, файл свойств), задайте и `SERVER_PORT` равным ему. Сервер запускается за миллисекунды, поэтому периода
запуска нет.

В Docker Compose дождитесь её с помощью `depends_on`:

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

В Kubernetes используйте HTTP-пробы. Путь готовности, `/mockserver/ready`, отвечает `503`, пока не отработают
инициализаторы ожиданий и заполнение из OpenAPI, затем `200`. Путь liveness выключен, пока его не назовёт
`MOCKSERVER_LIVENESS_HTTP_GET_PATH`; без него путь пробы отвечает `404`:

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

[Чарт](kubernetes.md) задаёт обе. Amazon ECS сам использует `HEALTHCHECK` образа; чтобы задать свою, вызовите
исполняемый файл, так как оболочки для `CMD-SHELL` нет:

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

Сервер — такой же сервис, как любой другой. Настройте его через окружение, командную строку или смонтированную папку:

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

Чтобы заполнить его из документа OpenAPI в той же папке, задайте вместо этого `MOCKSERVER_INITIALIZATION_OPENAPI_PATH:
/config/inventory.yaml` ([OpenAPI и WSDL](openapi.md)). Как команда, аргументы следуют за точкой входа:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    command: -logLevel DEBUG -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
    ports:
      - "1080:1090"
```

Другие конфигурации, например записывающий прокси и заполненный мок, есть на странице
[Запуск сервера](running.md).

## Kubernetes

Чарт устанавливает сервер в любой кластер:

```sh
helm install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --namespace mock-server --create-namespace
```

Страница [Helm и Kubernetes](kubernetes.md) описывает его конфигурацию, сохранение данных, TLS, кластеризацию и то,
как добраться до сервера.

## Загрузка бинарного файла

Каждый выпуск прикладывает исполняемый файл к своему [выпуску на GitHub](https://github.com/oxidestack/mock-server/releases):
для Linux — собственная статическая (musl) сборка образа, которой не нужно ничего дополнительно устанавливать, и та же
сборка для macOS, в каждой встроен дашборд. Он работает без Docker: в CI, на ноутбуке, на виртуальной машине.

| Цель | Платформа |
|---|---|
| `linux-amd64` | Linux, x86-64 |
| `linux-arm64` | Linux, ARM64 |
| `macos-arm64` | macOS 11 или новее, Apple silicon |
| `macos-x86_64` | macOS 11 или новее, Intel |

Каждый архив, `mock-server-<version>-<target>.tar.gz`, содержит исполняемый файл с `LICENSE`, `NOTICE` и
`DASHBOARD-THIRD-PARTY-NOTICES.txt`. Рядом лежат его сумма SHA-256 (`.sha256`), подпись (`.sigstore.json`) и SBOM
(`.spdx.json`, `.cdx.json`, названные по архиву без `.tar.gz`). Скачайте архив, его сумму и подпись:

```sh nocheck
VERSION=9.2.0 TARGET=linux-amd64   # or linux-arm64, macos-arm64, macos-x86_64
BASE=https://github.com/oxidestack/mock-server/releases/download/v$VERSION
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sha256"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sigstore.json"
```

Проверьте сумму, затем подпись, которая, как и для образа, создана без ключа рабочим процессом выпуска на теге этой
версии; `gh attestation verify` проверяет происхождение сборки, которое хранит для неё GitHub:

```sh nocheck
sha256sum -c "mock-server-$VERSION-$TARGET.tar.gz.sha256"   # macOS: shasum -a 256 -c
cosign verify-blob "mock-server-$VERSION-$TARGET.tar.gz" \
  --bundle "mock-server-$VERSION-$TARGET.tar.gz.sigstore.json" \
  --certificate-identity "https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v$VERSION" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify "mock-server-$VERSION-$TARGET.tar.gz" --repo oxidestack/mock-server
```

Распакуйте его и запустите:

```sh nocheck
tar -xzf "mock-server-$VERSION-$TARGET.tar.gz"
"./mock-server-$VERSION-$TARGET/mock-server" run -p 1080
```

Сборка для macOS не нотаризована Apple. Скачанная через `curl`, она запускается как есть; файл, скачанный браузером,
помещается в карантин, пока вы не выполните `xattr -d com.apple.quarantine` для исполняемого файла. О командной строке
рассказывает страница [Запуск сервера](running.md).

## Сборка бинарного файла

Исходный код находится в [oxidestack/mock-server](https://github.com/oxidestack/mock-server) на GitHub, там же его
[issues](https://github.com/oxidestack/mock-server/issues), pull request и
[выпуски](https://github.com/oxidestack/mock-server/releases). Нужны набор инструментов Rust и подмодули git:

```sh
git clone --recursive https://github.com/oxidestack/mock-server.git
cd mock-server
cargo build --release
```

В клоне, сделанном без `--recursive`, один раз выполните `git submodule update --init`. Исполняемый файл —
`target/release/mock-server`; запустите его командой `target/release/mock-server run -p 1080` (старая форма,
`-serverPort 1080`, тоже работает). `build.rs` встраивает дашборд (`/mockserver/dashboard`), когда есть node 22 и
подмодуль `upstream/mockserver`, а иначе предупреждает и ничего не встраивает, так что путь отвечает `404`;
`make dashboard` собирает его отдельно.

### Копирование бинарного файла из образа

Исполняемый файл образа статический, поэтому он запускается на любом хосте Linux своей архитектуры без Docker:

```sh
docker create --name mock-server-copy quay.io/oxidestack/mock-server:9.2.1
docker cp mock-server-copy:/mock-server ./mock-server
docker rm mock-server-copy
./mock-server run -p 1080
```

## Сборка образа контейнера

`make image` собирает `Dockerfile` для архитектуры вашей машины, а дашборд собирается в отдельном этапе:

```sh
make image                    # tags mock-server:latest, :<version> and :mockserver-<version>
make image IMAGE=mine/mock-server
docker run --rm -p 1080:1080 mock-server:latest
```

Он также собирает цель `clustered` как `clustered-latest` и `clustered-<version>`: тот же образ с другим значением
`MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION`. Выпуски публикуют только обычный образ.

| Что задаёт образ | |
|---|---|
| Порт | `SERVER_PORT=1080`, `EXPOSE 1080` |
| Точка входа | `/mock-server -Dmockserver.propertyFile=/config/mockserver.properties` |
| Пользователь | `65532:65532`, владеющий `/config` |
| Плагины callback | `MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions` |
| Проверка работоспособности | `/mock-server healthcheck` каждые 5 с, таймаут 3 с |
| Лицензии | `/licenses/` (`LICENSE`, `NOTICE`, `DASHBOARD-THIRD-PARTY-NOTICES.txt`) |

## Из Java-тестов

Два способа, ни один не меняет код тестов:

- **Testcontainers.** Используйте `MockServerContainer` с этим образом, объявленным заменой того, который он ожидает:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1").asCompatibleSubstituteFor("mockserver/mockserver")`.
  Все языки описаны на странице [Testcontainers](testcontainers.md).
- **Внутри JVM.** Модуль `java-launcher/` заменяет `org.mock-server:mockserver-netty`: `ClientAndServer`,
  правило JUnit 4, расширение JUnit 5 и слушатель Spring запускают бинарный файл как процесс за тем же API.
  Исключите `mockserver-netty` и добавьте launcher; он находит бинарный файл по системному свойству `mockServer.binary`,
  затем по переменной окружения `MOCK_SERVER_BINARY`, затем по `mock-server` в `PATH`. Он ещё не опубликован:
  `make java-launcher` тестирует его и устанавливает в ваш локальный репозиторий Maven. Каждую точку входа показывает
  страница [Запуск сервера](running.md), а ограничения — `docs/java-launcher.md`.

## Проверка, что сервер работает

```sh
curl -s -X PUT http://localhost:1080/mockserver/status
```

отвечает версией и портами, которые слушает сервер. В контейнере `docker exec <name> /mock-server
healthcheck` завершается с кодом `0`, когда этот запрос получает `200`.

Далее: [Начало работы](../../../guide/getting-started.md), [Конфигурация](configuration.md), [Эксплуатация](operations.md),
[Устранение неполадок](troubleshooting.md).
