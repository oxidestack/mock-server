# Устранение неполадок

<!-- languages:begin -->
[English](../../../guide/troubleshooting.md) · **Русский** · [中文](../../zh/guide/troubleshooting.md) · [Español](../../es/guide/troubleshooting.md)
<!-- languages:end -->
<!-- translation of docs/guide/troubleshooting.md: a46feeb320bd -->

Что-то не так, а какая страница это объясняет, вы пока не знаете. Найдите симптом, сделайте первый указанный шаг и
перейдите по ссылке за решением. В примерах используется сервис инвентаря из раздела
[Начало работы](../../../guide/getting-started.md): ожидание для `GET /inventory/42` на сервере `localhost:1080`.

## Найдите симптом

| Симптом | Первый шаг |
| --- | --- |
| [Запрос получает 404](#запрос-получает-404) | прочитайте заголовок ответа `x-mockserver-closest-match-hint` |
| [Ответило не то ожидание](#ответило-не-то-ожидание) | найдите в журнале запись `EXPECTATION_MATCHED` |
| [Перенаправление получает 502](#перенаправление-получает-502) | прочитайте тело ответа `502` |
| [Не проходит рукопожатие TLS](#не-проходит-рукопожатие-tls) | прочитайте строку `WARN` сервера о рукопожатии |
| [Дашборд пуст](#дашборд-пуст) | получите журнал через API с того же хоста и порта |
| [Верификация не проходит](#верификация-не-проходит) | прочитайте `verification summary:` в конце сообщения об ошибке |
| [Мок LLM отвечает в неверном формате](#мок-llm-отвечает-в-неверном-формате) | проверьте `provider` и `completion.streaming` ожидания |
| [Сервер или контейнер не запускается](#сервер-или-контейнер-не-запускается) | `docker logs <container>` или последняя строка сервера |
| [Настройка как будто игнорируется](#настройка-как-будто-игнорируется) | поищите `unrecognised` в журнале запуска |
| [Шаблон завершается ошибкой](#шаблон-завершается-ошибкой) | прочитайте тело `500` с `x-mockserver-template-error: true` |
| [Спецификация OpenAPI не загружается](#спецификация-openapi-не-загружается) | прочитайте тело ответа или `WARN` со списком проблем |
| [Проверка работоспособности не проходит](#проверка-работоспособности-не-проходит) | сравните порт, который использует проверка, с портом сервера |
| [Память постоянно растёт](#память-постоянно-растёт) | сравните резидентную память с `maxLogEntries` |
| [`/mockserver/dashboard` отвечает 404](#mockserverdashboard-отвечает-404) | проверьте, как собран бинарный файл |
| [Class callback завершается ошибкой](#class-callback-завершается-ошибкой) | поищите строки о плагинах в stderr |
| [Перенаправление отвечает 508](#перенаправление-отвечает-508-loop-detected) | проверьте хост и порт перенаправления |
| [Java-тесты не могут запустить сервер](#java-тесты-не-могут-запустить-сервер) | прочитайте исключение launcher |

## Запрос получает 404

`404` значит, что ни одно активное ожидание не подошло. Объяснить причину могут три средства:

- **Сам ответ.** Если не отключён параметр [`closestMatchHintEnabled`](configuration.md), в ответе есть
  `x-mockserver-closest-match-hint`: он называет ближайшее ожидание и первое поле, которое не совпало.
- **`PUT /mockserver/debugMismatch`** сравнивает запрос с каждым активным ожиданием и сообщает для каждого, какие
  поля совпали.
- **`PUT /mockserver/explainUnmatched`** ранжирует ближайшие ожидания для запросов без совпадения, уже попавших в
  журнал, а с `"suggestFixes": true` предлагает наименьшее изменение, после которого одно из них совпадёт; дашборд
  умеет показать его предварительно и применить.

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "inventory-42", "httpRequest":
{"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body":
"{\"sku\":\"42\",\"inStock\":7}"}}'
-->

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

Полный список проверок — на странице [Устранение проблем с сопоставлением](troubleshooting-matching.md): активно ли
ещё ожидание, дошёл ли запрос, и обычные ловушки (завершающий слеш, метасимвол регулярного выражения в пути).

**404 без заголовка с подсказкой** может означать, что ожидание подошло, но его действие завершилось ошибкой при
построении ответа: class callback, которого не предоставляет ни один плагин, или шаблон, который падает при отключённом
[`templateFailureAsServerError`](configuration.md). Ошибка идёт по пути «нет совпадения», поэтому ответ — голый
`404`, а единственный след — запись журнала с `Exception:` (и `transforming template` для шаблона):

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' | grep -c 'Exception:' || true
```

## Ответило не то ожидание

Когда подходит несколько ожиданий, решает приоритет, затем порядок их создания
([Порядок сопоставления](creating-expectations.md)). Запись журнала `EXPECTATION_MATCHED` называет победившее;
запросите структурированные записи, чтобы увидеть `type` каждой:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES'
```

В текстовом журнале ищите `matched expectation`. Сравните `priority` этого ожидания и его место в
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` с тем ожиданием, которое вы имели в виду ([Отладка](debugging.md)).

## Перенаправление получает 502

Перенаправленный или проксируемый запрос, у которого сбоит upstream, получает `502 Bad Gateway`, а тело говорит,
почему:

| Тело начинается с | Что не удалось |
| --- | --- |
| `upstream host name could not be resolved`, `upstream refused the connection`, `connection to the upstream timed out`, `upstream address could not be reached`, `upstream proxy set by forwardHttpProxy could not be reached`, `upstream closed the pooled keep-alive connection` | соединение; что менять в каждом случае, сказано в разделе [Почему перенаправление не удалось](debugging.md) |
| сообщение о нехватке локальных портов или открытых файлов | обычно перенаправление, указывающее обратно на сам сервер ([`forwardLoopMaxHops`](configuration.md)) |
| `connection to the upstream could not be set up` | собственная конфигурация сервера, например [`forwardProxyPrivateKey`](configuration.md), не являющийся корректным PEM |
| `TLS with the upstream failed` | сертификат или TLS upstream ([группа доверенных исходящих сертификатов](configuration.md)) |
| `HTTP/2 error from the upstream` | HTTP/2 у upstream |
| `response from the upstream could not be decoded` | ответ upstream |

Пустое тело — это сбой, который сервер не смог классифицировать: задайте [`logLevel`](configuration.md) `TRACE`, чтобы
его увидеть. Если upstream не отказывает, а медлит, прочитайте `timing` записанных запроса и ответа
([Время перенаправления запроса](debugging.md), [Сетевая задержка](network-latency.md)).

## Не проходит рукопожатие TLS

Сервер записывает неудачное рукопожатие клиента на уровне `WARN`, один раз на адрес клиента (затем на `DEBUG`), с
причиной и вероятным источником проблемы, например клиентом, который не доверяет центру сертификации сервера. Задайте
`logLevel` `DEBUG`, чтобы видеть каждое. Таблица причин — на странице [HTTPS и TLS](tls.md): недоверенный центр
сертификации, пустое хранилище доверия в минимальном клиентском образе, несовпадение протоколов, истёкший
сертификат, проблема цепочки mTLS, `426 Upgrade Required`.

## Дашборд пуст

Дашборд читает тот же журнал и те же ожидания, что и API. Спросите API на том хосте и порту, на которые смотрит
дашборд:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
```

- **API тоже ничего не возвращает:** сервер был сброшен или очищен ([Очистка и сброс](clearing-and-resetting.md)),
  либо [`maxLogEntries`](configuration.md) настолько мал, что записи вытеснены.
- **API возвращает данные:** дашборд смотрит на другой сервер, либо фильтр в нём скрывает всё
  ([Дашборд](dashboard.md)).
- **`/mockserver/dashboard` отвечает 404:** см. [ниже](#mockserverdashboard-отвечает-404).

## Верификация не проходит

Неудачная верификация заканчивается блоком `verification summary:`, который показывает ближайшие записанные запросы и
каждое отличавшееся поле ([`detailedVerificationFailures`](configuration.md)). Сначала убедитесь, что запрос вообще
дошёл до сервера, с помощью `PUT /mockserver/retrieve?type=REQUESTS`. Если записи вытеснены, верификация с верхней
границей намеренно завершается неудачей и сообщает об этом
([`failVerificationOnEvictedLog`](configuration.md)).
API описан на странице [Верификация](verification.md).

## Мок LLM отвечает в неверном формате

Формат берётся из ожидания, а не из запроса: `httpLlmResponse.provider` выбирает формат API, а
`completion.streaming` выбирает между одним телом JSON и server-sent events.

- Без `provider` ответ — `400` с `{"error":"unsupported LLM provider: null", ...}`: добавьте его.
- При неверном `provider` в теле имена полей и оболочка другого API.
- При неверном `completion.streaming` клиент, ожидающий события, получает одно тело JSON, или наоборот.

Провайдеры и то, как потоковая передача меняет ответ, перечислены на странице
[Мокирование ответов LLM](llm-response-mocking.md).

## Сервер или контейнер не запускается

Образ собран `FROM scratch`: внутри нет ни оболочки, ни `curl`, а `docker exec -it <container> sh` не работает.
Начните с журнала:

```bash nocheck
docker logs inventory-mock
```

- **Порт хоста занят.** Docker отказывается запускать контейнер и сам об этом сообщает; `docker logs` пуст. Сервер,
  запущенный без проброса портов Docker, пишет в журнал `Exception while binding MockServer to port <port>` с
  `Address already in use` и останавливается; найдите другой процесс командой
  `lsof -nP -iTCP:<port> -sTCP:LISTEN`.
- **В контейнере отсутствует файл сертификата или ключа:** проверьте монтирование томов.
- **Порт не задан.** `mock-server run` нужен `-p`, `MOCKSERVER_SERVER_PORT`, `mockserver.serverPort` или файл
  свойств; образ задаёт `SERVER_PORT=1080`.
- **Именованный файл свойств не читается.** О файле, указанном в `mockserver.propertyFile` или
  `MOCKSERVER_PROPERTY_FILE`, сообщается при запуске; файл `mockserver.properties` по умолчанию читается, только если
  он существует.
- **Включены DNS или HTTP/3, и их UDP-порт занят.** Сервер останавливается с одной строкой, называющей порт и
  способы исправления ([порт DNS](configuration.md)).

## Настройка как будто игнорируется

Неизвестное свойство `mockserver.*` или переменная `MOCKSERVER_*` игнорируется, при запуске выводится один `WARN`:

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

Проверьте её форму (системное свойство, переменная окружения или ключ файла) на странице
[Конфигурация](configuration.md), а что сервер реально использует, посмотрите через `GET /mockserver/config` или
`mock-server --print-config` ([Что использует сервер](configuration.md)). Флаги JVM (`-Xmx`, `JAVA_TOOL_OPTIONS`)
получают собственное предупреждение, `JVM-only settings have no effect in mock-server: [...]`: память ограничена
лимитом контейнера и [`maxLogEntries`](configuration.md).

## Шаблон завершается ошибкой

Неудачный шаблон отвечает `500` с `x-mockserver-template-error: true` и ошибкой в теле простым текстом, со строкой и
столбцом, когда движок их сообщает; в журнале это `Exception: ... transforming template`. При отключённом
[`templateFailureAsServerError`](configuration.md) ответом вместо этого будет голый `404`
([выше](#запрос-получает-404)). Проверьте, какой движок использует ожидание, Velocity или Mustache, и его синтаксис.
Шаблоны JavaScript завершаются ошибкой, так как в сервере нет движка JavaScript. Оба движка описаны на странице
[Шаблоны ответов](response-templates.md).

## Спецификация OpenAPI не загружается

Спецификация, которую вообще нельзя прочитать (YAML или JSON, который не разбирается, путь или URL, до которого не
достучаться), отклоняется, а сообщения парсера становятся телом ответа. Та, что загружается с проблемами (нет
обязательного поля, `$ref`, который не разрешается), всё же создаёт свои ожидания и пишет `WARN`
(`loaded OpenAPI spec with problems that may stop parts of it working as expected`) со списком проблем.
Как спецификации превращаются в ожидания, объясняет страница [OpenAPI](openapi.md).

## Проверка работоспособности не проходит

`mock-server healthcheck` отправляет `PUT /mockserver/status` на `localhost` на первый порт из
`MOCKSERVER_SERVER_PORT`, иначе из `SERVER_PORT`, иначе 1080. Сервер, слушающий на другом порту, проверку не проходит:
задайте `SERVER_PORT` или `MOCKSERVER_SERVER_PORT` равным порту сервера. Проверка в Compose, Kubernetes и ECS показана
на странице [Установка](installation.md).

## Память постоянно растёт

Резидентная память растёт примерно на 4,6 КиБ на каждую хранимую запись журнала, пока не будет достигнут
[`maxLogEntries`](configuration.md); уменьшите
`MOCKSERVER_MAX_LOG_ENTRIES` ([Эксплуатация](operations.md), [Руководство по настройке памяти](configuration.md)).

## `/mockserver/dashboard` отвечает 404

Бинарный файл собран без дашборда. `make dashboard` (Node 22 и подмодуль `upstream/mockserver`) собирает его
в `dashboard/`, и следующая сборка его встроит; образ собирает его в отдельном этапе.

## Class callback завершается ошибкой

Сервер не загружает классы Java: имя класса callback ищется среди
[плагинов callback](../../../callback-plugins.md) из [`callbackPlugins`](configuration.md), зарегистрированных в
процессе, нативных или WASM. Образ не может загружать нативные плагины, а `.jar` в каталоге плагинов называется в
stderr и не загружается. [`initializationClass`](configuration.md) находится тем же способом.

## Перенаправление отвечает 508 Loop Detected

Перенаправление, хост и порт которого ведут обратно на сервер, где запрос снова подходит под то же перенаправление,
останавливается после [`forwardLoopMaxHops`](configuration.md) переходов (по умолчанию 10) ответом `508` с телом,
объясняющим причину:

```text
MockServer did not forward this request because it has already forwarded it 10 times, so the forward's target leads back to this MockServer, where the request matched a forward again: check the forward's host and port, or raise forwardLoopMaxHops if the repeated forwarding is intended
```

Направьте перенаправление на настоящий upstream или на путь, на который отвечает другое ожидание.

## Java-тесты не могут запустить сервер

С [Java launcher](../../../java-launcher.md) `ClientAndServer` и интеграции JUnit и Spring запускают сервер как
процесс.

- **Бинарный файл не найден.** В исключении названы три места поиска: системное свойство `mockServer.binary`,
  `MOCK_SERVER_BINARY` и `mock-server` в `PATH`.
- **Вместо этого запускается сервер внутри JVM.** Jar `mockserver-netty-no-dependencies` содержит собственный
  `ClientAndServer`: используйте модуль без упаковки зависимостей и исключите `mockserver-netty`.
- **Сервер переживает свою JVM.** JVM, убитая сигналом `SIGKILL`, не выполняет shutdown hook, поэтому запущенный ею
  процесс остаётся: остановите его сами.
- **`UnsupportedOperationException: in-JVM: ...`** Метод читает внутренности сервера в той же JVM
  (`registerListener`, `setLogEventListener`, `getScheduler`, …), которых у процесса нет.
- **Testcontainers отклоняет образ.** Объявите его заменой:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1").asCompatibleSubstituteFor("mockserver/mockserver")`.

## Всё ещё не получается

- Поведение, изменившееся при переносе набора тестов на этот сервер, описано на странице
  [Переход с MockServer](migrating.md) и в [`docs/divergences.md`](../../../divergences.md); то, чего там нет, — ошибка.
- Как читать ожидания, запросы, журналы и метрики, показывает [Отладка](debugging.md);
  несовпадения подробно разбирает [Устранение проблем с сопоставлением](troubleshooting-matching.md);
  то же через инструменты MCP — [Отладка с помощью ИИ](ai-debugging.md).
- Вопросы задавайте в [DeepWiki](https://deepwiki.com/oxidestack/mock-server), который отвечает по коду и
  документации (где они расходятся, права документация), затем в
  [Discussions](https://github.com/oxidestack/mock-server/discussions); об ошибках сообщайте в
  [issues](https://github.com/oxidestack/mock-server/issues), приложив запрос и полученный ответ.
