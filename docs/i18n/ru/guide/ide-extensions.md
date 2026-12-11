# Расширения для IDE

<!-- languages:begin -->
[English](../../../guide/ide-extensions.md) · **Русский** · [中文](../../zh/guide/ide-extensions.md) · [Español](../../es/guide/ide-extensions.md)
<!-- languages:end -->
<!-- translation of docs/guide/ide-extensions.md: a06bbd9172ae -->

Два расширения для редакторов позволяют работать с запущенным сервером, не выходя из IDE: одно для VS Code и редакторов
на его основе, другое для IntelliJ IDEA и остальных IDE JetBrains. Они проверяют файлы ожиданий по мере набора,
отправляют их на сервер, показывают дашборд в панели и превращают записанный трафик в файлы ожиданий. Они общаются с
сервером через его REST API, поэтому работают с этим сервером, как только их направят на него.

| IDE | Расширение | Где взять |
| --- | --- | --- |
| VS Code 1.80 и новее, а также Cursor, Theia, Gitpod и другие редакторы на Open VSX | `mockserver.mockserver` | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mockserver.mockserver), [Open VSX](https://open-vsx.org/extension/mockserver/mockserver) |
| IntelliJ IDEA и другие IDE JetBrains на платформе IntelliJ Platform 2024.3 (сборка 243) и новее | `com.mock-server.mockserver` | JetBrains Marketplace, в IDE: **Settings > Plugins > Marketplace** |

```mermaid
flowchart LR
    accTitle: Расширения для IDE управляют запущенным mock-server через его REST API
    F["inventory.mockserver.json в редакторе"] -->|загрузка| E[Расширение IDE]
    E -->|PUT /mockserver/expectation| M[mock-server на порту 1080]
    M -->|записанные ожидания| E
    E -->|сохранение| R["recorded.mockserver.json"]
    M -->|/mockserver/dashboard| P[Панель дашборда в IDE]
```

## Направьте расширение на этот сервер

Оба расширения умеют запускать сервер за вас, но по умолчанию запускают не этот сервер: их команда Docker запускает
другой образ, а команда без Docker скачивает пакет Java. Выберите вместо этого один из двух способов:

- **Пусть расширение запускает этот образ.** Задайте в его настройке **Docker image** значение
  `quay.io/oxidestack/mock-server:9.2.1` и используйте его команду *Start (Docker)*. Docker должен быть установлен.
- **Запустите сервер сами** ([Запуск сервера](../../../guide/running.md)), образом или бинарным файлом, и задайте в **Port**
  расширения порт, который он слушает, по умолчанию `1080`. Остальные команды расширения будут тогда действовать на
  него.

Команда *Start (binary, no Docker)* любого из расширений здесь бесполезна: для неё не существует пакета этого сервера,
который можно скачать, и она не может запустить бинарный файл, который вы собрали или скачали.

Панели дашборда нужен сервер со встроенным дашбордом: он есть в образе и в выпущенных бинарных файлах; бинарный файл,
собранный из исходников без `make dashboard`, отвечает `404` на `/mockserver/dashboard` ([Дашборд](dashboard.md)).

## Пишите ожидания с автодополнением и проверками

Назовите файл ожиданий `*.mockserver.json` или `*.mockserver.jsonc`, например `inventory.mockserver.json`. Оба
расширения проверяют такие файлы по схеме ожиданий, которую несут в себе: поля дополняются по мере набора, поле, которое
схема не допускает, подчёркивается с указанием причины, а при наведении на поле показывается, что оно делает. Схема
описывает тот же JSON ожиданий, который читает этот сервер ([Справочник API](api.md)).

В VS Code три сниппета раскрываются в любом файле `.json` или `.jsonc`: наберите префикс и нажмите `Tab`.

| Префикс | Вставляет |
| --- | --- |
| `mockserver-expectation` | ожидание, отвечающее ответом |
| `mockserver-forward` | ожидание, перенаправляющее запрос |
| `mockserver-verify` | верификацию |

Файл для сервиса остатков, готовый к загрузке:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

*Load Expectations Into Running Server* (в VS Code также кнопка CodeLens над файлом) отправляет его на сервер, как это
сделал бы `PUT /mockserver/expectation`. *Verify Declared Requests Were Received* проверяет, что сервер получил запросы,
которым соответствуют ожидания файла, а *Delete Expectations From Running Server* снова их удаляет.

## Превратите записанный трафик в ожидания

Когда сервер проксирует настоящий сервис ([Запись и воспроизведение](../../../guide/record-and-replay.md)), *Save Recorded
Expectations* забирает записанное и сохраняет его как файл `*.mockserver.json` или как код Java, который можно вставить
в тест. Вот запросы, которые оно отправляет:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=json"
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

*Generate Expectations From OpenAPI Spec* создаёт ожидания из файла спецификации и загружает их за один шаг
([OpenAPI и WSDL](../../../guide/openapi.md)).

## Сбрасывайте сервер между запусками

*Reset* (в VS Code *Reset (Clear Expectations & Logs)*) очищает все ожидания и все записанные запросы, тем же запросом,
что и:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

## VS Code

Установите расширение из представления «Extensions» (найдите его по имени, `mockserver.mockserver`) или из терминала:

```sh
code --install-extension mockserver.mockserver
```

Его боковая панель в Activity Bar группирует все команды; элемент в строке состояния показывает, отвечает ли сервер, и
открывает меню частых команд. Каждая команда есть и в палитре команд (Command Palette) под именем расширения:

| Команда | Что делает |
| --- | --- |
| *Start (Docker)*, *Stop* | запускает и останавливает настроенный образ на настроенном порту |
| *Start (binary, no Docker)*, *Stop (binary)* | запускают и останавливают скачанный пакет Java, а не этот сервер |
| *Open Dashboard*, *Open Dashboard in Browser* | [дашборд](dashboard.md), закреплённый в нижней панели или в браузере |
| *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server* | действуют на ожидания открытого файла `*.mockserver.json` |
| *Diff Expectations Against Live Server* | сравнивает открытый файл с ожиданиями, которые держит сервер |
| *Save Recorded Expectations (JSON or Java)* | сохраняет то, что сервер записал при проксировании |
| *Generate Expectations From OpenAPI Spec* | создаёт и загружает ожидания из спецификации |
| *Send Test Request* | отправляет запрос, описанный в открытом файле `*.mockserver-request.json`, и показывает ответ |
| *View Request Log* | показывает журнал сервера в панели вывода |
| *Show Drift Report*, *Show Drift as Diagnostics* | [расхождение](../../../guide/drift-detection.md) между ожиданиями и настоящим сервисом, отчётом или пометками в файле |
| *Find Requests by Trace*, *View Trace in Backend (Jaeger/Tempo)* | запросы с идентификатором трассировки и эта трассировка в вашем бэкенде трассировки |
| *Reset (Clear Expectations & Logs)* | `PUT /mockserver/reset` |
| *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* | [правила WASM](../../../guide/wasm-rules.md) на сервере |
| *Open Debugger (Breakpoints)*, *Add Breakpoint Matcher*, *Clear All Breakpoints* | [интерактивные точки останова](interactive-breakpoints.md) |
| *Show Chaos Experiment Status*, *Stop Chaos Experiment* | идущий [chaos-эксперимент](chaos-testing.md) |
| *Run OpenAPI Contract Test* | [контрактный тест](contract-testing.md) по спецификации |
| *Show Agent-Run Call Graph* | вызовы, которые ИИ-агент сделал через сервер ([Инспекция ИИ-трафика](ai-traffic-inspection.md)) |

Настройки, в **Settings > Extensions**:

| Настройка | По умолчанию | Что делает |
| --- | --- | --- |
| `mockserver.dockerImage` | пусто: собственный образ расширения по умолчанию | образ, который запускает *Start (Docker)*; задайте `quay.io/oxidestack/mock-server:9.2.1` |
| `mockserver.containerName` | `mockserver-vscode` | имя запускаемого контейнера |
| `mockserver.port` | `1080` | порт сервера на хосте: тот, на котором он запускается, или тот, на котором вы его запустили |
| `mockserver.traceUrlTemplate` | пусто | URL бэкенда трассировки с `{traceId}`, например `http://localhost:16686/trace/{traceId}` |
| `mockserver.binaryPath`, `mockserver.binaryVersion` | пусто | пакет Java для *Start (binary, no Docker)*; с этим сервером не используется |

## IDE JetBrains

Установите плагин из **Settings > Plugins > Marketplace** и перезапустите IDE. Его окно инструментов в нижней панели
показывает, отвечает ли сервер, содержит поле **Port** и кнопку для каждого действия; те же действия есть в меню
**Tools** в строке меню.

| Группа | Действия |
| --- | --- |
| Сервер | *Start (Docker)*; *Start (binary, no Docker)* и *Stop (binary)*, которые запускают пакет Java, а не этот сервер; *Reset* |
| Дашборд | *Open Dashboard* в браузере или *in IDE* как окно инструментов |
| Действия редактора | *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server*, *Save Recorded Expectations* (JSON или Java), *Generate Expectations From OpenAPI Spec*, *Send Test Request*, *Show Drift Report*, *Find Requests by Trace*, *View Trace in Backend* |
| WASM | *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* |
| Дополнительно | *Run Contract Test*, *Chaos Experiment* |

Настройки, в **Settings > Tools**: **Docker image** (задайте `quay.io/oxidestack/mock-server:9.2.1`), **Container name**,
**Port** (`1080`, его можно править и в окне инструментов) и **Binary bundle path** пакета Java, который этот сервер не
использует.
