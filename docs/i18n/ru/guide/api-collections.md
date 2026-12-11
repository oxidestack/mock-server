# Postman и Bruno

<!-- languages:begin -->
[English](../../../guide/api-collections.md) · **Русский** · [中文](../../zh/guide/api-collections.md) · [Español](../../es/guide/api-collections.md)
<!-- languages:end -->
<!-- translation of docs/guide/api-collections.md: f9dd45a42103 -->

[Postman](https://www.postman.com/) и [Bruno](https://www.usebruno.com/) умеют управлять control plane mock-server
вручную: создавать ожидания, проверять запросы, смотреть записанный трафик, внедрять хаос, переключать сценарии и
сбрасывать сервер, по одному запросу, из коллекции. Эта страница даёт такую коллекцию и показывает обратное
направление: ваши ожидания, выгруженные как коллекция запросов, на которые они отвечают.

## Коллекция для control plane

### Из документа OpenAPI сервера

Сервер описывает свой API в документе OpenAPI и сам его отдаёт:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-api.yaml
```

Оба инструмента строят из него коллекцию: по запросу на каждую конечную точку, с её параметрами и примерами тел:

- **Postman**: **Import**, затем выберите `mock-server-api.yaml`.
- **Bruno**: **Import Collection**, выберите *OpenAPI V3 Spec*, затем файл.

В документе в качестве сервера указан `http://localhost:1080/`; чтобы обратиться к серверу в другом месте, измените
базовый URL коллекции. [Справочник API](api.md) объясняет каждую конечную точку, а тот же документ лежит в этом
репозитории: `spec/mockserver/mockserver-openapi.yaml`.

### Готовые коллекции

Коллекции, созданные из того же документа, с готовым телом и описанием у каждого запроса, лежат в репозитории
`mock-server/mockserver-monorepo` на GitHub:

- Postman: файл коллекции в
  [`examples/postman`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/postman). Скачайте его
  и сделайте **Import** в Postman. Переменная коллекции `baseUrl` равна `http://localhost:1080`.
- Bruno: [`examples/bruno`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno), папка с
  обычными файлами `.bru`, которую можно держать в git рядом с тестами, без учётной записи. Клонируйте репозиторий,
  выберите в Bruno **Open Collection** и укажите папку, затем окружение **Local**, где `baseUrl` равен
  `http://localhost:1080`.

Запросы в них разложены по папкам по областям:

| Папка | Запросы |
| --- | --- |
| expectation | создать ожидания из JSON, документа OpenAPI или Swagger либо WSDL; предложить их по запросам без совпадения |
| verify | проверить запрос или последовательность; сравнить два запроса поле за полем |
| control | очистка, сброс, получение, статус, привязка портов, конфигурация, часы, режим работы, кассеты, воспроизведение, точки останова |
| troubleshooting | почему запросы не совпали, по каждому ожиданию |
| chaos | хаос сервисов, TCP и gRPC, изменяемый во время работы, и плановые эксперименты |
| scenario | список, чтение, установка и запуск состояния сценариев с состоянием |
| drift | чтение и очистка записанного дрейфа |
| files, crud, import | файловое хранилище, хранилища данных CRUD, импорт HAR и Postman |
| oidc, saml, scim, asyncapi, grpc, wasm, pact | провайдер OIDC, SAML, SCIM, брокеры AsyncAPI, дескрипторы и health gRPC, правила WASM, экспорт и проверка Pact |
| loadgen, slo, contract, llm, mcp, cluster, metrics, audit | генерация нагрузки, SLO, контрактные тесты, имитация LLM и MCP, кластер, метрики, журнал аудита |

На каждый запрос вы получите ответ этого сервера; его описывает страница руководства об этой возможности.

## Первый запуск

Запустите сервер:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Затем отправьте по порядку запросы, из которых состоит первый тест; здесь они записаны через `curl`, а в готовых
коллекциях это **expectation → create expectation**, **verify → verify a request has been received**, **control →
retrieve recorded requests** и **control → clears all expectations and recorded requests**:

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -s http://localhost:1080/inventory/42
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1 }
}'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"
curl -s -X PUT http://localhost:1080/mockserver/clear
```

## Ваши моки как коллекция

В обратную сторону сервер записывает свои действующие ожидания как коллекцию: по запросу на каждое ожидание, тот
запрос, который описывает его матчер, нацеленный на `{{baseUrl}}`. Передайте её тому, кто хочет попробовать
имитируемый API, не разбираясь в ожиданиях:

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
-->

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=POSTMAN" -o inventory.postman_collection.json
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=BRUNO" -o inventory-bruno.zip
```

Формат Postman — коллекция версии 2.1; формат Bruno — zip-архив папки коллекции с окружением `local` и одним файлом
`.bru` на запрос (`get-inventory-42.bru`). Тонкости матчера, такие как отрицание значения или регулярное выражение
для тела, в запросы не переносятся. `format=OPENAPI` записывает те же ожидания как документ OpenAPI.
