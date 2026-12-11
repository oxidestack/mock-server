# CORS

<!-- languages:begin -->
[English](../../../guide/cors.md) · **Русский** · [中文](../../zh/guide/cors.md) · [Español](../../es/guide/cors.md)
<!-- languages:end -->
<!-- translation of docs/guide/cors.md: 0fbe394704be -->

Веб-приложение, работающее в браузере, может обращаться к mock-server, только если ответы сервера содержат заголовки CORS,
которых ждёт этот браузер. Эта страница показывает, как включить их для имитируемых ответов, как сузить их до одного
origin и какие веб-страницы могут пользоваться собственным API сервера, защищённым отдельно.

Примеры построены вокруг одностраничного приложения магазина, которое отдаётся с `https://shop.example.com`: его код
читает корзину запросом `GET /cart`, а перед `POST /checkout` с нестандартным заголовком браузер сначала запрашивает
разрешение:

```mermaid
sequenceDiagram
    accTitle: Браузер запрашивает разрешение перед запросом на другой origin
    accDescr: Страница на shop.example.com отправляет preflight OPTIONS на mock-server, получает разрешённые методы и заголовки, затем отправляет сам POST.
    participant B as Браузер, страница на https://shop.example.com
    participant M as mock-server
    B->>M: OPTIONS /checkout, Origin и Access-Control-Request-Method: POST
    M-->>B: 200, Access-Control-Allow-Origin и Allow-Methods
    B->>M: POST /checkout, Origin: https://shop.example.com
    M-->>B: 201, Access-Control-Allow-Origin: https://shop.example.com
```

Сервер держит две политики раздельно:

| Запросы к | Получают заголовки CORS | Задаётся |
| --- | --- | --- |
| Имитируемым и проксируемым ответам (data plane) | только когда вы их включили | `enableCORSForAllResponses` и свойства `cors*` |
| Собственному API сервера под `/mockserver/` и его WebSocket (control plane) | всегда, но только для страниц, которым он доверяет | `controlPlaneCorsAllowOrigin`, `controlPlaneTrustedHostSuffixes` |

## Разрешить веб-приложению читать имитируемые ответы

Имитируйте корзину:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/cart" },
  "httpResponse": { "body": "{\"items\": 2}" }
}'
```

В ответе пока нет заголовков CORS, поэтому браузер отдал бы странице ошибку вместо корзины:

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 12

{"items": 2}
```

Включите CORS для каждого имитируемого и проксируемого ответа. На работающем сервере отправьте настройку на точку
конфигурации; она действует на каждый ответ, записанный после этого:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "enableCORSForAllResponses": true
}'
```

Чтобы она действовала с самого начала, задайте её при запуске сервера: переменной окружения образа или параметром `-D`
бинарного файла:

```sh nocheck
docker run --rm -p 1080:1080 -e MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=true quay.io/oxidestack/mock-server:9.2.1
```

```sh nocheck
mock-server run -p 1080 -Dmockserver.enableCORSForAllResponses=true
```

Эти два примера запускают сервер, поэтому проверка примеров их не выполняет. Теперь тот же запрос получает обратно
origin страницы вместе с методами и заголовками, которые разрешено использовать браузеру:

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

Когда свойства `cors*` оставлены пустыми, как здесь, сервер возвращает тот `Origin`, который есть в запросе, а если его
нет, то `*`. Тогда любой сайт, который посещает браузер, может читать имитируемые ответы; для тестовой среды это обычно
и нужно, а [Разрешить только один origin](#разрешить-только-один-origin) сужает доступ.

## Ответ на preflight браузера

Перед запросом, который не является обычным `GET` или отправкой формы, например перед `POST` с телом JSON или
нестандартным заголовком, браузер отправляет **preflight**: запрос `OPTIONS` с заголовками `Origin` и
`Access-Control-Request-Method`. Если ни одно ожидание не соответствует preflight, сервер отвечает на него сам, кодом
`200` и заголовками CORS, на любом пути:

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

Заголовки, которые браузер собирался отправить (`Access-Control-Request-Headers`), разрешены и раскрываются. Ожидание,
в матчере которого нет `method` или указан `OPTIONS`, тоже соответствует preflight, и тогда отвечает его действие:
задавайте ожиданиям метод, когда их вызывает браузер.

## Разрешить только один origin

Задайте `corsAllowOrigin` равным единственному origin, где работает ваше приложение, и сузьте методы и заголовки до тех,
которые оно использует. Тогда каждый ответ называет этот origin, каким бы ни был `Origin` запроса, и браузер не
позволит читать его никакому другому сайту:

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

Preflight, запрашивающий больше заголовков, всё равно получает их, добавленные к `corsAllowHeaders`: запрос с
`X-Basket-Id` получит `access-control-allow-headers: Content-Type, X-Basket-Id`. `corsMaxAgeInSeconds` позволяет
браузеру использовать ответ на preflight повторно в течение этого числа секунд, а не спрашивать заново перед каждым
запросом.

## Отправка cookie с запросами на другой origin

Странице, которая вызывает с `credentials: 'include'` (cookie или HTTP-аутентификация), нужен
`access-control-allow-credentials: true`, и тогда браузер отказывается принимать origin `*`. Задайте
`corsAllowCredentials`, и сервер будет отвечать собственным `Origin` запроса вместо `corsAllowOrigin`:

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
> При включённых credentials на каждый запрос отвечают тем origin, откуда он пришёл, поэтому любой сайт, который
> посещает браузер, может читать имитируемые ответы вместе с cookie этого браузера. Используйте это там, где имитируемые
> данные не являются чувствительными.

## Какие веб-страницы могут пользоваться собственным API сервера

Собственный API сервера (любой путь под `/mockserver/`, включая MCP и метрики), живой журнал панели и WebSocket обратных
вызовов отвечают браузеру, только если страница, отправляющая запрос, из тех, которым сервер доверяет. Когда
`controlPlaneCorsAllowOrigin` пуст (значение по умолчанию), страница считается доверенной, если она:

- на `localhost`, `127.0.0.1` или `[::1]`, на любом порту, по http или https: сервер разработки фронтенда на
  `http://localhost:5173`, браузерный тест;
- отдана самим сервером, по тому хосту и порту, на которые идёт запрос, как панель, когда этот хост — `localhost`,
  IP-адрес, односложное имя (короткое имя сервиса Docker, Compose или Kubernetes, например
  `http://mockserver:1080`) или имя, оканчивающееся на `.svc`, `.svc.cluster.local` или `.internal`
  (`host.docker.internal`, частное DNS-имя облачного провайдера).

Инструменты, не являющиеся браузерами (curl, клиентские библиотеки, HTTP-клиенты ваших тестов), не отправляют `Origin`, и
это их не затрагивает. Настройки из разделов выше здесь ничего не меняют.

Страница на `localhost` получает свой origin обратно:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: http://localhost:5173"
```

Любая другая страница отклоняется кодом `403` до того, как сервер обработает запрос и прежде чем на него смогло бы
ответить ожидание, каким бы ни был его метод. На её preflight сервер отвечает без заголовков `Access-Control-Allow-*`,
поэтому браузер вообще не отправляет запрос. `Origin: null`, который отправляют изолированные фреймы и страницы,
открытые из файла, тоже отклоняется.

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

Подключение WebSocket с такой страницы отклоняется так же.

### Разрешить пользоваться API другой странице

Когда сервером должна управлять страница на другом хосте, например административный инструмент на
`https://admin.example.com`, перечислите её origin в `controlPlaneCorsAllowOrigin` при запуске сервера. Список заменяет
значение по умолчанию с `localhost`: назовите все нужные origin через запятую.

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN="https://admin.example.com, http://localhost:5173" \
  quay.io/oxidestack/mock-server:9.2.1
```

Его можно задать только при запуске: `PUT /mockserver/configuration` его игнорирует и пишет предупреждение в журнал,
поэтому запрос к серверу не может расширить круг тех, кто вправе его отправлять. `*` позволяет каждому веб-сайту читать и
менять сервер через браузеры его посетителей; используйте его только там, где ничто, достижимое с сервера, не
имеет значения.

### Открыть панель под другим именем

Панель — это страница, которую сервер отдаёт сам, поэтому ей доверяют под перечисленными выше именами. Если открыть её
под любым другим именем, например `https://mocks.example.com` за ingress, она отклоняется как чужая страница, даже когда
`controlPlaneCorsAllowOrigin` перечисляет другие origin. Либо перечислите этот адрес в `controlPlaneCorsAllowOrigin`, либо,
для частного домена, который разрешает ваша сеть (домен кластера Kubernetes, отличный от `cluster.local`, корпоративная
зона), добавьте его окончание в `controlPlaneTrustedHostSuffixes`:

```sh nocheck
mock-server run -p 1080 -Dmockserver.controlPlaneTrustedHostSuffixes=corp.example
```

Тогда панель на `https://mocks.corp.example` считается доверенной. Суффикс охватывает имена под ним, но не сам суффикс;
`corp.example`, `.corp.example` и `*.corp.example` означают одно и то же. Публичный суффикс, под которым любой может
зарегистрировать имя (`com`, `co.uk`, `github.io`), не даёт никакого доверия: сервер пишет для него в журнал ошибку при
запуске, а для любой другой непригодной записи — предупреждение. Как и список origin, он фиксируется при запуске.

### От чего защищает эта проверка

Правило доверия не даёт другим веб-сайтам пользоваться API и WebSocket сервера через браузер посетителя, в том числе
через **DNS rebinding**: вредоносный сайт направляет собственное имя на адрес сервера, чтобы его страница выглядела
так, будто её отдал сервер. Поэтому страница, отданная по произвольному имени, не считается доверенной. Правило не
останавливает:

- того, кто управляет тем, как ваша машина разрешает имена (враждебная сеть Wi-Fi, подменяющий узел в вашей локальной
  сети, доступ на запись к DNS вашего кластера), и кто может перенаправить любое доверенное имя, кроме IP-адреса и
  `localhost`;
- атаку rebinding на публичное имя, которому вы решили доверять;
- сайт, открытый в браузере, который использует сервер как прокси, потому что тогда эта страница имеет тот же origin,
  что и сервер.

Там, где возможно что-либо из этого, на ноутбуке в общедоступной сети Wi-Fi или там, где в браузере, который достигает
сервера, работают недоверенные страницы, дополнительно включите [аутентификацию control plane](../../../guide/control-plane-auth.md).

Preflight к пути, который обслуживает API сервера (всё под `/mockserver/` и старый путь без префикса, такой как
`/reset`, с методом, который API там обслуживает), обрабатывается по этому правилу, а не ожиданием. Preflight для
другого метода на таком пути, например `POST /graphql` к имитируемому GraphQL API, которому не соответствует ни одно
ожидание, получает ответ с разрешением только этого одного метода.

## Справочник

Каждое свойство задаётся переменной окружения, параметром `-Dmockserver.<name>=` или строкой файла свойств
([Конфигурация](configuration.md)). Свойства data plane можно менять и на работающем сервере через
`PUT /mockserver/configuration`; два свойства control plane — нельзя.

| Свойство | Переменная окружения | По умолчанию | Что делает |
| --- | --- | --- | --- |
| `enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | `false` | Добавляет перечисленные ниже заголовки CORS к каждому имитируемому и проксируемому ответу. |
| `enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | `false` | Отвечает на preflight, которому не соответствует ни одно ожидание, перечисленными ниже заголовками CORS на любом пути. Сервер сам включает его при первом таком preflight, так что на деле оно всегда включено. |
| `corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | пусто | `access-control-allow-origin`. Пусто: возвращается `Origin` запроса, а без него `*`. Игнорируется, пока включено `corsAllowCredentials`. |
| `corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | пусто | `access-control-allow-methods`. Пусто: отправляется `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`. |
| `corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | пусто | `access-control-allow-headers` и `access-control-expose-headers` плюс заголовки, которые запрашивает preflight. Пусто и ничего не запрошено: отправляется `Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`. |
| `corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | `false` | `access-control-allow-credentials`. При `true` разрешённый origin — это `Origin` запроса. |
| `corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | `0` | `access-control-max-age`: как долго браузер может кэшировать ответ на preflight. `0` просит его не кэшировать. |
| `controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | пусто | Origin через запятую, которым разрешено пользоваться собственным API и WebSocket сервера. Пусто: разрешены страницы на `localhost`, `127.0.0.1` и `[::1]`. Задаётся только при запуске. |
| `controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | пусто | Окончания имён через запятую, под которыми страница, отдаваемая самим сервером, считается доверенной. Публичные суффиксы отклоняются. Задаётся только при запуске. |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| потребовать токен, клиентский сертификат или пароль для собственного API сервера | [Аутентификация control plane](../../../guide/control-plane-auth.md) |
| отдавать имитации по HTTPS, как ждёт большинство веб-приложений | [HTTPS и TLS](../../../guide/tls.md) |
| имитировать процесс входа браузерного приложения | [OAuth2](../../../guide/oauth2.md) |
| задать любое свойство и понять, как читается его значение | [Конфигурация](configuration.md) |
