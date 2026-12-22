# Переход с MockServer

<!-- languages:begin -->
[English](../../../guide/migrating.md) · **Русский** · [中文](../../zh/guide/migrating.md) · [Español](../../es/guide/migrating.md)
<!-- languages:end -->
<!-- translation of docs/guide/migrating.md: d7c54c9f51b0 -->

Эта страница для команды, которая сегодня запускает MockServer и хочет заменить его этим сервером. Для большинства
наборов тестов переход сводится к одному изменённому имени образа: mock-server отвечает так же, как MockServer 9.4.0, на
том же порту, с тем же API, конфигурацией и клиентами. Первая часть рассказывает, как перейти и что проверить заранее;
вторая перечисляет, что изменил MockServer 9, — с этим вы столкнётесь, если приходите с MockServer 8 или раньше, на
какой бы из двух серверов вы ни переходили. Собственные изменения этого сервера, выпуск за выпуском, описаны на странице
[Обновление](upgrading.md).

```mermaid
flowchart TD
    accTitle: Переход проекта с MockServer на mock-server
    A[Запустить mock-server migrate по проекту] --> B{Есть блокеры или действия?}
    B -->|да| C[Исправить: параметры JVM, классы Java, лаунчеры]
    B -->|нет| D[Заменить имя образа]
    C --> D
    D --> E{Тесты запускают сервер в своей JVM?}
    E -->|да| F[Поставить лаунчер Java вместо mockserver-netty]
    E -->|нет| G[Запустить набор тестов]
    F --> G
    G --> H{Переход с MockServer 8 или раньше?}
    H -->|да| I[Проверить таблицу изменений MockServer 9]
```

## Найдите, что нужно изменить

`mock-server migrate` читает проект (файлы Compose, манифесты Kubernetes, значения Helm, файлы свойств, Dockerfile) и
сообщает о каждой настройке, которую понимает только JVM, и о том, что с ней делает этот сервер. Возьмём файл Compose,
который запускает MockServer со свойством, переданным через `JAVA_TOOL_OPTIONS`:

```yaml
services:
  inventory:
    image: mockserver/mockserver:9.2.0
    ports:
      - "1080:1080"
    environment:
      JAVA_TOOL_OPTIONS: -Dmockserver.logLevel=WARN
```

```sh
mock-server migrate .
```

```text
docker-compose.yml
    3  rewrite  image.reference          mockserver/mockserver:9.2.0: maps to the mock-server image (same port, environment, arguments and /config layout); the reference is rewritten once the image has a published name, until then use the locally built mock-server
    7  rewrite  jvm.options.property     JAVA_TOOL_OPTIONS -Dmockserver.logLevel=WARN -> MOCKSERVER_LOG_LEVEL=WARN
summary: 2 rewrite, 0 warn, 0 action, 0 blocker  (run with --write to apply the rewrites)
```

Каждая находка — это `rewrite` (механическая правка, применяется через `--write`, который сохраняет оригинал как
`<file>.orig`), `warn`, `action` для вас или `blocker`. Самые важные параметры:

| Параметр | Что делает |
| --- | --- |
| `--write` | применяет правки на месте; `--no-backup` не оставляет копий `.orig` |
| `--out DIR` | записывает изменённые файлы в `DIR` и не трогает исходные |
| `--helm-values FILE` | читает файл значений чарта Helm MockServer |
| `--env` | также проверяет окружение процесса, который его запускает |
| `--fail-on SEVERITY` | завершается с кодом `1`, пока остаётся находка этой серьёзности или выше, — чтобы провалить шаг CI (по умолчанию `warn`) |
| `--format json` | отчёт в виде JSON |

`mock-server migrate --help` перечисляет остальное. В командной строке самого MockServer `migrate` нет.

То, что отмечает `migrate`, сам сервер игнорирует: параметры JVM (`JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `-Xmx` и прочие),
классы Java в `/libs`, файлы настройки журналирования. При запуске он печатает одно предупреждение с перечнем того, что
нашёл ([Конфигурация](configuration.md)).

## Замените образ

Образ занимает место MockServer без изменений: порт `1080`, переменные окружения `MOCKSERVER_*`, аргументы командной
строки и каталог `/config` те же.

```sh
# до
docker run -d -p 1080:1080 mockserver/mockserver:9.2.0
# после
docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.4.0
```

В Testcontainers передайте модулю этот образ и объявите его заменой через
`asCompatibleSubstituteFor("mockserver/mockserver")` ([Testcontainers](testcontainers.md)). С Helm используйте чарт этого
проекта или укажите этот образ в чарте MockServer ([Helm и Kubernetes](kubernetes.md)). Клиентские библиотеки менять не
нужно ([Клиенты](clients.md)), с одним правилом для Java-клиента: **Java-клиент должен совпадать с образом по мажорной и
минорной версии либо нужно задать `reportedVersion`.** Java-клиент отказывается работать с сервером, сообщающим другую
мажорную и минорную версию, чем у него, а этот образ сообщает 9.4.0, как и образ MockServer. Набор тестов, закреплённый за
клиентом 5.x, 9.1, 9.2 или 9.3, либо переходит на клиент 9.4, либо задаёт для образа `MOCKSERVER_REPORTED_VERSION=5.15.0` (версию
своего клиента) ([`reportedVersion`](configuration.md#сообщаемая-версия)); остальные клиенты версию не проверяют
([Совместимость клиентов](client-compatibility.md)).

Образ отличается в двух отношениях:

- **Один образ, без вариантов.** HTTP/3 и кластеризация есть в каждом образе; тегов `-http3`, `clustered-` и `graaljs` нет,
  как и `image.variant` в Helm.
- **Проверка работоспособности** — это собственная подкоманда бинарного файла `healthcheck`, а не скрипт
  `/mockserver-healthcheck` из MockServer. Ваша собственная проба, вызывающая `PUT /mockserver/status`, работает в обоих
  случаях ([Установка](installation.md)).

## Тесты, которые сами запускают сервер

`ClientAndServer`, правило JUnit 4, расширение JUnit 5, слушатель Spring `@MockServerTest` и стартер Spring Boot
запускают сервер внутри JVM теста через `mockserver-netty`, то есть через Java MockServer. Исключите его и добавьте
лаунчер Java — артефакт с теми же классами, который вместо этого запускает бинарный файл этого сервера; код тестов
остаётся прежним. В [Запуске сервера](running.md) описаны зависимости, то, как лаунчер находит бинарный файл, и немногие
методы, которые не могут работать через границу процесса. Используйте обычные артефакты, а не «затенённые»
`-no-dependencies`: у них собственный `mockserver-netty` внутри.

Плагин Maven, WAR-архивы, `mockserver-node`, Homebrew и серверные лаунчеры клиентов Node, Python, Ruby, Go, .NET и Rust
запускают Java MockServer, и аналогов здесь у них нет. [Запуск сервера](running.md) называет замену для каждого из них.

## Что изменил MockServer 9

MockServer 9.0.0 был крупным выпуском, а 9.1.0, 9.2.0 и 9.3.0 зафиксировали при запуске ещё больше настроек. Этот сервер ведёт
себя как 9.4.0, поэтому проект, пришедший с MockServer 8 или раньше, встретит каждое изменение ниже на любом из серверов.
Здесь есть каждая запись `BREAKING` из [журнала изменений](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md)
MockServer до 9.3.0 и те небоевые изменения, которые всё же меняют поведение неизменённой настройки. Раздел говорит, где
этот сервер поступает иначе.

Большинство затрагивает только тех, кто использует названную возможность. Пять могут затронуть обычный HTTP-мок без
особой настройки:

1. `statusCode` вне диапазона 100–999 отвергается, и отключить это нельзя;
2. неожиданный сбой внутри сервера отвечает на запрос control plane кодом `500`, а не `400`;
3. проверка, которая совпала слишком часто, завершается ошибкой с новой формулировкой;
4. повторяющийся `id` в файле инициализации сохраняет последнюю запись, а не первую;
5. журнал хранит не более 50 записей о несовпадении на запрос.

Свойство ниже задаётся как любое другое: переменной окружения (`MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR=false`),
`-Dmockserver.templateFailureAsServerError=false` в командной строке или файле свойств либо, для того, что может
меняться во время работы сервера, через `PUT /mockserver/configuration` ([Конфигурация](configuration.md)).

### Кому нужно действовать

| Изменение | Вас касается, если | Что делать |
| --- | --- | --- |
| [Сбой шаблона отвечает 500](#сбойный-шаблон-ответа-или-пересылки-отвечает-500-а-не-404) | вы используете шаблоны ответа или пересылки | ждите `500` там, где видели `404` или `502`, либо задайте `templateFailureAsServerError=false` |
| [50 записей о несовпадении](#не-более-50-записей-о-несовпадении-на-запрос) | у вас больше 50 ожиданий, и вы читаете записи о несовпадении на уровне `INFO` | задайте `maxLoggedMatchFailures=-1` |
| [Бинарные ожидания отвечают на проксируемых соединениях](#бинарные-ожидания-отвечают-на-проксируемых-соединениях) | вы проксируете бинарный трафик и держите бинарные ожидания на том же сервере | задайте `matchBinaryExpectationsWhenProxying=false`, чтобы пересылать всё |
| [statusCode должен быть 100–999](#statuscode-вне-диапазона-100999-отвергается) | в ожидании или файле `statusCode` равен `0` или другому значению вне диапазона | задайте статус, который имели в виду |
| [HTTP/3 нужен его порт](#http3-и-dns-отказываются-запускаться-без-своих-портов) | вы задаёте `http3Port` | освободите порт, если его занял другой процесс; ставить здесь ничего не нужно |
| [DNS нужен его порт](#http3-и-dns-отказываются-запускаться-без-своих-портов) | вы задаёте `dnsEnabled=true` с фиксированным `dnsPort` | освободите порт или оставьте `dnsPort=0` |
| [Внутренние сбои отвечают 500](#внутренний-сбой-отвечает-500-а-не-400) | ваш код читает любой `400` control plane как «мой ввод неверен» или ловит `IllegalArgumentException` клиента Java как универсальное исключение | считайте `500` сбоем сервера; `400` по-прежнему означает, что ваш запрос отвергнут |
| [mTLS control plane доверяет только своей цепочке](#mtls-control-plane-доверяет-только-настроенной-цепочке) | вы используете `controlPlaneTLSMutualAuthenticationCAChain` с сертификатами, подписанными собственным CA сервера, или требуете mTLS control plane без цепочки и со встроенным CA | поместите CA сервера в цепочку или дайте серверу собственный CA |
| [mTLS никогда не доверяет встроенному CA](#mtls-никогда-не-доверяет-встроенному-удостоверяющему-центру) (9.1.0) | вы используете `tlsMutualAuthenticationRequired` или `tlsMutualAuthenticationCertificateChain`, пока сервер использует свой CA по умолчанию | дайте серверу собственный CA или назовите CA, который подписывает ваши клиентские сертификаты |
| [Одно исходящее соединение на клиента](#одно-исходящее-соединение-на-клиентское-соединение) | вы проксируете бинарный протокол | уберите `forwardBinaryRequestsWithoutWaitingForResponse`; проверьте, что ваш вышестоящий прокси разрешает `CONNECT` на порты, кроме 443 |
| [Повторяющийся id сохраняет последнюю запись](#повторяющийся-id-сохраняет-последнюю-запись) | файл инициализации повторяет `id` | уберите повторы или поставьте нужную запись последней |
| [Ошибки превышения числа говорят «found»](#проверка-совпавшая-слишком-часто-говорит-found) | тесты проверяют текст ошибки `never()`, `atMost`, `exactly` или `between` | обновите проверку |
| [Проверка тела ответа применяет сопоставитель](#проверка-тела-ответа-применяет-свой-сопоставитель) | проверки ответов используют сопоставитель regex, JSON path, схемы, XPath, формы, multipart, fuzzy, GraphQL, JSON-RPC, WASM или `allOf`, либо `matchType` или `not` | исправьте сопоставитель или код: проверка проходила лишь потому, что сопоставитель игнорировался |
| [Проверка OpenAPI считает одну операцию](#проверка-openapi-считает-только-названную-операцию) | вы проверяете через `openAPI(...)` и `operationId` | то же |
| [Счётчики AsyncAPI идут в `count`](#проверка-asyncapi-принимает-счётчики-внутри-count) | вы отправляете `atLeast`, `atMost` или `exactly` на верхнем уровне `PUT /mockserver/asyncapi/verify` | перенесите их в `count` |
| [Записи журнала пишут каждое тело один раз](#log_entries-пишут-каждое-тело-один-раз) | вы читаете тело из `message` или `arguments` записи | читайте `httpRequest` или `httpResponse` |
| [Спаны GenAI переименованы](#у-спанов-трассировки-genai-новые-названия-операций) | трассы, дашборды или оповещения сопоставляют `gen_ai.operation.name == "chat"` | сопоставляйте ещё и `generate_content`, и `text_completion` |
| [Типы Node `llm`](#у-mockserver-clientllm-нет-экспорта-по-умолчанию) | TypeScript импортирует `mockserver-client/llm` по умолчанию | используйте именованный импорт |
| [Карта Node `exports`](#у-пакетов-node-есть-карта-exports) | вы импортируете путь `mockserver-client` или `mockserver-node`, которого нет в карте | импортируйте пакет или перечисленный путь |
| [Записанные запросы Node типизированы как запросы](#записанные-запросы-типизированы-как-запросы) | TypeScript типизирует результаты `retrieveRecordedRequests` как `HttpResponse[]` | сузьте каждый результат до `HttpRequest` |
| [Перечисления Rust non-exhaustive](#каждое-публичное-перечисление-rust--non_exhaustive) | `match` в Rust перечисляет каждый вариант перечисления клиента | добавьте ветку `_ =>` |
| [Путь модуля Go `/v9`](#модули-go-переехали-на-v9) | вы используете клиент Go или модуль Testcontainers для Go | измените путь импорта |
| [Только доверенные страницы](#вызывать-control-plane-могут-только-доверенные-веб-страницы) (9.1.0) | браузерная страница на другом хосте или дашборд за прокси, переписывающим `Host`, вызывает API; либо вы задали для этого `corsAllowOrigin` | задайте `controlPlaneCorsAllowOrigin` |
| [Настройки безопасности фиксируются при запуске](#настройки-фиксируемые-при-запуске) (9.2.0) | вы меняете `forwardProxyBlockPrivateNetworks`, пути к файлам, аутентификацию, авторизацию или аудит control plane, `dashboardAnalyticsEndpoint`, `noProxyHosts` или настройки fan-in кластера во время работы сервера | задайте их до запуска |
| [Новый конечный адрес LLM сбрасывает ключ](#новый-конечный-адрес-llm-сбрасывает-ключ) (9.2.0) | вы меняете `llmBaseUrl` или `llmProvider` во время работы и рассчитываете на прежний ключ | отправьте `llmApiKey` в том же запросе |
| [Kafka SASL задаётся при запуске](#вход-sasl-и-брокеры-kafka-фиксируются-при-запуске) (9.2.0) | вы отправляете `kafkaSecurity.saslJaasConfig` или запросы SASL с другими брокерами | задайте `asyncKafkaSaslJaasConfig` и `asyncKafkaBootstrapServers` при запуске |
| [Хранилища TLS для Kafka и MQTT задаются при запуске](#хранилища-tls-для-kafka-и-mqtt-задаются-при-запуске) (9.3.0) | вы отправляете `kafkaSecurity.ssl*` или `mqttSecurity.sslProperties` либо меняете `asyncMqttBrokerUrl` при заданном хранилище MQTT | задайте свойства `asyncKafkaSsl*` и `asyncMqttSsl*` при запуске |
| [Параметры классов шаблонов задаются при запуске](#параметры-классов-шаблонов-задаются-при-запуске) (9.3.0) | вы меняете `velocityDisallowClassLoading`, `javascriptAllowedClasses` или `javascriptDisallowedClasses` на работающем сервере | задайте их до запуска |
| [Запись через retrieve требует `MUTATE`](#запись-через-retrieve-требует-роли-mutate) (9.2.0) | при `controlPlaneAuthorizationEnabled` субъект только для чтения отправляет `forwardUnmatchedTo` | дайте ему `MUTATE` |
| [WAR применяют mTLS](#war-применяют-взаимный-tls) (9.2.0) | вы развёртываете `mockserver-war` или `mockserver-proxy-war` | не этот сервер, он не WAR |

## Изменённые значения по умолчанию и более строгие проверки

### Сбойный шаблон ответа или пересылки отвечает 500, а не 404

`templateFailureAsServerError` по умолчанию равен `true`. Шаблон, который выбрасывает исключение, не разбирается, не
укладывается во время или порождает не годный ответ или запрос, получает ответ `500` с заголовком
`x-mockserver-template-error: true` и ошибкой в теле. MockServer 8 отвечал `404`, а для шаблона пересылки — `502`. Ошибка
записывается в журнал в любом случае.

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest": {"path": "/inventory/broken"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": "#if("}}'
-->

```bash status=500
curl -i "http://localhost:1080/inventory/broken"
```

`templateFailureAsServerError=false` возвращает прежние ответы ([Конфигурация](configuration.md)).

### Не более 50 записей о несовпадении на запрос

На уровне `INFO` запрос, сравнённый с более чем 50 ожиданиями, записывает первые 50 записей «request didn't match
expectation», а запись о ближайшем совпадении говорит, сколько пропущено. Каждое ожидание по-прежнему сравнивается:
какое отвечает, ближайшее совпадение, подсказка в `404` и вывод explain не меняются. Короче лишь то, что показывают
`retrieveLogMessages`, `LOG_ENTRIES` и журнал дашборда. `maxLoggedMatchFailures=-1` записывает каждое сравнение.

### Бинарные ожидания отвечают на проксируемых соединениях

На соединении, которое сервер проксирует (проброс портов, заголовок протокола PROXY, прозрачное проксирование),
MockServer 8 никогда не обращался к бинарным ожиданиям. При `matchBinaryExpectationsWhenProxying`, по умолчанию `true`,
сообщение, чьи байты совпадают с бинарным ожиданием, получает ответ от него и не пересылается; остальные сообщения
пересылаются как прежде. Чтобы пересылать всё, задайте `false` при запуске или во время работы сервера:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/configuration" -d '{
  "matchBinaryExpectationsWhenProxying": false
}'
```

В JVM теста `ConfigurationProperties.matchBinaryExpectationsWhenProxying(false)` задаёт системное свойство, которое
лаунчер Java передаёт серверу вместе с другими свойствами `mockserver.*` JVM.

### statusCode вне диапазона 100–999 отвергается

Дашборд MockServer 8 превращал пустой код состояния в `0` и регистрировал его, после чего сервер отвечал
`HTTP/1.1 0`, который HTTP-клиенты отвергают. Ожидание, чей `statusCode` лежит вне диапазона 100–999, теперь отвергается
с `400` и названием поля; любой трёхзначный код, даже `999`, принимается:

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 0 }
}'
```

С файлами обращение мягче. Недопустимое ожидание в файле `initializationJsonPath` или среди сохранённых ожиданий,
восстановленных из облачного хранилища, пропускается с WARN, называющим его позицию, id и путь, а остальной файл
загружается; MockServer 8 пропускал весь файл. При `failOnInitializationError=true` пропущенная запись по-прежнему
проваливает запуск. Файл `persistedExpectationsPath`, в котором такая запись была, копируется в
`<file>.invalid-entries-<timestamp>.bak` перед первой записью сервера поверх него. Поищите в своих файлах
`"statusCode" : 0` и другие значения вне диапазона.

### HTTP/3 и DNS отказываются запускаться без своих портов

**HTTP/3.** Если задан `http3Port`, а сервер не может занять этот порт UDP, он отказывается запускаться; MockServer 8
записывал предупреждение и обслуживал только HTTP/1.1 и HTTP/2. MockServer 9 также вынес свои библиотеки QUIC в
опциональный jar и на некоторое время в опциональный образ (теги `-http3`, Helm `image.variant=http3`); начиная с выпуска,
исправившего [#2869](https://github.com/mock-server/mockserver-monorepo/issues/2869), его стандартный образ обслуживает
HTTP/3, а эти теги — псевдонимы. В этом сервере подключать нечего: образ и бинарный файл обслуживают HTTP/3, когда задан
`http3Port` ([Установка](installation.md)). Без `http3Port` ничего не меняется.

**DNS.** При `dnsEnabled=true` сервер, который не может запустить слушатель DNS, отказывается запускаться, тогда как
MockServer 8 работал без DNS. При значении `dnsPort` по умолчанию, `0`, операционная система выбирает свободный порт, и
это случается редко. Случается, когда несколько серверов делят один фиксированный `dnsPort`, например параллельные
форки тестов, читающие один файл свойств: MockServer 8 позволял первому обслуживать DNS, а остальным — молча нет; теперь
каждый, кроме первого, завершается ошибкой:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=1053) but UDP port 1053 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false
```

Освободите порт, выберите другой, вернитесь к `dnsPort=0` или задайте `dnsEnabled=false`.

### Внутренний сбой отвечает 500, а не 400

Сбой внутри сервера при обработке запроса control plane отвечал `400 Bad Request` с сообщением исключения, что читалось
как ошибка в вашем запросе. Теперь он отвечает `500 Internal Server Error` с текстом
`unexpected error processing request, see the MockServer log for correlation id: <id>`, а журнал хранит подробности под
этим id. Запрос, который сервер не может принять (нечитаемый JSON, сопоставитель, не прошедший проверку, недопустимый
параметр, неподдерживаемая операция), по-прежнему получает `400` с описанием проблемы.

Как об этом сообщают клиенты:

| Клиент | `500` |
| --- | --- |
| Java | `ClientException`. `retrieveLogsByCorrelationId` и `retrieveActiveExpectations(requestDefinition, format)` теперь выбрасывают исключение при любом статусе от 400, тогда как раньше возвращали тело ошибки: `IllegalArgumentException` для `400`, `AuthenticationException` для `401`, `ClientException` для остальных ([Диагностика сопоставления](troubleshooting-matching.md)) |
| PHP | `MockServerException`, раньше был `InvalidRequestException` |
| Rust | `Error::UnexpectedStatus`, раньше был `Error::InvalidRequest` |
| Node, Python, Ruby, Go, .NET | как раньше |

### mTLS control plane доверяет только настроенной цепочке

При mTLS control plane и заданном `controlPlaneTLSMutualAuthenticationCAChain` обе стороны раньше доверяли, помимо
цепочки, и собственному CA сервера (`certificateAuthorityCertificate`, по умолчанию встроенному, чей закрытый ключ
общедоступен). Теперь они доверяют только цепочке:

- **Сервер** принимает только клиентские сертификаты, подписанные цепочкой. Если ваши подписаны собственным CA сервера,
  добавьте его в цепочку; если этот CA встроенный, подписывайте клиентские сертификаты собственным CA. Если mTLS control
  plane обязателен, а цепочки нет, сервер, которому пришлось бы вернуться к встроенному CA, отказывается запускаться:
  задайте цепочку или дайте серверу собственный CA через `certificateAuthorityCertificate` и
  `certificateAuthorityPrivateKey`.
- **Клиент Java** (`MockServerClient`, правило и расширение JUnit, слушатель Spring) доверяет для сертификата сервера
  только цепочке. Если этот сертификат подписан CA сервера по умолчанию, добавьте этот CA в цепочку клиента, иначе
  рукопожатие завершится ошибкой. Там, где сервер читает ту же цепочку (правило и расширение JUnit, слушатель Spring,
  `ClientAndServer`), сервер отвергает цепочку со встроенным CA: дайте ему собственный CA и поместите в цепочку его.

Без mTLS control plane ничего не меняется ([Аутентификация control plane](control-plane-auth.md),
[HTTPS и TLS](tls.md)).

### mTLS никогда не доверяет встроенному удостоверяющему центру

При включённом mTLS (`tlsMutualAuthenticationRequired=true` или заданном `tlsMutualAuthenticationCertificateChain`)
сервер раньше принимал клиентские сертификаты, подписанные его собственным CA. По умолчанию это встроенный CA, чей
закрытый ключ общедоступен, так что любой мог создать сертификат, который сервер принимал. Теперь для клиентских
сертификатов ему не доверяют никогда:

| Настройка | Теперь |
| --- | --- |
| mTLS включён, цепочки нет, CA по умолчанию | сервер отказывается запускаться; `PUT /mockserver/configuration` отвечает `400` с названием исправления |
| цепочка со встроенным CA | то же |
| цепочка без него, CA по умолчанию | сервер запускается и доверяет только цепочке, поэтому сертификат, подписанный CA по умолчанию, такой как тот, что `MockServerClient` предъявляет по умолчанию, отвергается |

Исправить можно тремя способами: дать серверу собственный CA (`certificateAuthorityCertificate`,
`certificateAuthorityPrivateKey`) и подписывать им клиентские сертификаты; задать
`dynamicallyCreateCertificateAuthorityCertificate=true`, чтобы сервер создал свой; или задать
`tlsMutualAuthenticationCertificateChain` как CA, который подписывает ваши клиентские сертификаты. Только для
одноразового локального теста `tlsMutualAuthenticationAllowBundledCa=true`, задаваемый лишь при запуске, возвращает
прежнее доверие, а сервер записывает предупреждение каждый раз, когда встроенный CA становится доверенным: при запуске,
при изменении конфигурации и при каждой пересборке контекста TLS ([HTTPS и TLS](tls.md)).

## Бинарное проксирование

### Одно исходящее соединение на клиентское соединение

Проксирование бинарного (не HTTP) протокола открывало новое исходящее соединение на каждое сообщение. Теперь клиентскому
соединению достаётся одно исходящее на всю его жизнь: всё, что отправляет клиент, пишется в него, всё, что присылает
вышестоящий, передаётся по мере поступления, а закрытие клиентского соединения закрывает и исходящее. Клиента, чей
вышестоящий сервер никогда не отвечает, больше не обрывают через `maxFutureTimeout`.

Через вышестоящий прокси это соединение — туннель: SOCKS5 через `forwardSocksProxy` или `CONNECT` через
`forwardHttpsProxy` или `forwardHttpProxy`, с `forwardProxyAuthenticationUsername` и `forwardProxyAuthenticationPassword`,
если они заданы. MockServer 8 отправлял сырые байты в `forwardHttpProxy`, как будто это целевой сервер. Многие прокси
отвергают `CONNECT` на порты, кроме 443; перечислите такие цели в `noProxyHosts`. Отвергнутый `CONNECT` закрывает
клиентское соединение с одним предупреждением, называющим прокси, настройку и статус.

Клиент, который посреди соединения переключается на TLS, например PostgreSQL с `sslmode=require`, получает исходящее
соединение, обновлённое на том же соединении, так что такая база данных проксируется от начала до конца. Привязка
канала SCRAM требует `channelBinding=disable` в клиенте или собственного сертификата базы данных на сервере.

`forwardBinaryRequestsWithoutWaitingForResponse` удалён, и ничто не возвращает пересылку по сообщениям. Всё ещё заданное
значение игнорируется с одним предупреждением при запуске:

```text
MockServer configuration environment variable [MOCKSERVER_FORWARD_BINARY_REQUESTS_WITHOUT_WAITING_FOR_RESPONSE] was removed in 9.0.0 and is ignored: a proxied binary connection is always relayed
```

В коде Java удалите вызовы методов `forwardBinaryRequestsWithoutWaitingForResponse` в `ConfigurationProperties` и
`Configuration`, обе перегрузки `NettyHttpClient.sendRequest(BinaryMessage, ...)` и ссылки на
`MockServerBinaryClientCodec` и его кодировщик и декодировщик. См. также
[Бинарные ожидания отвечают на проксируемых соединениях](#бинарные-ожидания-отвечают-на-проксируемых-соединениях).

## Файлы инициализации

### Повторяющийся id сохраняет последнюю запись

Загрузка файла `initializationJsonPath`, при запуске или при перезагрузке `--watch`, сохраняла первое ожидание для
каждого повторяющегося `id` и игнорировала последующие, хотя `PUT /mockserver/expectation`, который по очереди
обновляет-или-вставляет каждую запись, всегда сохранял последнюю. Теперь и загрузка файла сохраняет последнюю, на месте
первой, как это сделало бы обновление на месте; файл, загруженный позже, по-прежнему заменяет ожидание более раннего
файла с тем же id.

`mock-server lint` и WARN, записываемый при загрузке файла, сообщают о каждой замещённой записи как `DUPLICATE_ID`,
указывая, заменила ли её более поздняя запись того же файла или более поздний файл:

```text
expectations.json [0] any method /dup
  WARNING DUPLICATE_ID: is replaced by a later entry in the same file with the same id (any method /dup); loading a file keeps only the last entry for each id
  see expectations.json [1] any method /dup
checked 1 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

Файлу, который полагался на выдачу первой записи, нужно сделать id уникальными или переставить эту запись на последнее
место. Недопустимые записи в тех же файлах пропускаются, а не прерывают загрузку ([statusCode вне диапазона 100–999
отвергается](#statuscode-вне-диапазона-100999-отвергается)).

## Проверка и журналы

### Проверка, совпавшая слишком часто, говорит «found»

Когда верхняя граница проверки превышена (`never()`, `exactly(n)`, `atMost(n)`, `between(m, n)`,
`verifyZeroInteractions()`), ошибка читается так:

```text
Request found 1 time but should have been found at most 0 times, expected:<...> but was:<...>
```

MockServer 8 начинал такое сообщение с `Request not found`, как и при слишком малом числе совпадений. Проверка ответа
читается так же, `Response found ...`. Ошибки при слишком малом числе совпадений по-прежнему начинаются с
`Request not found` или `Response not found`.

<!-- example-setup
curl -s "http://localhost:1080/inventory/over-count"
-->

```bash status=406
curl -i -X PUT "http://localhost:1080/mockserver/verify" -d '{
  "httpRequest": { "path": "/inventory/over-count" },
  "times": { "atMost": 0 }
}'
```

Обновите проверки точного текста или проверяйте «found» и счётчики.

### Проверка тела ответа применяет свой сопоставитель

Проверка ответа по телу (`httpResponse` в `PUT /mockserver/verify`, `httpResponses` в `verifySequence` или
`verify(..., response()..., ...)`) с сопоставителем regex, JSON path, схемы JSON, XPath, схемы XML, формы, multipart,
fuzzy, GraphQL, JSON-RPC, WASM или `allOf`, либо с `matchType` или `not` теперь применяет сопоставитель. MockServer 8
игнорировал его и пропускал проверку, пока у какого-либо записанного ответа было тело-объект JSON. Проверка, которая
начинает падать, проходила случайно: исправьте сопоставитель или код. В Java эти сопоставители задаются в
`response().withBodyMatching(...)`.

### Проверка OpenAPI считает только названную операцию

`verify` со `specUrlOrPayload` и `operationId` игнорировал спецификацию и считал все записанные запросы, поэтому мог
проходить, когда не должен. Теперь он считает только запросы к этой операции. `verifySequence` это не затронуло.

### Проверка AsyncAPI принимает счётчики внутри count

`PUT /mockserver/asyncapi/verify` (в клиенте Java — `verifyAsyncMessage`) отвечает `400` на `atLeast`, `atMost` или
`exactly` на верхнем уровне и на любое неизвестное поле, тогда как раньше проверял наличие хотя бы одного сообщения:

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/asyncapi/verify" -d '{ "channel": "orders", "atMost": 0 }'
```

Поместите счётчики в `count`:

```json
{ "channel": "orders", "count": { "atMost": 0 } }
```

### LOG_ENTRIES пишут каждое тело один раз

Запись, полученная с `format=LOG_ENTRIES`, писала свой запрос трижды: в `httpRequest`, в `arguments` и в
отрисованном `message`. Теперь полный запрос и ответ появляются только в `httpRequest` (или `httpRequests`) и
`httpResponse`. Там, где `arguments` и `message` ссылаются на тот же запрос или ответ, они показывают его метод и путь
(`"POST /orders"`) или статус (`"201"`), как их пишет в консоль `compactLogFormat`; аргумент, который является другим
запросом, например тем, с которым сравнивали, по-прежнему пишется полностью. Инструменты MCP `retrieve_logs` и
`raw_retrieve` делают то же. Читайте тела из `httpRequest` и `httpResponse`.

### У спанов трассировки GenAI новые названия операций

Следуя соглашениям OpenTelemetry GenAI, спаны, не являющиеся завершениями чата, больше не называются все `chat`: вызовы
Gemini — `generate_content`; устаревшие завершения, завершения fill-in-the-middle и Ollama `/api/generate`, а также
пересылаемые вызовы Bedrock `InvokeModel` к моделям со строковым промптом — `text_completion`. Спаны эмбеддингов и
rerank называются `embeddings <model>` и `rerank <model>`. Метрики токенов и стоимости помечены провайдером и моделью и не
меняются. Запрос, дашборд или оповещение, которые выбирают по `gen_ai.operation.name == "chat"` или префиксу `chat`, либо
выбирают спаны эмбеддингов и rerank по имени, требуют новых имён ([Наблюдаемость](observability.md)).

## Клиенты

**Java.** Помимо [цепочки mTLS control plane](#mtls-control-plane-доверяет-только-настроенной-цепочке),
[удалённых API бинарной пересылки](#одно-исходящее-соединение-на-клиентское-соединение),
[`500` при внутренних сбоях](#внутренний-сбой-отвечает-500-а-не-400),
[счётчиков AsyncAPI](#проверка-asyncapi-принимает-счётчики-внутри-count) и
[формулировки при превышении числа](#проверка-совпавшая-слишком-часто-говорит-found), описанных выше:
`NottableString.withStyle`, `withSchemaType` и `Parameter.withStyle` возвращают новый экземпляр, а не меняют `this`,
поэтому используйте возвращённое значение.

### У mockserver-client/llm нет экспорта по умолчанию

Типы глубокого импорта клиента Node `mockserver-client/llm` описывают простой объект с именованными экспортами, каким
JavaScript был всегда. Всё, что импортируется из самого `mockserver-client`, проходит проверку типов как прежде.

- Импорт по умолчанию без `esModuleInterop` или `allowSyntheticDefaultImports` больше не компилируется: используйте
  `import llm = require('mockserver-client/llm')`, `import * as llm from 'mockserver-client/llm'`,
  `import { llm } from 'mockserver-client'` или включите `esModuleInterop`.
- Чтение `.default` модуля — ошибка компиляции: уберите его.
- Именованные импорты, `import * as` и `require` в JavaScript с проверкой типов работают.
- Ваше собственное значение с именем импортированного типа построителя (`Provider`, `Role` или один из десяти
  построителей) теперь даёт ошибку `TS2440`, а не молча затеняет его: используйте импортированное значение или
  переименуйте импорт (`import { Provider as ProviderName }`).
- Расширение (augmentation) `mockserver-client/llm` по-прежнему компилируется, но достаёт меньше: члены, добавленные в
  интерфейс построителя или в `Llm`, не видны на фабриках, построителях и объекте, который экспортирует этот путь.
  Расширяйте `mockserver-client` или новый `mockserver-client/llmTypes`, где теперь живут типы построителей;
  `TurnBuilder` объявлен вместе с другими конструкторами построителей.

### У пакетов Node есть карта exports

`mockserver-client` и `mockserver-node` объявляют карту `exports`, так что подключение пути, которого в ней нет (файл
`.d.ts`, всё в `test/`, `tasks/mockServer.js` лаунчера), завершается ошибкой `ERR_PACKAGE_PATH_NOT_EXPORTED`. Взамен
модуль ES может импортировать глубокий путь, такой как `mockserver-client/llm`, без `.js`, что раньше завершалось
ошибкой `ERR_MODULE_NOT_FOUND`.

Карта клиента называет пакет и каждый модуль, с `.js` и без: `index`, `llm`, `setupMockServer`, `mockServerClient`,
`mcpMockBuilder`, `a2aMockBuilder`, `sendRequest`, `webSocketClient` и только типовые `llmTypes` и `mockServer`. Карта
лаунчера называет `index`, `downloadJar` и `downloadBinary`. Обе называют `package.json`: разрешайте
`<package>/package.json`, когда нужен файл по его месту на диске.

### Записанные запросы типизированы как запросы

`retrieveRecordedRequests` и `retrieveRecordedRequestsById` были типизированы как `Promise<HttpResponse[]>`, хотя
возвращают запросы, так что для чтения `path` требовалось приведение типа. Теперь это `Promise<RequestDefinition[]>`,
поскольку фильтр DNS или бинарный возвращает запросы DNS или бинарные сообщения. Код, объявляющий `HttpResponse[]` или
читающий `.headers`, `.body` либо `.cookies` напрямую, сначала сужает каждый результат:

```typescript
if ('path' in request) {
  console.log(request.headers);
}
```

### Каждое публичное перечисление Rust — non_exhaustive

`match`, перечисляющий каждый вариант публичного перечисления крейта Rust, больше не компилируется; добавьте ветку с
подстановкой:

```rust
match metric {
    LoadThresholdMetric::CheckFailureRate => ...,
    _ => ...,
}
```

В `LoadThresholdMetric` появился `CheckFailureRate`, который сервер отправляет для порога `CHECK_FAILURE_RATE`.
Перечисления, которые отправляет сервер (`ResponseMode`, `BinaryUpstream`, `CrossProtocolTrigger` и перечисления `Load*`),
получили `Unknown`: значение, которое отправляет более новый сервер, читается как `Unknown`, а не проваливает весь ответ.
`Unknown` нельзя отправить обратно; его сериализация или отправка ожидания либо сценария нагрузки с ним — ошибка, и
на сервер ничего не попадает. `upsert_raw` отправляет JSON сервера обратно без изменений.

Код, который строит `Delay` или `HttpTemplate` литералом структуры, а не конструкторами и построителями, нуждается в
добавленных полях: `distribution`, `template` и `template_type` у `Delay`; `delay`, `primary`, `response_override` и
`response_modifier` у `HttpTemplate`.

### Модули Go переехали на /v9

Следуя правилу Go для основных версий, путь модуля клиента Go и путь модуля Testcontainers для Go с 9.0.0 заканчиваются
на `/v9`. Измените импорты и получите новую основную версию:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9
```

### Переопределения пересылки в Python

В `HttpOverrideForwardedRequest` `http_request` и `http_response` — устаревшие псевдонимы `request_override` и
`response_override`; раньше они вызывали `TypeError`. Используйте новые имена.

## Control plane в браузере и настройки, фиксируемые при запуске

MockServer 9.1.0 и 9.2.0 закрыли способы, которыми веб-страница или любой, кому позволено менять конфигурацию, могли
ослабить работающий сервер.

### Вызывать control plane могут только доверенные веб-страницы

С MockServer 7.0.0 по 9.0.0 control plane (каждый путь `/mockserver/...`), живой журнал дашборда и WebSocket обратных
вызовов отвечали любой веб-странице, так что любой сайт, открытый в вашем браузере, мог прочитать записанный трафик с
сервера на вашей машине или изменить его. Теперь решает `controlPlaneCorsAllowOrigin`, каким страницам они отвечают.
Если он пуст, по умолчанию, они отвечают:

- страницам на `localhost`, `127.0.0.1` или `[::1]`, на любом порту, по HTTP или HTTPS;
- страницам, которые отдаёт сам сервер, например дашборду, на том же хосте и порту, когда вы обращаетесь к серверу по
  `localhost`, IP-адресу, односложному имени вроде сервиса Compose (`inventory`), имени сервиса Kubernetes,
  оканчивающемуся на `.svc` или `.svc.cluster.local`, или имени, оканчивающемуся на `.internal` (`host.docker.internal`,
  внутреннее имя экземпляра EC2).

```mermaid
flowchart TD
    accTitle: Какие веб-страницы могут вызывать control plane
    R[Запрос браузера с заголовком Origin] --> L{Origin на localhost, 127.0.0.1 или ::1?}
    L -->|да| OK[Получает ответ]
    L -->|нет| S{Отдан самим сервером по безопасному имени?}
    S -->|да| OK
    S -->|нет| A{Указан в controlPlaneCorsAllowOrigin, или его имя оканчивается на controlPlaneTrustedHostSuffixes?}
    A -->|да| OK
    A -->|нет| F[403 Forbidden]
```

Имена ограничены, чтобы остановить перепривязку DNS (DNS rebinding), когда враждебный сайт направляет своё имя на сервер,
чтобы его страница выглядела как отданная сервером: страница на `http://evil.example.com:1080`, отправленная с
`Host: evil.example.com:1080`, отвергается. Страница, которую сервер отдаёт по любому другому имени, например
`https://mocks.example.com`, считается доверенной, только если её origin есть в `controlPlaneCorsAllowOrigin` или её имя
оканчивается суффиксом из `controlPlaneTrustedHostSuffixes` (`corp.example` — для кластера с собственным доменом), даже
если `controlPlaneCorsAllowOrigin` перечисляет другие origin. Перечисляйте только имена, которые публичный DNS не может
разрешить, или включите аутентификацию control plane; тот, кто управляет вашим разрешением имён (враждебная сеть Wi-Fi,
подменяющий узел в сети, DNS кластера), всё равно может перепривязать любое имя, кроме IP-адреса или `localhost`.

Любая другая страница отвергается с `403`, каким бы ни был метод, до обработки запроса и до того, как на него сможет
ответить ожидание; так же отвергается `Origin: null` — из изолированного фрейма или локального файла. Это относится к
каждому пути `/mockserver/...`, устаревшему пути вроде `/reset` или `/expectation` с методом, который API там обслуживает,
пути проверки живости, а также WebSocket дашборда и обратных вызовов. Предварительный запрос (preflight) не получает
заголовков CORS. Клиенты, не являющиеся браузерами, — `curl` и клиентские библиотеки — не отправляют `Origin` и не
затронуты:

```bash status=403
curl -i -X PUT "http://localhost:1080/mockserver/status" -H 'Origin: http://evil.example.com'
```

`controlPlaneCorsAllowOrigin` и `controlPlaneTrustedHostSuffixes` читаются только при запуске; `PUT
/mockserver/configuration` игнорирует их с предупреждением. Задайте origin или список через запятую:

```sh
-Dmockserver.controlPlaneCorsAllowOrigin=https://app.example.com
# или, в Docker
-e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN=https://app.example.com
```

Это нужно тем, чья страница на другом хосте вызывает API (фронтенд на `https://app.example.com`, браузерный тест, который
отдаёт хост CI); тем, кто открывает дашборд на другом хосте, через прокси или ingress, переписывающий `Host`, или по
имени с точкой, которое не `.svc`, `.svc.cluster.local` или `.internal`; тем, кто задал `corsAllowOrigin`, чтобы страница
могла вызывать API; и тем, кто запускает клиент Java старше 9.1.0 за прокси, переписывающим `Host`, поскольку такие
клиенты отправляют на своих WebSocket обратных вызовов и точек останова `Origin`, построенный из адреса, к которому они
подключаются (обновите клиент или перечислите этот адрес, например `http://mocks-proxy:1080`).

`corsAllowOrigin` больше не применяется к control plane. Он и `enableCORSForAllResponses` по-прежнему применяются к
подставным и проксируемым ответам, со следующими отличиями:

- предварительный запрос на запрос, который обслуживает control plane (устаревший путь вроде `/reset` или `/graphql`
  считается, только если метод — тот, что API там обслуживает, для большинства `PUT`), получает ответ по
  `controlPlaneCorsAllowOrigin`, а не от ожидания `OPTIONS` или `corsAllowOrigin`;
- ожидание `respondBeforeBody` больше не отвечает на запрос, который обслуживает control plane;
- браузерный запрос со страницы, которую `controlPlaneCorsAllowOrigin` не разрешает, получает `403`, даже там, где ответил
  бы мок, для: `GET` или `DELETE` на `/loadScenario/start` или `/loadScenario/stop`; `PUT /pact`; `GET` или `DELETE` на
  более глубоком пути под `/loadScenario/<name>/`, кроме `GET /loadScenario/<name>/report`; `GET`, `PUT` или `DELETE` под
  `/chaosExperiment/profiles/<name>/`; `POST` под `/chaosExperiment/apply/<name>/`; и любого метода на пути `/mockserver`
  или `/_mockserver_`, который не является маршрутом;
- неподошедший предварительный запрос для другого метода на устаревшем пути, например `POST /graphql` к подставному API
  GraphQL, разрешает в `Access-Control-Allow-Methods` только запрошенный метод;
- предварительные запросы для подставных путей больше не несут случайный заголовок `deprecated`.

Тот же выпуск заставляет WebSocket обратных вызовов требовать аутентификацию control plane, когда она включена, как это
уже делал дашборд. Клиенты Java, Node, Python, Go, Rust и .NET начиная с 9.1.0 отправляют на нём свой bearer-токен, а при
mTLS — и клиентский сертификат, так что обновляйте их вместе с сервером. Браузер не может отправить токен, поэтому
браузерной сборке клиента Node и дашборду нужен mTLS для обратных вызовов и точек останова, когда включена
аутентификация JWT или OIDC. Второе соединение, регистрирующее уже занятый id клиента, тут же перехватывает его у того
же аутентифицированного вызывающего, а у любого другого — только когда старое соединение перестало отвечать на пинги в
течение 2 секунд; пока оно отвечает, новичок получает `403` (другой вызывающий) или `409` ([CORS](cors.md)).

### Настройки, фиксируемые при запуске

До MockServer 9.1.0 `PUT /mockserver/configuration` (или `updateConfiguration` клиента) мог менять их на работающем
сервере, так что любой, кому позволено менять конфигурацию, мог его ослабить. В 9.2.0 они читаются только при запуске.
`PUT`, задающий другое значение, по-прежнему получает ответ, но значение игнорируется, записывается предупреждение
(никогда не показывающее секрет), а `GET /mockserver/configuration` сообщает действующее значение; `PUT`, отправляющий
уже действующее значение, например возвращающий всю конфигурацию, ничего не записывает. Задавайте их до запуска сервера,
переменными окружения или свойствами `-Dmockserver.`:

| Настройки | Что могло сделать изменение во время работы |
| --- | --- |
| `forwardProxyBlockPrivateNetworks` (как уже `forwardProxyAllowedHosts` и `forwardProxyDeniedHosts`) | отключить блокировку, не пускающую пересылки, прокси, повторы и вебхуки на loopback, частные адреса и адреса метаданных облака |
| `auditLogFile`, `persistedExpectationsPath`, `persistedRecordedExpectationsPath`, `persistedRecordedRequestsPath`, `memoryUsageCsvDirectory`, `directoryToSaveDynamicSSLCertificate` и `grpcProtocPath` (запускаемый им `protoc`) | отправить журнал аудита или сгенерированные сертификаты и их закрытые ключи в другое место; направить импорт `format=recording` на другой файл. Большинство и так читались при запуске, так что для них меняется лишь сообщаемое значение |
| mTLS control plane (`controlPlaneTLSMutualAuthenticationRequired`, `controlPlaneTLSMutualAuthenticationCAChain`), JWT (`controlPlaneJWTAuthenticationRequired`, `…JWKSource`, `…ExpectedAudience`, `…MatchingClaims`, `…RequiredClaims`), OIDC (`controlPlaneOidcAuthenticationRequired`, `controlPlaneOidcIssuer`, `…JwksUri`, `…Audience`, `…RequiredScopes`, `…ScopeClaim`), `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`, `controlPlaneAuditEnabled`, `dashboardAnalyticsEndpoint` (как уже `controlPlaneBasicAuthentication*`) | отключить аутентификацию, довериться другому ключу или провайдеру удостоверения, выдать роль, прекратить аудит перед изменениями или отправлять события каждого зрителя дашборда в другое место. Представление Audit Trail дашборда показывает, включён ли аудит, а не переключает его; `controlPlaneAuditReads` и `controlPlaneAuditMaxEntries` по-прежнему меняются во время работы |
| `noProxyHosts` | направить пересылаемый трафик в обход вышестоящего прокси, на который вы полагаетесь для журналирования или проверок утечки данных |
| `clusterVerifyFanInPeers`, `clusterFanInPeerAuthToken` | добавить свой узел к fan-in-пирам и собрать токен, который может писать на каждый узел |

Например:

```sh
-e MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS=true
-e MOCKSERVER_AUDIT_LOG_FILE=/var/log/mock-server/audit.ndjson
-e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true
-e MOCKSERVER_NO_PROXY_HOSTS="*.internal.corp,localhost"
-e MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS=http://mocks-1:1080,http://mocks-2:1080
```

### Новый конечный адрес LLM сбрасывает ключ

`llmBaseUrl` по-прежнему можно менять во время работы, но до 9.1.0 ранее заданный ключ тогда уходил на новый адрес, так
что любой, кому позволено менять конфигурацию, мог собрать его собственным сервером. `PUT`, который меняет, куда
стандартный бэкенд LLM отправляет запросы (другой `llmBaseUrl` либо другой `llmProvider` при пустом `llmBaseUrl`), без
`llmApiKey` очищает ключ и записывает предупреждение; `***REDACTED***`, который возвращает `GET`, ключом не считается. В
`llmBackendsConfig` бэкенд, у которого `baseUrl` или `provider` меняется, а ключ остаётся замаскированным, не
применяется. Отправляйте оба вместе:

```sh
curl -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"llmBaseUrl": "https://gateway.example.com", "llmApiKey": "sk-..."}'
```

### Вход SASL и брокеры Kafka фиксируются при запуске

До 9.1.0 `PUT /mockserver/asyncapi` мог нести собственный вход SASL в `brokerConfig.kafkaSecurity.saslJaasConfig`.
Конфигурация JAAS называет класс Java, который клиент Kafka должен загрузить, так что любой, кто мог обратиться к API,
выбирал код для запуска в сервере. Это поле и любое поле `kafkaSecurity`, которого сервер не знает, отвергается с `400`;
вход задаётся как `asyncKafkaSaslJaasConfig` при запуске, а `PUT /mockserver/configuration` игнорирует его с
предупреждением.

Поскольку вход хранит сервер, он уходит только к брокерам, которых выбрали вы: запрос `SASL_PLAINTEXT` или `SASL_SSL`
либо опускает `kafkaBootstrapServers`, либо называет те же брокеры, что `asyncKafkaBootstrapServers`, в любом порядке; в
остальных случаях, а также когда `asyncKafkaBootstrapServers` не задан, он получает `400`, и ничего не отправляется.
`asyncKafkaBootstrapServers` тоже задаётся только при запуске. Запросы `PLAINTEXT` и `SSL` по-прежнему могут называть
любого брокера. Задайте оба до запуска сервера и оставьте `securityProtocol` и `saslMechanism` в запросе:

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9093 \
-e MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="user" password="pass";'
```

### Хранилища TLS для Kafka и MQTT задаются при запуске

До 9.2.0 `PUT /mockserver/asyncapi` мог называть хранилище ключей и хранилище доверия клиентов Kafka и MQTT
(`kafkaSecurity.sslKeystoreLocation` и подобные, `mqttSecurity.sslProperties`), так что любой, кто мог обратиться к API,
заставлял сервер читать любой файл формата keystore, доступный ему. Теперь эти поля отклоняются с `400`; хранилища —
это свойства `asyncKafkaSsl*` и `asyncMqttSsl*`, задаваемые при запуске ([Kafka](configuration.md),
[MQTT](configuration.md)), а `PUT /mockserver/configuration` игнорирует их с предупреждением.

Раз сертификат держит сервер, он уходит только на выбранные вами брокеры: пока хранилище задано, запрос Kafka `SSL`
опускает `kafkaBootstrapServers` или называет те же брокеры, что и `asyncKafkaBootstrapServers`, а запрос MQTT с URL,
не являющимся `tcp://` или `ws://`, опускает `mqttBrokerUrl` или повторяет `asyncMqttBrokerUrl`, который при этом тоже
фиксируется при запуске; иначе он получает `400`. Запросы без хранилищ не меняются.

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9094 \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION=/certs/kafka-trust.jks \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD=changeit
```

### Параметры классов шаблонов задаются при запуске

В 9.2.0 `velocityDisallowClassLoading`, `javascriptAllowedClasses` и `javascriptDisallowedClasses` ещё можно было менять через `PUT /mockserver/configuration` (или `updateConfiguration` клиента), если не был задан `forwardCredentialHeadersByHost`. В 9.3.0 они всегда читаются только при запуске: `PUT` с другим значением получает ответ, но значение игнорируется, пишется предупреждение, а `GET /mockserver/configuration` показывает действующее значение. Задавайте их переменными окружения или свойствами `-Dmockserver.`; значение при запуске работает как раньше.

```sh
-e MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES=java.lang.Runtime
```

### Запись через retrieve требует роли MUTATE

`retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=<upstream>` меняет, куда пересылаются неподошедшие запросы, но
авторизация считала его чтением. При `controlPlaneAuthorizationEnabled` субъект только с `READ` получает `403`, когда
отправляет `forwardUnmatchedTo`, как и с `extractBodiesLargerThan`; ему нужна `MUTATE`. Без параметра или без
авторизации control plane ничего не меняется ([Аутентификация control plane](control-plane-auth.md)).

### WAR применяют взаимный TLS

WAR-архивы MockServer (`mockserver-war`, `mockserver-proxy-war`) игнорировали `tlsMutualAuthenticationRequired`, а теперь
отвечают `426 Upgrade Required` по обычному HTTP и `401` по HTTPS без клиентского сертификата, проверенного контейнером
сервлетов. Этот сервер — не WAR ([Запуск сервера](running.md)); на его собственном слушателе настройка применяется так,
как сказано в разделе [mTLS никогда не доверяет встроенному удостоверяющему центру](#mtls-никогда-не-доверяет-встроенному-удостоверяющему-центру).

## Тихие изменения, которые стоит проверить

Ни одно из них не помечено `BREAKING`, но каждое меняет поведение неизменённой настройки.

### Структура образа и память

- **Нет jar.** Образы MockServer делят свой jar на `/mockserver.jar` и `/mockserver-deps.jar`, что важно, если вы
  переопределяете `ENTRYPOINT` или копируете jar. В этом образе jar нет: его точка входа — статический бинарный файл
  `/mock-server`, принимающий те же аргументы ([Установка](installation.md)), а скопированный наружу, он работает сам по
  себе ([Установка](installation.md)).
- **Меньший предел кучи, другие значения журнала по умолчанию.** Образы MockServer ограничивают кучу 45% предела памяти
  контейнера, вместо 75%, при наименьшем поддерживаемом пределе 512 МиБ (768 МиБ для `-clustered`). `maxLogEntries` по
  умолчанию вычисляется из кучи ниже своего предела 250 000, поэтому его значение по умолчанию сместилось: ниже в малых
  контейнерах, выше в больших. В этом сервере кучи нет; он вычисляет те же значения по умолчанию из предела контейнера, а
  его память растёт вместе с хранимыми записями. Задайте `MOCKSERVER_MAX_LOG_ENTRIES` по тому, что позволяет предел
  ([Эксплуатация](operations.md)).

| Предел памяти контейнера | `maxLogEntries` по умолчанию в MockServer 8 | По умолчанию в 9.x |
| --- | --- | --- |
| 512 МиБ | не более примерно 45 000, за вычетом кучи, занятой при запуске | 27 136 |
| 1 ГиБ | не более примерно 92 500, за вычетом кучи, занятой при запуске | 56 576 |
| 2 ГиБ | 100 000 (жёсткий предел) | 115 456 |
| 4 ГиБ | 100 000 (жёсткий предел) | 233 472 |

- **Журнал событий ограничен и по размеру.** `maxEventLogSizeInBytes` по умолчанию равен одной двадцатой бюджета кучи (одной
  двенадцатой на `DEBUG` и `TRACE`); `0` ограничивает только по количеству. Значение, которое вы задавали раньше, теперь
  действует и может хранить меньше записей. Этот сервер выводит его, как и прочие значения по умолчанию, основанные на
  куче, из кучи, которая была бы у образа MockServer в том же контейнере.
- **ZGC.** Образы MockServer перешли с G1 на ZGC через `JAVA_TOOL_OPTIONS` (Helm `app.jvmOptions`). В этом сервере нет
  ни JVM, ни сборщика мусора; флаг сборщика там сообщается при запуске и ничего не делает
  ([Конфигурация](configuration.md)). Стандартные образы работают на Java 26 и новее, где `-XX:+ZGenerational` — неизвестная опция, и JVM не запускается: уберите её из `app.jvmOptions` (этот сервер игнорирует её с тем же уведомлением, что и любой другой флаг JVM).

### Сетевое поведение

- **Имя сервиса в `Host` получает `502`.** При включённом `forwardProxyBlockPrivateNetworks` неподошедший запрос, у
  которого `Host` называет сервер именем, которое тот не считает своим (имя сервиса Compose или Kubernetes), получает
  `502 Bad Gateway`, а не `404`, потому что имя разрешается в частный адрес. Добавьте имя в `noProxyHosts` или задайте
  `attemptToProxyIfNoMatchingExpectation=false`, если сервер не прокси.
- **`localBoundIP` привязывает и порты UDP.** Порты DNS и HTTP/3 теперь слушают только на этом адресе, а раньше слушали
  на каждом. Отправляйте запросы DNS и HTTP/3 на него или оставьте `localBoundIP` незаданным.
- **Пределы размера запросов HTTP/1.1.** `maxInitialLineLength` (64 КБ) и `maxHeaderSize` (256 КБ) были не ограничены.
  Более длинная строка запроса получает `414`, более крупные заголовки — `431`, а любой другой нечитаемый запрос
  (недопустимый заголовок, неверный размер чанка) — `400`, и соединение закрывается; MockServer 8 записывал `ERROR` и
  отвечал по тому, что успел прочитать. Задайте любое из них равным `2147483647`, чтобы снять предел.

```bash status=414
curl -i "http://localhost:1080/$(printf '%070000d' 0)"
```

- **Простаивающие и зависшие соединения закрываются.** Простаивающее клиентское соединение закрывается через 5 минут
  (`inboundConnectionIdleTimeoutMillis`, `0` — никогда). Ответ, который никто не читает 1 минуту, завершается как
  неполный (`responseWriteStallTimeoutMillis`, `0` — отключить): соединение или туннель HTTP/1.1 закрывается, поток
  HTTP/2 или HTTP/3 сбрасывается, а остальные продолжают работу.
- **Управление потоком HTTP/2.** Клиент, чьё изменение `SETTINGS_INITIAL_WINDOW_SIZE` переполнило бы окно потока, после
  перехода MockServer на Netty 4.2.19 теряет всё соединение, закрытое с `FLOW_CONTROL_ERROR` (RFC 9113), а не только
  сброшенный поток. Этот сервер делает то же.
- **Части multipart с неправдоподобным типом.** После того же обновления MockServer читает часть-файл, объявленную как
  `Content-Type: text`, как `application/octet-stream`, так что сопоставитель `partContentTypes` для неё называет
  `application/octet-stream`. Этот сервер делает то же.

### Тесты, журналы и импорт

- **Правило и расширение JUnit по умолчанию работают в режиме dev**: 1000 записей журнала и 1000 ожиданий, не
  вычисляемых из кучи. Поднимите пределы или задайте `mockserver.devMode=false` ради более глубокой истории. Лаунчер
  передаёт `mockserver.devMode` как и другие свойства `mockserver.*`; вне JVM `--dev` бинарного файла задаёт те же
  пределы.
- **Идентификаторы при импорте следуют запросу.** Импорты HAR и Postman (не OpenAPI) выводят `id` ожидания из запроса,
  которому оно соответствует (`har-2b8b3c539704`), а не из его позиции (`har-0`). Повторный импорт одного файла всегда
  обновлял его собственные ожидания; теперь другой файл не перезаписывает чужие на тех же позициях. Прежде чем
  повторно импортировать файл, впервые импортированный под MockServer 8, один раз очистите старые ожидания, иначе
  получите обе копии.
- **Нет внутренних заголовков `x-http2-*`.** `x-http2-scheme`, `x-http2-stream-id` и `x-http2-stream-weight` больше не
  просачиваются в записанные, сопоставляемые или пересылаемые сообщения; ожидание или проверка, называющие один из них,
  должны его убрать.
- **Брошенная загрузка пишет `INFO`.** Загрузка по HTTP/1.1 или HTTP/2, от которой клиент отказался на полпути,
  записывает одну запись `INFO`, а не `ERROR`, и ничего на `WARN` или `ERROR`: оповещение, привязанное к ним, перестаёт
  срабатывать.
- **Журнал событий немного отстаёт.** Запись может дойти до консоли, записи на диск или дашборда с задержкой до 10 мс, а
  запись на диск идёт пакетами: жёсткое убийство процесса может потерять до 8 КБ ещё не сброшенных записей.
- **Плагин Maven** проваливает сборку, если его сервер не запускается, а **лаунчеры клиентов для Windows** (которые
  запускают скачанный `mockserver.bat`) заключают свой путь и аргументы в кавычки для `cmd.exe`. Оба запускают Java
  MockServer, а не этот сервер ([Запуск сервера](running.md)).

## См. также

- [Журнал изменений](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md) MockServer: каждое
  изменение 9.x, ломающее или нет
- [`docs/divergences.md`](../../../divergences.md): каждое известное отличие от MockServer 9.4.0 с причиной
- [Сравнение с MockServer](comparison.md): что переход даёт и чего стоит
- [Обновление](upgrading.md): собственные выпуски этого сервера
