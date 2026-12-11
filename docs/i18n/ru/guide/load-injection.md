# Нагрузочная генерация

<!-- languages:begin -->
[English](../../../guide/load-injection.md) · **Русский** · [中文](../../zh/guide/load-injection.md) · [Español](../../es/guide/load-injection.md)
<!-- languages:end -->
<!-- translation of docs/guide/load-injection.md: 7694b9ccf566 -->

mock-server умеет не только отвечать на нагрузку, но и создавать её. **Нагрузочный сценарий** задаёт запросы, которые
нужно отправлять, и число виртуальных пользователей или итераций в секунду; сервер выполняет его, измеряет каждый
ответ и сообщает, уложились ли вы в бюджеты задержки и ошибок. Тот же сервер может имитировать зависимости
тестируемого сервиса и добавлять в них сбои, пока идёт нагрузка ([Chaos-тестирование](chaos-testing.md)), так что весь
тест управляется через один control plane.

| Страница | На какой вопрос отвечает |
| --- | --- |
| [Производительность](../../../guide/performance.md) | Какой трафик один экземпляр способен **обслужить** в роли мока? |
| Нагрузочная генерация (эта страница) | Как **отправить** нагрузку с сервера? |
| [Производительность нагрузочной генерации](../../../guide/load-injection-performance.md) | Сколько нагрузки сервер способен **отправить** и как это масштабируется? |

В примерах этой страницы нагрузочно тестируется сервис склада из раздела [Быстрый старт](../../../guide/getting-started.md): его `GET
/inventory/42` возвращает остаток товара 42. Здесь сервис играет сам mock-server, поэтому примеры работают на одной
машине; в настоящем тесте шаги указывают на ваш сервис ([Направьте шаги на свой сервис](#направьте-шаги-на-свой-сервис)).

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team -->

## Первый нагрузочный тест

Запустите сервер с включённой нагрузочной генерацией. Регистрировать сценарий можно всегда; запуск отвечает
`403 Forbidden`, пока `loadGenerationEnabled` не равен `true`:

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_LOAD_GENERATION_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

Дайте сервису склада ответ, чтобы нагрузке было куда бить:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

Затем зарегистрируйте сценарий, запустите его и прочитайте ход выполнения. Этот сценарий за две секунды наращивает
число виртуальных пользователей с 1 до 5, ещё две секунды держит 5, а каждый виртуальный пользователь запрашивает
товар 42 и ждёт 100 мс перед следующим запросом. Заголовок `Host` направляет запросы на сам сервер:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.load.LoadProfile;
import org.mockserver.load.LoadScenario;
import org.mockserver.load.LoadStage;
import org.mockserver.load.LoadStep;
import org.mockserver.model.Delay;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

LoadScenario scenario = LoadScenario.loadScenario("inventory-smoke")
    .withProfile(LoadProfile.of(
        LoadStage.rampVus(1, 5, 2000),
        LoadStage.constantVus(5, 2000)))
    .withSteps(
        LoadStep.loadStep(request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeader("Host", "localhost:1080"))
            .withThinkTime(Delay.milliseconds(100)));

mockServer.loadScenario(scenario);                // registered: LOADED, nothing sent yet
mockServer.startLoadScenarios("inventory-smoke");
String status = mockServer.getLoadScenario("inventory-smoke");          // JSON, while it runs
String report = mockServer.getLoadScenarioReport("inventory-smoke");    // JSON, once it has run
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.loadScenario({
  name: 'inventory-smoke',
  profile: {
    stages: [
      { type: 'VU', startVus: 1, endVus: 5, durationMillis: 2000 },
      { type: 'VU', vus: 5, durationMillis: 2000 },
    ],
  },
  steps: [
    {
      request: { method: 'GET', path: '/inventory/42', headers: { Host: ['localhost:1080'] } },
      thinkTime: { timeUnit: 'MILLISECONDS', value: 100 },
    },
  ],
});
await mockServer.startLoadScenarios('inventory-smoke');
const status = await mockServer.getLoadScenario('inventory-smoke');
console.log(status.state); // RUNNING, then COMPLETED
const report = await mockServer.getLoadScenarioReport('inventory-smoke');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.load_scenario({
    "name": "inventory-smoke",
    "profile": {"stages": [
        {"type": "VU", "startVus": 1, "endVus": 5, "durationMillis": 2000},
        {"type": "VU", "vus": 5, "durationMillis": 2000},
    ]},
    "steps": [{
        "request": {"method": "GET", "path": "/inventory/42", "headers": {"Host": ["localhost:1080"]}},
        "thinkTime": {"timeUnit": "MILLISECONDS", "value": 100},
    }],
})
mock_server.start_load_scenarios("inventory-smoke")
status = mock_server.get_load_scenario("inventory-smoke")
print(status["state"])  # RUNNING, then COMPLETED
report = mock_server.get_load_scenario_report("inventory-smoke")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-smoke",
  "profile": { "stages": [
    { "type": "VU", "startVus": 1, "endVus": 5, "durationMillis": 2000 },
    { "type": "VU", "vus": 5, "durationMillis": 2000 }
  ] },
  "steps": [ {
    "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } },
    "thinkTime": { "timeUnit": "MILLISECONDS", "value": 100 }
  } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-smoke" }'
sleep 1
curl -s http://localhost:1080/mockserver/loadScenario/inventory-smoke | jq '{state, stageIndex, currentVus, requestsSent, failed}'
```

<!-- /tabs -->

Регистрация отвечает `{ "status": "loaded", "name": "inventory-smoke", "state": "LOADED" }`, запуск —
`"state": "RUNNING"`. Через секунду после старта статус показывает наращивание:

```text
{
  "state": "RUNNING",
  "stageIndex": 0,
  "currentVus": 3,
  "requestsSent": 22,
  "failed": 0
}
```

Когда четыре секунды истекли, прогон переходит в `COMPLETED`, а его отчёт подводит итог:

```bash
sleep 4
curl -s http://localhost:1080/mockserver/loadScenario/inventory-smoke/report | jq '{state, counts, latencyMillis}'
```

```text
{
  "state": "COMPLETED",
  "counts": {
    "requestsSent": 155,
    "succeeded": 155,
    "failed": 0,
    "droppedIterations": 0,
    "errorRate": 0.0
  },
  "latencyMillis": {
    "p50": 0,
    "p95": 1,
    "p99": 5,
    "p999": 10
  }
}
```

Запрос **завершается неудачей**, если ответа нет (отказ в соединении, тайм-аут, имя хоста не разрешается, назначение
запрещено [проверками пересылки](#направьте-шаги-на-свой-сервис)) или пришёл `5xx`; любой другой ответ считается успешным. Чтобы проверять
больше, добавьте [проверки](#проверка-ответов).

## Как выполняется сценарий

Сценарии хранятся в **реестре** под именами. Регистрация сохраняет сценарий и ничего не отправляет; запуск выполняет
его; завершившийся прогон хранит свой последний статус, пока сценарий не запустят снова, не заменят или не удалят.

```mermaid
stateDiagram-v2
    accTitle: Состояния нагрузочного сценария
    [*] --> LOADED: PUT /mockserver/loadScenario
    LOADED --> PENDING: запуск с startDelayMillis
    LOADED --> RUNNING: запуск
    PENDING --> RUNNING: задержка прошла
    RUNNING --> COMPLETED: стадии закончились, достигнут maxRequests или исчерпан feeder
    RUNNING --> STOPPED: остановка или не пройденный порог с abortOnFail
    PENDING --> STOPPED: остановка
    COMPLETED --> RUNNING: повторный запуск
    STOPPED --> RUNNING: повторный запуск
    COMPLETED --> [*]: DELETE
    STOPPED --> [*]: DELETE
```

У сценария есть **шаги** — запросы, которые нужно отправлять, и **профиль** — стадии, определяющие, какую нагрузку
создавать на них во времени. Каждый **виртуальный пользователь** выполняет **итерации**: в каждой он отправляет шаги по
порядку (или один из них при [выборе по весам](#смесь-запросов)). Для каждого шага итерации:

```mermaid
flowchart TD
    accTitle: Что происходит с каждым шагом итерации
    R[Подставить в путь, заголовки и тело переменные итерации] --> C{Допускают ли это лимиты запросов в полёте и запросов в секунду?}
    C -->|нет| D[Засчитать пропущенную итерацию]
    C -->|да| S[Отправить по назначению]
    S --> M[Записать задержку, статус, байты]
    M --> K[Вычислить проверки шага]
    K --> P[Выполнить захваты]
    P --> T[Выждать thinkTime, затем следующий шаг]
```

## Когда использовать нагрузочные сценарии

Нагрузочные сценарии — ещё один вызов control plane для команды, которая уже работает с mock-server: с одного сервера
имитируются зависимости, отправляется нагрузка, добавляются сбои и оценивается результат. Специализированный
инструмент, такой как k6, Gatling или JMeter, подходит для теста, которому нужны сценарии сложнее шаблонов, протокол,
который mock-server не отправляет, или большой согласованный парк генераторов.

| Потребность | Нагрузочные сценарии | k6, Gatling, JMeter |
| --- | --- | --- |
| имитировать зависимости и отправлять нагрузку из одного control plane | да | отдельный mock-сервер рядом |
| добавлять задержки, ошибки и отказы, пока идёт нагрузка | да, [chaos](chaos-testing.md) на том же сервере | отдельный инжектор сбоев |
| вердикт «прошёл или нет» по бюджетам задержки и ошибок | да: пороги, `verifySLO`, отчёт JUnit | встроен или пишется скриптом |
| метрики генератора рядом с метриками сервиса | `mock_server_load_*` через Prometheus и OpenTelemetry | конвейер метрик, который нужно собрать |
| много генераторов | несколько экземпляров, запущенных вместе ([Производительность нагрузочной генерации](../../../guide/load-injection-performance.md)) | кластерный режим или тот же приём |

## Направьте шаги на свой сервис

Запрос шага уходит:

1. на его `socketAddress`, если он задан: `{ "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }` (`HTTPS` для
   TLS; порт по умолчанию 80, а для `HTTPS` — 443);
2. иначе на хост и порт его заголовка `Host`.

Шаг без того и другого не отправляется: он завершается ошибкой `connection`. В примерах этой страницы задано
`"Host": ["localhost:1080"]`, чтобы попасть на сервер; для своего сервиса укажите его:

```json
{
  "request": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Host": ["inventory.svc:8080"] },
    "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
  }
}
```

Запросы уходят через клиент пересылки сервера, поэтому действуют его настройки: пул соединений
(`forwardConnectionPoolKeepAlive`), тайм-ауты и сертификаты, которым доверяют для HTTPS
([Конфигурация](configuration.md)). Запрос, который шаг отправляет на собственный порт сервера, принимается как любой
другой: он может сопоставиться с ожиданием и записывается, так что `verify`, `retrieve` и [создание сценария по
записанному трафику](#по-записанному-трафику) его видят.

Назначение шага проверяется так же, как у пересылки. Если `forwardProxyBlockPrivateNetworks=true` или заданы
`forwardProxyAllowedHosts` / `forwardProxyDeniedHosts`, шаг к запрещённому ими назначению (loopback, частный или
link-local адрес, endpoint метаданных облака, хост, запрещённый списками) не отправляется; обычный HTTP-шаг, отправляемый
через [`forwardHttpProxy`](configuration.md), отклоняется и по заголовку `Host`. Он завершается ошибкой `blocked`,
а первый отказ каждого прогона пишется в консоль на уровне WARN:
`load scenario:<name> request blocked by SSRF policy:<reason>`.

## Форма нагрузки

### Стадии

Профиль — это список `stages`, выполняемых одна за другой; прогон длится столько, сколько составляет сумма их длительностей.
Стадия бывает одного из видов:

- **`VU`, закрытая модель.** Держит или наращивает число одновременных виртуальных пользователей, каждый из которых
  выполняет итерации подряд. Частота запросов определяется тем, что выдерживает сервис: стадия отвечает на вопрос
  *как ведёт себя сервис при N клиентах?*
- **`RATE`, открытая модель.** Держит или наращивает интенсивность прибытия в итерациях в секунду. Итерации
  стартуют по расписанию, как бы медленно ни отвечал сервис, с таким числом виртуальных пользователей, какое для этого
  нужно, вплоть до `maxVus` стадии. Она отвечает на вопрос *как ведёт себя сервис при R запросах в секунду?* и показывает,
  как растут очереди и удлиняется хвост задержек.
- **`PAUSE`.** Ничего не отправляет в течение своей длительности, пока виртуальные пользователи завершают работу;
  например, чтобы дать сервису восстановиться между всплеском и длительной нагрузкой.

Стадия держит значение (`vus`, `rate`) или наращивает его между двумя (`startVus` и `endVus`, `startRate` и `endRate`) по
кривой `curve`: `LINEAR` (по умолчанию), `QUADRATIC` (сначала медленно, затем быстрее) или `EXPONENTIAL` (ещё круче и
корректна при старте с нуля). Этот профиль прогревается 2 виртуальными пользователями, делает паузу, наращивает
интенсивность прибытия с 5 до 20 в секунду и держит её:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-soak",
  "profile": { "stages": [
    { "type": "VU", "vus": 2, "durationMillis": 1000 },
    { "type": "PAUSE", "durationMillis": 500 },
    { "type": "RATE", "startRate": 5, "endRate": 20, "durationMillis": 1000, "curve": "EXPONENTIAL", "maxVus": 10 },
    { "type": "RATE", "rate": 20, "durationMillis": 1000 }
  ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

Если `RATE`-стадия не может начать свои итерации в пределах `maxVus` (по умолчанию 50, предел виртуальных
пользователей), нехватка засчитывается как throttled с причиной `rate_limit`.

### Именованные формы

`shape` вместо `stages` описывает типовой шаблон одним объектом и разворачивается в стадии при регистрации сценария.
`metric` указывает, чем он управляет: `VU` или `RATE`.

| `type` | Шаблон | Поля |
| --- | --- | --- |
| `SPIKE` | подъём от базового уровня до пика, удержание, спад и, по желанию, удержание базового уровня, чтобы увидеть восстановление | `baseline`, `peak`, `rampUpMillis`, `holdMillis`, `rampDownMillis`, `recoveryHoldMillis`, `curve` |
| `STAIRS` | ступени удержания, каждая на `step` выше предыдущей, чтобы найти, где сервису становится тяжело | `start`, `step`, `steps`, `stepDurationMillis` |
| `RAMP_HOLD` | подъём от нуля до цели и её удержание | `target`, `rampMillis`, `holdMillis`, `curve` |

Всплеск с 2 до 20 запросов в секунду и обратно:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-spike",
  "profile": { "shape": {
    "type": "SPIKE", "metric": "RATE", "baseline": 2, "peak": 20,
    "rampUpMillis": 1000, "holdMillis": 1000, "rampDownMillis": 1000, "recoveryHoldMillis": 1000
  } },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

Если в профиле есть и то и другое, побеждают `stages`. Форма учитывается в лимите стадий как число стадий, в которые
она разворачивается, поэтому `STAIRS` из 25 ступеней отклоняется с `400` и сообщением
`'profile.shape' expands to 25 stages, which exceeds the maximum of 20`. Ни одна форма не разворачивается больше чем в
10 000 стадий, каков бы ни был лимит.

### Темп и время на размышление

- **`thinkTime`** у шага выжидает после него, перед следующим шагом, как пользователь, читающий страницу:
  `{ "timeUnit": "MILLISECONDS", "value": 100 }`. Ожидание не занимает поток.
- **`pacing`** у сценария задаёт, как часто виртуальный пользователь может начинать итерацию, чтобы быстрый сервис не
  заставлял его крутиться быстрее задуманного. Он действует для `VU`-стадий; `RATE`-стадии задают темп сами.

| `pacing.mode` | `value` | Каждый виртуальный пользователь |
| --- | --- | --- |
| `NONE` (по умолчанию) | — | начинает следующую итерацию сразу |
| `CONSTANT_PACING` | миллисекунды | начинает итерацию не чаще чем раз в `value` мс |
| `CONSTANT_THROUGHPUT` | итераций в секунду | выполняет не больше `value` итераций в секунду (цикл 1000 / `value` мс) |

Цикл охватывает всю итерацию, включая время на размышление, и лишь откладывает начало следующей: за итерацией, которая
превысила свой цикл, следующая начинается сразу. Два виртуальных пользователя с темпом 500 мс отправляют около восьми
запросов за две секунды:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-paced",
  "pacing": { "mode": "CONSTANT_PACING", "value": 500 },
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 2000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

### Запуск, остановка и ограничение прогонов

`start` принимает одно имя или несколько; они выполняются параллельно, каждое со своей `startDelayMillis`. Сценарий с
задержкой находится в `PENDING`, пока задержка не пройдёт:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "names": ["inventory-soak", "inventory-paced"] }'
```

`stop` принимает `{ "name": … }`, `{ "names": [ … ] }`, `{ "all": true }` или пустое тело, которое останавливает все
сценарии. Остановленный сценарий остаётся зарегистрированным в состоянии `STOPPED` и может быть запущен снова:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/stop -d '{ "all": true }'
```

- **Бюджет.** `maxRequests` завершает прогон, когда отправлено столько запросов, ещё до конца его стадий.
- **Замена и удаление.** Повторная регистрация имени заменяет определение. `DELETE /mockserver/loadScenario/<name>`
  удаляет один сценарий, `DELETE /mockserver/loadScenario` — все, предварительно остановив выполняющиеся.
- **При старте.** `loadScenarioInitializationJsonPath` указывает JSON-файл с массивом сценариев, которые регистрируются
  (`LOADED`, не выполняются) при запуске сервера. Некорректное определение логируется и пропускается.

## Разнообразие данных

### Переменные шаблонов

`path`, `body` и значения заголовков каждого шага рендерятся как шаблоны для каждой итерации, так что каждый запрос
может нести свои данные. `templateType` задаёт движок для всего сценария: `VELOCITY` (по умолчанию,
`$iteration.index`) или `MUSTACHE` (`{{iteration.index}}`); `JAVASCRIPT` отклоняется с `400`. Оба движка описаны в
разделе [Шаблоны ответов](../../../guide/response-templates.md). У каждой итерации есть:

| Переменная | Velocity | Mustache | Значение |
| --- | --- | --- | --- |
| `index` | `$iteration.index` | `{{iteration.index}}` | номер итерации среди всех виртуальных пользователей, с 0 |
| `vuId` | `$iteration.vuId` | `{{iteration.vuId}}` | номер виртуального пользователя, с 0 |
| `vuIteration` | `$iteration.vuIteration` | `{{iteration.vuIteration}}` | номер итерации у своего виртуального пользователя, с 0 |
| `elapsedMillis` | `$iteration.elapsedMillis` | `{{iteration.elapsedMillis}}` | миллисекунд с начала прогона |
| `count` | `$iteration.count` | `{{iteration.count}}` | запросов, отправленных к этому моменту всеми виртуальными пользователями |
| `data` | `$iteration.data.sku` | `{{iteration.data.sku}}` | строка [источника данных](#подача-строк-тестовых-данных) по столбцу |
| `captured` | `$iteration.captured.token` | `{{iteration.captured.token}}` | значения, [захваченные](#передача-значения-от-шага-к-шагу) предыдущими шагами |

### Подача строк тестовых данных

`feeder` даёт каждой итерации одну строку таблицы как `iteration.data`. Строки задаются прямо в `rows` (массив
объектов) либо в `data` с `format` равным `CSV` или `JSON`, и разбираются при регистрации сценария; если есть и то и
другое, побеждает `rows`. Строку выбирает `strategy`:

| `strategy` | Строка для каждой итерации | Когда строки заканчиваются |
| --- | --- | --- |
| `CIRCULAR` (по умолчанию) | следующая по номеру итерации | начинает сначала |
| `RANDOM` | любая, случайно | никогда |
| `SEQUENTIAL` | каждая строка один раз, по порядку | прогон завершается |

Этот сценарий запрашивает три товара, по одному, а затем завершается:

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/.*" },
  "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 1}" }
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-skus",
  "templateType": "MUSTACHE",
  "feeder": { "strategy": "SEQUENTIAL", "format": "CSV", "data": "sku,warehouse\n42,north\n7,south\n13,north" },
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 5000 } ] },
  "steps": [ { "request": {
    "method": "GET",
    "path": "/inventory/{{iteration.data.sku}}",
    "headers": { "Host": ["localhost:1080"], "X-Warehouse": ["{{iteration.data.warehouse}}"] }
  } } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-skus" }'
sleep 1
curl -s http://localhost:1080/mockserver/loadScenario/inventory-skus | jq '{state, requestsSent}'
```

```text
{
  "state": "COMPLETED",
  "requestsSent": 3
}
```

Сервер получил `GET /inventory/42`, `/inventory/7` и `/inventory/13`, каждый со своим складом в `X-Warehouse`.

### Передача значения от шага к шагу

`captures` шага берут значение из его ответа и хранят его под именем для последующих шагов той же итерации; следующая
итерация и все остальные виртуальные пользователи начинают без него. Классический случай — вход в систему, который
возвращает токен:

| `source` | `expression` | Захватывает |
| --- | --- | --- |
| `BODY_JSONPATH` | JSONPath | его результат в теле; список из одного элемента даёт этот элемент |
| `HEADER` | имя заголовка | первое значение заголовка |
| `BODY_REGEX` | регулярное выражение | его первую группу в первом совпадении в теле |

Захват никогда не проваливает прогон: если ничего не совпало, переменная получает `defaultValue` захвата или остаётся
незаданной.

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "POST", "path": "/auth/login" },
  "httpResponse": { "statusCode": 200, "body": "{\"accessToken\": \"t-8f2c\"}" }
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "login-then-stock",
  "templateType": "MUSTACHE",
  "maxRequests": 2,
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 3000 } ] },
  "steps": [
    {
      "name": "login",
      "request": {
        "method": "POST", "path": "/auth/login",
        "headers": { "Host": ["localhost:1080"] },
        "body": "{\"user\": \"picker-{{iteration.vuId}}\"}"
      },
      "captures": [ { "name": "token", "source": "BODY_JSONPATH", "expression": "$.accessToken" } ]
    },
    {
      "name": "stock",
      "request": {
        "method": "GET", "path": "/inventory/42",
        "headers": { "Host": ["localhost:1080"], "Authorization": ["Bearer {{iteration.captured.token}}"] }
      }
    }
  ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "login-then-stock" }'
sleep 1
```

Запрос остатка приходит с токеном, который вернул вход:

```bash
curl -s -X PUT http://localhost:1080/mockserver/retrieve?type=REQUESTS \
  -d '{ "path": "/inventory/42", "headers": { "Authorization": ["Bearer .*"] } }' | jq -c '.[0].headers.Authorization'
```

```text
["Bearer t-8f2c"]
```

## Смесь запросов

По умолчанию итерация отправляет все свои шаги по порядку (`stepSelection: SEQUENTIAL`), как путь пользователя. При
`stepSelection: WEIGHTED` итерация отправляет один шаг, выбранный случайно пропорционально `weight` шагов (1, если не
указан; должен быть больше 0). Так моделируется смесь трафика в одном сценарии, здесь 70% запросов остатка, 20% поиска и
10% бронирований:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-mix",
  "stepSelection": "WEIGHTED",
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 1000 } ] },
  "steps": [
    { "name": "stock",   "weight": 7, "request": { "method": "GET",  "path": "/inventory/42",      "headers": { "Host": ["localhost:1080"] } } },
    { "name": "search",  "weight": 2, "request": { "method": "GET",  "path": "/inventory?q=bolts", "headers": { "Host": ["localhost:1080"] } } },
    { "name": "reserve", "weight": 1, "request": { "method": "POST", "path": "/reservations",      "headers": { "Host": ["localhost:1080"] } } }
  ]
}'
```

Итерация по-прежнему берёт одну строку feeder, а pacing измеряет её единственный шаг. У captures нет последующего шага,
которому они могли бы передать значение.

## Проверка ответов

Нагрузочный тест, который лишь считает ошибки, проходит, даже если сервис отвечает `200` с неверным телом. `checks`
шага утверждают что-то об каждом ответе, как `check` в k6:

| Поле | Значения | Смысл |
| --- | --- | --- |
| `source` | `STATUS`, `HEADER` (с `headerName`), `BODY_JSONPATH` (с `jsonPath`) | что прочитать из ответа |
| `comparator` | `EQUALS`, `NOT_EQUALS`, `CONTAINS`, `MATCHES`, `GT`, `LT`, `GTE`, `LTE` | как сравнивать; `MATCHES` — регулярное выражение на полное совпадение; `GT`, `LT`, `GTE` и `LTE` сравнивают числа и дают неудачу, если одна из сторон не число |
| `value` | текст | с чем сравнивать |

Проверка никогда не проваливает свой запрос: она засчитывает успех или неудачу в метрике `mock_server_load_checks`
(`outcome` равен `pass` или `fail`), в `checkResults` прогона и в пороге `CHECK_FAILURE_RATE`. Проверка, которую
нельзя вычислить (JSONPath не применим, ответа нет совсем), засчитывается как неудачная.

Этот сценарий проверяет статус каждого ответа, его тип содержимого и то, что на складе больше пяти единиц, а порог
проваливает прогон, если не прошло больше 1% проверок:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-checked",
  "profile": { "stages": [ { "type": "RATE", "rate": 10, "durationMillis": 2000 } ] },
  "thresholds": [
    { "metric": "CHECK_FAILURE_RATE", "comparator": "LESS_THAN", "threshold": 0.01 },
    { "metric": "LATENCY_P99", "comparator": "LESS_THAN", "threshold": 500 }
  ],
  "steps": [ {
    "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } },
    "checks": [
      { "source": "STATUS", "comparator": "EQUALS", "value": "200" },
      { "source": "HEADER", "headerName": "Content-Type", "comparator": "CONTAINS", "value": "application/json" },
      { "source": "BODY_JSONPATH", "jsonPath": "$.inStock", "comparator": "GT", "value": "5" }
    ]
  } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-checked" }'
sleep 3
curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq '{state, verdict, checkResults}'
```

Ни один запрос не потерпел неудачу, но товара 42 на складе всего 3, поэтому не прошла треть проверок, и вердикт
прогона — `FAIL`:

```text
{
  "state": "COMPLETED",
  "verdict": "FAIL",
  "checkResults": [
    { "step": "0", "source": "HEADER", "detail": "Content-Type", "comparator": "CONTAINS", "value": "application/json", "passed": 19, "failed": 0 },
    { "step": "0", "source": "STATUS", "comparator": "EQUALS", "value": "200", "passed": 19, "failed": 0 },
    { "step": "0", "source": "BODY_JSONPATH", "detail": "$.inStock", "comparator": "GT", "value": "5", "passed": 0, "failed": 19 }
  ]
}
```

## Прошёл или не прошёл прогон

### Пороги

`thresholds` сценария оцениваются во время выполнения по собственным измерениям этого прогона и дают ему **вердикт**:
`PASS`, пока выполняются все пороги, и `FAIL`, как только один не выполнился. Вердикт равен `null` до первого ответа, так
что ни один прогон не проваливается без данных.

| Поле | Значения |
| --- | --- |
| `metric` | `LATENCY_P50`, `LATENCY_P95`, `LATENCY_P99`, `LATENCY_P999` (миллисекунды), `ERROR_RATE` (от 0 до 1), `THROUGHPUT_RPS` (запросов в секунду), `CHECK_FAILURE_RATE` (от 0 до 1; 0, если проверок не было) |
| `comparator` | `LESS_THAN`, `LESS_THAN_OR_EQUAL`, `GREATER_THAN`, `GREATER_THAN_OR_EQUAL` |
| `threshold` | число для сравнения |

С `abortOnFail: true` вердикт `FAIL` немедленно останавливает прогон: он завершается в состоянии `STOPPED` с
установленным `abortedByThreshold`. Прогон без него всегда доходит до конца своих стадий и сообщает итоговый вердикт.
`abortGraceMillis` удерживает прерывание в первые миллисекунды прогона, чтобы шумный старт не мог его оборвать;
вердикт при этом по-прежнему сообщается. `thresholdResults` прогона показывают наблюдённое значение каждого порога и то,
выполнился ли он.

### В задании CI

Дождитесь окончания прогона и прочитайте его вердикт либо получите отчёт в виде JUnit XML для тестового отчёта CI.
В коде теста:

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertFalse;

String report = mockServer.getLoadScenarioReport("inventory-checked", "junit");
java.nio.file.Files.writeString(java.nio.file.Path.of("target/load-report.xml"), report);
assertFalse(report.contains("<failure"), report);
```

**JavaScript**

```javascript
const report = await mockServer.getLoadScenarioReport('inventory-checked');
expect(report.verdict).not.toBe('FAIL');
```

**Python**

```python
report = mock_server.get_load_scenario_report("inventory-checked")
assert report["verdict"] != "FAIL", report
```

**REST API**

```bash
curl -s "http://localhost:1080/mockserver/loadScenario/inventory-checked/report?format=junit" -o load-report.xml
curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked/report | jq -r .verdict
```

<!-- /tabs -->

Из shell опрашивайте, пока прогон не закончится, и превратите вердикт в код возврата:

```bash
until [ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .state)" != RUNNING ]; do sleep 1; done
[ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .verdict)" != FAIL ] || echo "load test failed"
```

### Отчёт

`GET /mockserver/loadScenario/<name>/report` отдаёт отчёт о прогоне в его текущем состоянии, пока он идёт, и в
итоговом, когда он закончился; для сценария, который никогда не запускался, отвечает `404`.

- **JSON**, по умолчанию: `scenario`, `runId`, `state`, `verdict`, `abortedByThreshold`; `timing` (`startedAtEpochMillis`,
  `endedAtEpochMillis`, `durationMillis`); `counts` (`requestsSent`, `succeeded`, `failed`, `droppedIterations`,
  `errorRate`); `latencyMillis` (`p50`, `p95`, `p99`, `p999`); `thresholdResults` и `checkResults`.
- **JUnit XML**, с `?format=junit`: `<testsuite name="load:<name>">` со счётчиками и перцентилями в `<properties>`,
  по одному `<testcase>` на каждый порог и каждую проверку, с `<failure>`, если она не выполнилась, и
  `<testcase name="run completed">`, который не проходит, если прогон завершился с вердиктом `FAIL`, был остановлен
  порогом или остановился с неудачными запросами. Для прогона выше:

```text
<testcase name="threshold: CHECK_FAILURE_RATE LESS_THAN 0.01">
  <failure message="observed 0.3333333333333333 LESS_THAN 0.01 not satisfied"/>
</testcase>
<testcase name="check: step 0 BODY_JSONPATH $.inStock GT 5" assertions="19">
  <failure message="19 of 19 evaluations failed"/>
</testcase>
<testcase name="run completed">
  <failure message="run finished with a FAIL threshold verdict"/>
  <system-out>requestsSent=19 succeeded=19 failed=0 errorRate=0 p95Millis=0 p99Millis=1</system-out>
</testcase>
```

### Целевые уровни обслуживания за прогон

При `sloTrackingEnabled=true` каждый ответ, полученный шагом нагрузки, также становится выборкой для
`PUT /mockserver/verifySLO` в области `FORWARD`, по целевому хосту, вместе с проксируемым трафиком сервера. После прогона
проверьте свои цели по окну, которое охватывает его и только его, чтобы остальной трафик не учитывался:

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 10,
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 200.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}' | jq '{result, sampleCount}'
```

Проверка отвечает `200` с `"result": "PASS"`, если цели выполнены, и `406` с `FAIL`, если нет. `upstreamHosts`
сужает её до названных вами хостов. `verifySLO` полностью описан в разделе [Chaos-тестирование](chaos-testing.md):
его окна, показатели и ответ.

## Создание сценария

Два endpoint'а пишут сценарий за вас, регистрируют его как `LOADED` и возвращают его, чтобы вы прочитали и поправили
его перед запуском. Ни один ничего не отправляет, и оба работают при выключенной нагрузочной генерации.

### По спецификации OpenAPI

`PUT /mockserver/loadScenario/generateFromOpenAPI` создаёт по одному шагу на каждую операцию спецификации, с примером
тела и его `Content-Type` для операции с телом, так же как [OpenAPI и WSDL](../../../guide/openapi.md) создаёт по ней ожидания.

| Поле | Обязательное | Смысл |
| --- | --- | --- |
| `name` | да | имя сценария |
| `specUrlOrPayload` | да | спецификация: встроенная (JSON или YAML), URL или путь к файлу |
| `target` | нет | `{ host, port, scheme }` для каждого шага; иначе первая запись `servers` спецификации; иначе у шагов только путь |
| `profile` | нет | профиль; 5 виртуальных пользователей на 30 секунд, если не указан |

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromOpenAPI -d '{
  "name": "inventory-api",
  "specUrlOrPayload": {
    "openapi": "3.0.0",
    "info": { "title": "Inventory", "version": "1" },
    "servers": [ { "url": "http://inventory.svc:8080" } ],
    "paths": { "/inventory/{sku}": { "get": {
      "operationId": "getStock",
      "parameters": [ { "name": "sku", "in": "path", "required": true, "schema": { "type": "string" } } ],
      "responses": { "200": { "description": "the stock" } }
    } } }
  }
}' | jq -c '.scenario.steps'
```

```text
[{"name":"getStock","request":{"method":"GET","path":"/inventory/{sku}","headers":{"Host":["inventory.svc:8080"]},"secure":false}}]
```

Путь сохраняет свой параметр: поправьте его или сделайте шаблоном, прежде чем запускать сценарий. Запрос без `name`
или `specUrlOrPayload`, спецификация, которая не разбирается или не содержит операций, либо некорректный сценарий
получают ответ `400`.

### По записанному трафику

`PUT /mockserver/loadScenario/generateFromRecording` создаёт сценарий из запросов, которые записал сервер, например из
настоящего трафика, который он проксировал ([Запись и воспроизведение](../../../guide/record-and-replay.md)): запишите, затем
воспроизведите форму трафика как нагрузку.

| `mode` | Шаги |
| --- | --- |
| `VERBATIM` (по умолчанию) | по одному на каждый записанный запрос, по порядку, с его собственными путём, заголовками и телом; `maxSteps` оставляет первые N |
| `TEMPLATIZED` | по одному на каждый маршрут (`/inventory/42` и `/inventory/7` — один маршрут, `GET /inventory/{id}`), самые частые первыми, каждый с числом своих запросов как `weight` и `stepSelection: WEIGHTED`, так что нагрузка повторяет записанную смесь |

Остальные поля: `name` (обязательное), `requestFilter` (матчер запросов: только запросы, которые он сопоставляет),
`maxSteps`, `target` (для каждого шага; иначе каждый запрос сохраняет своё назначение) и `profile` (5 виртуальных
пользователей на 30 секунд, если не указан). После прогонов выше записанные запросы склада дают один маршрут с весом:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromRecording -d '{
  "name": "replay-inventory",
  "mode": "TEMPLATIZED",
  "requestFilter": { "path": "/inventory/.*" }
}' | jq -c '[.scenario.steps[] | {name, weight}], .scenario.stepSelection'
```

Отсутствующий `name`, неизвестный `mode` или некорректный сценарий получают ответ `400`. Если ничего не записано
или ничего не подошло под фильтр, отвечает `409 Conflict`: сначала запишите трафик.

## Наблюдение за прогоном

`GET /mockserver/loadScenario/<name>` возвращает определение сценария, его состояние и статус текущего или последнего
прогона; `GET /mockserver/loadScenario` перечисляет все сценарии в поле `scenarios`. Статус:

| Поле | Смысл |
| --- | --- |
| `state` | `LOADED`, `PENDING`, `RUNNING`, `COMPLETED` или `STOPPED` |
| `stageIndex`, `stageType`, `currentTarget` | выполняемая стадия, её тип и то, к скольким виртуальным пользователям или к какой интенсивности она сейчас стремится |
| `currentVus` | выполняющиеся виртуальные пользователи |
| `requestsSent`, `succeeded`, `failed` | запросы на данный момент |
| `p50Millis`, `p95Millis`, `p99Millis`, `p999Millis` | перцентили задержки |
| `droppedIterations` | итерации, которые подошли по времени, но не были отправлены, потому что их удержал лимит |
| `verdict`, `abortedByThreshold`, `thresholdResults`, `checkResults` | [прошёл или не прошёл](#прошёл-или-не-прошёл-прогон) |
| `runId`, `startedAt`, `endedAt`, `elapsedMillis` | прогон |

**Задержка отсчитывается с момента, когда итерация должна была начаться**, а не с отправки запроса, поэтому время
ожидания свободного места «в полёте» или бюджета запросов в секунду учитывается, как учитывалось бы для настоящего
клиента, ждущего в очереди. Без этого генератор, отстающий на `RATE`-стадии, сообщает слишком низкую задержку и скрывает
очередь. Перцентили берутся из собственной гистограммы прогона, которая ведётся независимо от того, включены ли метрики.
`droppedIterations` больше нуля означает, что сценарий не выдержал запрошенную нагрузку.

### В дашборде

Раздел **Performance** [дашборда](dashboard.md) делает всё это без JSON. Ему нужен `loadGenerationEnabled=true`, а пока
флаг не установлен, он показывает, что нужно задать. В нём две вкладки над реестром:

- **Run & monitor** перечисляет каждый сценарий с его состоянием, отправленными запросами, долей ошибок и активными
  виртуальными пользователями, с кнопками Start, Stop, Edit и Remove. Для каждого выполняющегося сценария он показывает
  стадию, прошедшее время, активных виртуальных пользователей, отправленные, успешные и неудачные запросы, долю ошибок
  и p95, а также график запросов в секунду, виртуальных пользователей, запросов в полёте и p50, p95 и p99 за прогон
  по метрикам `mock_server_load_*` (нужен `metricsEnabled=true`).
- **Create / edit** собирает сценарий в форме: тип шаблона, метки, `maxRequests`, стадии и шаги (метод, путь, цель,
  шаблонные тело и заголовки, время на размышление). **Load** регистрирует сценарий, **Load & Run** ещё и запускает.
  Правка зарегистрированного сценария загружает его обратно в форму.

## Наблюдаемость и метрики

Каждый запрос, отправленный шагом нагрузки, измеряется метриками `mock_server_load_*`, которые сервер экспортирует
обоими способами, что и остальные свои метрики:

| Канал | Как включить | Как читать |
| --- | --- | --- |
| Prometheus | `metricsEnabled=true` | `GET /mockserver/metrics`, который отвечает `404`, пока метрики выключены |
| OpenTelemetry | `otelEndpoint` (коллектор, `http://collector:4318`) и `otelMetricsEnabled=true` | отправляется каждые `otelMetricsExportIntervalSeconds` (по умолчанию 60) в любой бэкенд OTLP |

Стройте графики рядом с метриками самого сервиса, чтобы можно было понять, чей всплеск задержки или ошибок — генератора
или сервиса. Оба канала настраиваются в разделе [Наблюдаемость](../../../guide/observability.md).

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="30ad24cf-ea8b-4889-bd6b-0acb29f81dc0",scenario="inventory-smoke",status_class="2xx",step="0"} 155.0
```

| Метрика | Тип | Что измеряет |
| --- | --- | --- |
| `mock_server_load_request_duration_seconds` | histogram | задержку каждого запроса, отсчитанную с момента, когда он должен был начаться |
| `mock_server_load_requests` | counter | завершённые запросы |
| `mock_server_load_request_bytes`, `mock_server_load_response_bytes` | counter | отправленные и полученные байты тела |
| `mock_server_load_iterations` | counter | завершённые итерации (метки `scenario`, `run_id`) |
| `mock_server_load_checks` | counter | вычисленные проверки (метки `scenario`, `run_id`, `step`, `outcome`) |
| `mock_server_load_throttled` | counter | запросы, удержанные лимитом; `reason` — `inflight_cap` или `rate_limit` |
| `mock_server_load_errors` | counter | неудачные запросы; `kind` — `timeout` (нет соединения или ответа вовремя), `connection` (иной сбой получения ответа), `blocked` (назначение, которое отклонили проверки пересылки, не отправлено), `http_5xx` или `render` (шаблон не отрисовался) |
| `mock_server_load_active_vus` | gauge | выполняющиеся виртуальные пользователи |
| `mock_server_load_inflight_requests` | gauge | запросы, ожидающие ответа |

Счётчик появляется, когда успел что-то посчитать, а Prometheus называет его с суффиксом `_total`
(`mock_server_load_errors_total`). Метрики по запросам несут шесть меток:

| Метка | Значение |
| --- | --- |
| `scenario` | имя сценария |
| `run_id` | UUID каждого запуска сценария, чтобы ряды одного прогона оставались отдельными |
| `step` | `name` шага, иначе его номер с 0 |
| `route` | `name` шага, иначе его путь с числами и UUID в виде `{id}` (`/inventory/{id}`) |
| `method` | метод запроса |
| `status_class` | `2xx`, `3xx`, `4xx`, `5xx` или `unknown`, если ответа не было |

### Собственные метки

`labels` у сценария и у шага (побеждает метка шага для этого шага) добавляют ваши измерения, например команду или
окружение. Prometheus фиксирует метки метрики при её первой регистрации, поэтому показывает только имена меток из
`loadGenerationMetricLabels`, заданного при старте (`MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team`); OpenTelemetry
получает каждую метку как атрибут:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-labelled",
  "labels": { "team": "fulfilment", "env": "staging" },
  "maxRequests": 5,
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 1000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-labelled" }'
sleep 1
curl -s http://localhost:1080/mockserver/metrics | grep 'scenario="inventory-labelled"' | grep -c 'team="fulfilment"'
```

### Exemplars

Если запрос шага несёт корректный заголовок W3C `traceparent`, фиксированный или шаблонный, гистограмма задержек
сохраняет его trace id как exemplar, и всплеск задержки в Grafana ведёт к трассе запроса в нём.

### Запросы

```text
# p95 latency of each run
histogram_quantile(0.95, sum by (le, scenario, run_id) (rate(mock_server_load_request_duration_seconds_bucket[1m])))

# failed requests a second, by kind
sum by (kind) (rate(mock_server_load_errors_total[1m]))

# is a cap holding the scenario back?
sum by (reason) (rate(mock_server_load_throttled_total[1m]))
```

### Журнал событий

`loadGenerationSuppressEventLog` (по умолчанию `true`) читается и сообщается, но ничего не меняет: запросы, которые
отправляет сценарий, не попадают в журнал событий отправляющего сервера, а запрос на собственный порт сервера
принимается и записывается, как любой другой.

## Защитные лимиты

Нагрузочная генерация ограничена, чтобы сценарий не мог перегрузить отправляющий его сервер или его машину. Сценарий,
который просит больше лимита, отклоняется с `400` и сообщением с названием лимита; лимиты на отправку удерживают запросы
и засчитывают их как пропущенные и throttled. Поднимайте лимит осознанно, на экземпляре, который больше ничем не занят
([Производительность нагрузочной генерации](../../../guide/load-injection-performance.md)).

| Лимит | Свойство | По умолчанию | Когда применяется |
| --- | --- | --- | --- |
| запуск прогонов вообще | `loadGenerationEnabled` | `false` | `start` отвечает `403` |
| одновременно выполняющиеся сценарии (`PENDING` и `RUNNING`) | `loadGenerationMaxConcurrentScenarios` | 10 | `start` отвечает `400` |
| виртуальные пользователи | `loadGenerationMaxVirtualUsers` | 50 | при регистрации; по умолчанию `maxVus` `RATE`-стадии |
| интенсивность прибытия `RATE`-стадии | `loadGenerationMaxRate` | 5000 в секунду | при регистрации |
| стадии | `loadGenerationMaxStages` | 20 | при регистрации |
| шаги | `loadGenerationMaxSteps` | 50 | при регистрации |
| общая длительность стадий | `loadGenerationMaxDurationMillis` | 3 600 000 (час) | при регистрации |
| запросы в полёте, на прогон | `loadGenerationMaxInFlightRequests` | 200 | при отправке: throttled, `inflight_cap` |
| запросы в секунду, на прогон | `loadGenerationMaxRequestsPerSecond` | 500 | при отправке: throttled, `rate_limit` |

## Справочник

### Endpoint'ы

Каждый endpoint входит в control plane и требует учётные данные, когда включена [аутентификация
control plane](control-plane-auth.md).

| Метод и путь | Действие | Ответ |
| --- | --- | --- |
| `PUT /mockserver/loadScenario` | регистрирует сценарий или заменяет сценарий с тем же именем | `200` `{ status: "loaded", name, state }`; `400`, если некорректен |
| `GET /mockserver/loadScenario` | перечисляет все сценарии с их статусом | `200` `{ scenarios: [ … ] }` |
| `GET /mockserver/loadScenario/<name>` | один сценарий: определение, состояние, статус | `200`; `404`, если не зарегистрирован |
| `GET /mockserver/loadScenario/<name>/report` | отчёт о прогоне; `?format=junit` для JUnit XML | `200`; `404`, если не запускался |
| `PUT /mockserver/loadScenario/start` | запускает `{ name }` или `{ names: [ … ] }` | `200` с состоянием каждого имени; `403` при выключенной нагрузочной генерации; `404` для неизвестного имени; `400` сверх лимита одновременных |
| `PUT /mockserver/loadScenario/stop` | останавливает `{ name }`, `{ names }`, `{ all: true }` или все при пустом теле | `200` с состоянием каждого имени |
| `DELETE /mockserver/loadScenario/<name>` | останавливает и удаляет один сценарий | `200` |
| `DELETE /mockserver/loadScenario` | останавливает и удаляет все сценарии | `200` |
| `PUT /mockserver/loadScenario/generateFromOpenAPI` | [создаёт](#по-спецификации-openapi) и регистрирует сценарий | `200` со сценарием; `400` |
| `PUT /mockserver/loadScenario/generateFromRecording` | [создаёт](#по-записанному-трафику) и регистрирует сценарий | `200` со сценарием; `400`; `409`, если ничего не записано |

### Сценарий

| Поле | Обязательное | Смысл |
| --- | --- | --- |
| `name` | да | ключ реестра; в статусе, метриках и логе |
| `steps` | да | [шаги](#шаг), не больше `loadGenerationMaxSteps` |
| `profile` | да | `stages` или [`shape`](#именованные-формы) |
| `startDelayMillis` | нет | ожидание после `start` перед первой итерацией (всё это время `PENDING`); по умолчанию 0 |
| `templateType` | нет | `VELOCITY` (по умолчанию) или `MUSTACHE` для каждого шага |
| `maxRequests` | нет | завершить прогон после стольких запросов |
| `labels` | нет | [собственные метки метрик](#собственные-метки) |
| `thresholds`, `abortOnFail`, `abortGraceMillis` | нет | [прошёл или не прошёл](#пороги) |
| `pacing` | нет | `{ mode, value }`: [темп](#темп-и-время-на-размышление) |
| `feeder` | нет | `{ rows }` или `{ data, format }` со `strategy`: [строки тестовых данных](#подача-строк-тестовых-данных) |
| `stepSelection` | нет | `SEQUENTIAL` (по умолчанию) или `WEIGHTED`: [смесь запросов](#смесь-запросов) |

### Шаг

| Поле | Смысл |
| --- | --- |
| `request` | запрос, как в ожидании; `path`, `body` и значения заголовков — шаблоны; `socketAddress` или `Host` [направляет его](#направьте-шаги-на-свой-сервис) |
| `thinkTime` | `{ timeUnit, value }`: ожидание после шага |
| `name` | имя шага, его метки `step` и `route` |
| `labels` | метки метрик для этого шага поверх меток сценария |
| `captures` | `[{ name, source, expression, defaultValue }]`: [передать значение дальше](#передача-значения-от-шага-к-шагу) |
| `checks` | `[{ source, headerName, jsonPath, comparator, value }]`: [проверка ответов](#проверка-ответов) |
| `weight` | доля шага при `WEIGHTED`; по умолчанию 1 |

### Стадия

| Поле | Смысл |
| --- | --- |
| `type` | `VU`, `RATE` или `PAUSE` |
| `durationMillis` | длина стадии, больше 0 |
| `vus`; `startVus`, `endVus` | `VU`: удержание или наращивание |
| `rate`; `startRate`, `endRate` | `RATE`: удержание или наращивание, в итерациях в секунду |
| `curve` | форма наращивания: `LINEAR`, `QUADRATIC`, `EXPONENTIAL` |
| `maxVus` | `RATE`: наибольшее число виртуальных пользователей для её итераций; по умолчанию `loadGenerationMaxVirtualUsers` |

### Конфигурация

Каждое свойство — `mockserver.<name>` как системное свойство и `MOCKSERVER_<NAME>` в окружении
(`MOCKSERVER_LOAD_GENERATION_ENABLED`); все способы их задать описаны в разделе [Конфигурация](configuration.md). Помимо
[лимитов](#защитные-лимиты):

| Свойство | По умолчанию | Действие |
| --- | --- | --- |
| `loadGenerationMetricLabels` | пусто | имена меток из `labels`, которые показывает Prometheus, через запятую; задавайте до первого прогона |
| `loadScenarioInitializationJsonPath` | пусто | JSON-файл со сценариями, регистрируемыми при старте |
| `loadGenerationSuppressEventLog` | `true` | [не действует](#журнал-событий) |
| `metricsEnabled`, `otelEndpoint`, `otelMetricsEnabled` | выкл. | [метрики](#наблюдаемость-и-метрики) |
| `sloTrackingEnabled` | `false` | записывать выборки, которые читает [`verifySLO`](#целевые-уровни-обслуживания-за-прогон) |
