# Управление часами

<!-- languages:begin -->
[English](../../../guide/clock-control.md) · **Русский** · [中文](../../zh/guide/clock-control.md) · [Español](../../es/guide/clock-control.md)
<!-- languages:end -->
<!-- translation of docs/guide/clock-control.md: ae8208bd9234 -->

Ответ с текущим временем или ожидание, которое перестаёт отвечать через несколько минут, ставят тест в зависимость от
момента его запуска. Часы сервера можно остановить на выбранном моменте и по команде переводить вперёд, так что такой тест
получает одни и те же ответы каждый раз и не ждёт, пока пройдут минуты.

В примерах на этой странице имитируется сервис акций магазина. Акция отвечает временем проверки и концом срока действия,
через сутки; флеш-распродажа длится всего пять минут. Тест останавливает часы за минуту до полуночи 31 марта 2026 года.

```mermaid
stateDiagram-v2
    accTitle: Часы сервера идут в реальном времени, пока их не заморозили
    accDescr: Freeze останавливает часы на выбранном моменте; advance переводит остановленные часы вперёд, а идущие сначала останавливает; reset возвращает их к реальному времени.
    [*] --> Real: сервер запускается
    Real --> Frozen: freeze
    Real --> Frozen: advance (останавливает сейчас, затем переводит)
    Frozen --> Frozen: freeze снова или advance
    Frozen --> Real: сброс часов
```

## Заморозить часы

Заморозьте их на моменте, записанном в ISO-8601. Без момента часы остановятся в тот миг, когда придёт запрос.

<!-- tabs -->

**Java**

```java
import java.time.Instant;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.freezeClock(Instant.parse("2026-03-31T23:59:00Z"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.freezeClock('2026-03-31T23:59:00Z');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.freeze_clock("2026-03-31T23:59:00Z")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{
  "action": "freeze",
  "instant": "2026-03-31T23:59:00Z"
}'
```

<!-- /tabs -->

Сервер отвечает временем, которое теперь показывают его часы:

```text
{
  "status" : "freeze",
  "currentInstant" : "2026-03-31T23:59:00Z",
  "currentEpochMillis" : 1775001540000
}
```

[Шаблон ответа](../../../guide/response-templates.md) читает остановленные часы. Это ожидание отвечает временем проверки и сроком действия
в один день от него:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/promotions/42" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 200, \"body\": {\"sku\": \"42\", \"checkedAt\": \"$!now_iso_8601\", \"validUntil\": \"$dates.plusDays(1)\"}}"
  }
}'
```

Сколько бы раз ни запускался тест, ответ один и тот же:

```bash
curl -s http://localhost:1080/promotions/42
```

```text
{
  "sku" : "42",
  "checkedAt" : "2026-03-31T23:59:00Z",
  "validUntil" : "2026-04-01T23:59:00Z"
}
```

## Перевести вперёд

Флеш-распродажа — это ожидание, которое живёт пять минут. Его время жизни отсчитывается по часам сервера, от момента
создания. Отправьте его как любое ожидание (`PUT /mockserver/expectation`):

```json expectation
{
  "httpRequest": { "path": "/promotions/flash-sale" },
  "httpResponse": { "body": "20% off everything" },
  "timeToLive": { "timeUnit": "MINUTES", "timeToLive": 5 }
}
```

Пока часы стоят, распродажа идёт:

```bash
curl -s http://localhost:1080/promotions/flash-sale
```

Вместо того чтобы ждать, переведите часы на шесть минут вперёд. Сдвиг задаётся в миллисекундах в REST API и в клиентах Node и
Python и значением `Duration` в Java:

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.advanceClock(Duration.ofMinutes(6));
```

**JavaScript**

```javascript
await mockServer.advanceClock(6 * 60 * 1000);
```

**Python**

```python
mock_server.advance_clock(6 * 60 * 1000)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{
  "action": "advance",
  "durationMillis": 360000
}'
```

<!-- /tabs -->

```text
{
  "status" : "advance",
  "currentInstant" : "2026-04-01T00:05:00Z",
  "currentEpochMillis" : 1775001900000
}
```

Распродажа закончилась, а даты акции сдвинулись вместе с часами:

```bash status=404,200
curl -s -i http://localhost:1080/promotions/flash-sale
curl -s http://localhost:1080/promotions/42
```

Сдвиг идущих часов сначала останавливает их на текущем времени, затем переводит, так что в обоих случаях после него часы
заморожены.

## Узнать, какое время у сервера

Чтение часов показывает, заморожены ли они:

<!-- tabs -->

**Java**

```java
String clock = mockServer.clockStatus();
```

**JavaScript**

```javascript
const clock = await mockServer.clockStatus();
```

**Python**

```python
clock = mock_server.clock_status()
```

**REST API**

```bash
curl -s http://localhost:1080/mockserver/clock
```

<!-- /tabs -->

```text
{
  "currentInstant" : "2026-04-01T00:05:00Z",
  "currentEpochMillis" : 1775001900000,
  "frozen" : true
}
```

Клиент Java возвращает этот JSON строкой; клиенты Node и Python возвращают его уже разобранным.

## Назад к реальному времени

<!-- tabs -->

**Java**

```java
mockServer.resetClock();
```

**JavaScript**

```javascript
await mockServer.resetClock();
```

**Python**

```python
mock_server.reset_clock()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

<!-- /tabs -->

В ответе `"status" : "reset"` и реальное время.

> [!WARNING]
> [Сброс сервера](clearing-and-resetting.md) оставляет часы как есть. Тест, замораживающий часы, сбрасывает их сам, когда
> заканчивается, иначе следующий тест на том же сервере пойдёт с замороженным временем.

## Что приводится в движение часами

Часы сервера задают время для:

- помощников даты и времени в [шаблонах ответов](../../../guide/response-templates.md): `now`, `now_iso_8601`, `now_epoch`,
  `now_rfc_1123` и `dates`;
- времени жизни [ожиданий](creating-expectations.md): ожидание, созданное при замороженных часах, истекает, когда часы
  переведены за его конец, и никогда, пока часы стоят;
- автоматического выключателя перенаправляемых запросов и таймеров экспериментов [chaos](chaos-testing.md).

Всё остальное идёт по реальному времени: отметки времени записанных запросов и журнала событий, а также токены и
утверждения, которые выдают имитируемые провайдеры идентификации ([OAuth2 и OIDC](../../../guide/oauth2.md), [SAML](../../../guide/saml.md)).

Часы у каждого сервера свои. Два сервера, запущенные в одном процессе теста, имеют каждый свои часы, так что заморозка
одного не останавливает другой.

## Справочник

### `PUT /mockserver/clock`

| Поле | Используется с | Значение |
| --- | --- | --- |
| `action` | всеми | `freeze`, `advance` или `reset` |
| `instant` | `freeze` | момент ISO-8601, на котором остановиться, например `2026-03-31T23:59:00Z`; если не указан, текущее время |
| `durationMillis` | `advance` | на сколько перевести часы, положительное число миллисекунд |

Ответ — `200` с полями `status` (действие), `currentInstant` и `currentEpochMillis`. Запрос, который сервер не может
использовать, получает `400` с полем `error`:

| Запрос | `error` |
| --- | --- |
| неизвестный `action` | `unknown action 'rewind', must be one of: freeze, advance, reset` |
| `instant` не в формате ISO-8601 | `invalid 'instant' value, must be ISO-8601 format (e.g. 2024-01-01T00:00:00Z)` |
| `advance` без положительного `durationMillis` | `'durationMillis' must be a positive number` |

### `GET /mockserver/clock`

`200` с полями `currentInstant`, `currentEpochMillis` и `frozen`. Для обоих вызовов нужны
[учётные данные control plane](control-plane-auth.md), когда они включены.

### Вызовы в каждом клиенте

| Клиент | Заморозить | Перевести | Сбросить | Прочитать |
| --- | --- | --- | --- | --- |
| Java | `freezeClock(Instant)`, `freezeClock()` | `advanceClock(Duration)` | `resetClock()` | `clockStatus()` |
| JavaScript | `freezeClock(instant?)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
| Python, Ruby | `freeze_clock(instant=None)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| Go | `FreezeClock(instant)`, `""` для текущего | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| .NET | `FreezeClock(instant?)` | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| Rust | `freeze_clock(Option<&str>)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| PHP | `freezeClock(?string)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
