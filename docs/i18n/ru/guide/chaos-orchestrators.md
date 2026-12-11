# Оркестраторы хаоса

<!-- languages:begin -->
[English](../../../guide/chaos-orchestrators.md) · **Русский** · [中文](../../zh/guide/chaos-orchestrators.md) · [Español](../../es/guide/chaos-orchestrators.md)
<!-- languages:end -->
<!-- translation of docs/guide/chaos-orchestrators.md: 4271090cccb0 -->

Эксперимент по хаос-тестированию намеренно ломает зависимость и проверяет, справляется ли с этим ваше приложение. Если
mock-server стоит на пути к зависимости ([Chaos-прокси в Kubernetes](../../../guide/chaos-kubernetes.md)), один HTTP-вызов ломает её,
а другой чинит, поэтому эксперимент может вести любой инструмент, умеющий отправить HTTP-запрос или выполнить шаг в
оболочке: Chaos Toolkit, AWS Fault Injection Service, Azure Chaos Studio, LitmusChaos, конвейер CI или задание cron.
Расписание ведёт инструмент; сбой применяет mock-server.

Примеры на этой странице ломают `payments.svc` — платёжный сервис, который приложение оформления заказа вызывает через
mock-server, — и проверяют, что оформление заказа остаётся работоспособным.

Chaos-профиль хоста применяется к запросам, которые forward-ожидание отправляет дальше на этот хост (хост определяется по
заголовку `Host`), если у самого ожидания нет своего `chaos`. Запросы, которым не соответствует ни одно ожидание и
которые проходят насквозь, не затрагиваются. Поэтому в mock-server есть ожидание, пересылающее платёжные вызовы
настоящему сервису:

```json expectation
{
  "httpRequest": { "headers": { "Host": ["payments.svc"] } },
  "httpForward": { "host": "payments.svc", "port": 80, "scheme": "HTTP" }
}
```

```mermaid
sequenceDiagram
    accTitle: Оркестратор внедряет сбой, опрашивает приложение и отменяет сбой
    participant O as Оркестратор
    participant M as mock-server
    participant A as Приложение оформления заказа
    O->>M: PUT /mockserver/serviceChaos (payments.svc, ttlMillis)
    M-->>O: 200 registered
    O->>A: проверка стабильного состояния
    A->>M: POST payments.svc/charges
    M-->>A: 503 для 30% запросов, с задержкой 500 мс
    A-->>O: по-прежнему 200
    O->>M: PUT /mockserver/serviceChaos (remove)
    M-->>O: 200 removed
```

## Внедрить, проверить, отменить

Любой эксперимент — это одни и те же три шага к `PUT /mockserver/serviceChaos`.

**Внедрить.** Зарегистрируйте chaos-профиль для хоста зависимости со временем жизни. Этот профиль отвечает `503` на 30%
запросов к `payments.svc` и задерживает их на 500 мс, не дольше пяти минут:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "payments.svc",
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  },
  "ttlMillis": 300000
}'
```

```text
{
  "status" : "registered",
  "host" : "payments.svc",
  "ttlMillis" : 300000
}
```

**Проверить.** Оркестратор выполняет проверки стабильного состояния против приложения: отвечает ли оформление заказа,
пока платежи падают, — благодаря повторным попыткам, запасному варианту или предохранителю (circuit breaker)?

**Отменить.** Удалите профиль:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "host": "payments.svc", "remove": true }'
```

`{ "clear": true }` вместо `host` и `remove` удаляет профили всех хостов.

### Всегда задавайте время жизни

Оркестраторы падают, истекают по тайм-ауту, отменяются и пропускают откат. С `ttlMillis` mock-server сам удаляет
профиль, когда с его регистрации прошло столько миллисекунд, так что неудавшийся эксперимент не оставит зависимость
сломанной. Задайте значение, равное запланированной длительности эксперимента или чуть больше. Во всех рецептах ниже оно
задано.

### Один вызов на кластер

Когда mock-server работает кластером с реплицируемым состоянием ([Централизованное развёртывание](../../../guide/centralised-deployment.md)),
профиль, зарегистрированный на любом узле, действует на всех, а его удаление или истечение времени жизни убирает его
везде. Оркестратор обращается к одному узлу.

### С аутентификацией control plane

Когда control plane требует учётных данных ([Аутентификация control plane](../../../guide/control-plane-auth.md)), их требует и
`/mockserver/serviceChaos`. Передайте то же, что и в остальных вызовах control plane: клиентский сертификат или
`Authorization: Bearer <token>`.

## Chaos Toolkit

В эксперименте [Chaos Toolkit](https://chaostoolkit.org) эти три шага встроены: `method` внедряет,
`steady-state-hypothesis` проверяет, `rollbacks` отменяют. Вызовы делает его встроенный провайдер `http`, а заголовок
`Content-Type: application/json` заставляет его отправить `arguments` как тело JSON:

```json
{
  "title": "Checkout survives a flaky payment service",
  "description": "30% of payment calls fail with 503 and all are 500 ms late; checkout must stay healthy",
  "steady-state-hypothesis": {
    "title": "Checkout answers 200",
    "probes": [
      {
        "type": "probe",
        "name": "checkout-health",
        "tolerance": 200,
        "provider": { "type": "http", "url": "http://checkout:8080/health", "method": "GET" }
      }
    ]
  },
  "method": [
    {
      "type": "action",
      "name": "break-payments",
      "provider": {
        "type": "http",
        "url": "http://mock-server:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": {
          "host": "payments.svc",
          "chaos": {
            "errorStatus": 503,
            "errorProbability": 0.3,
            "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
          },
          "ttlMillis": 300000
        }
      },
      "pauses": { "after": 60 }
    }
  ],
  "rollbacks": [
    {
      "type": "action",
      "name": "heal-payments",
      "provider": {
        "type": "http",
        "url": "http://mock-server:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": { "host": "payments.svc", "remove": true }
      }
    }
  ]
}
```

## AWS Fault Injection Service

В [AWS FIS](https://docs.aws.amazon.com/fis/) нет действия, отправляющего HTTP-запрос, поэтому выполните вызов как
команду SSM `AWS-RunShellScript` на экземпляре, которому доступен mock-server. Условие остановки или окончание
`duration` действия не отменяет уже выполненную команду: её отменяет время жизни. Сделайте их одинаковой длины, здесь —
пять минут (`PT5M`, `300000`):

```json
{
  "description": "Break payments.svc through mock-server for 5 minutes",
  "actions": {
    "break-payments": {
      "actionId": "aws:ssm:send-command",
      "parameters": {
        "documentArn": "arn:aws:ssm:us-east-2::document/AWS-RunShellScript",
        "duration": "PT5M",
        "documentParameters": "{\"commands\":[\"curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\\\"host\\\":\\\"payments.svc\\\",\\\"chaos\\\":{\\\"errorStatus\\\":503,\\\"errorProbability\\\":0.3},\\\"ttlMillis\\\":300000}'\"]}"
      },
      "targets": { "Instances": "chaos-runner" }
    }
  },
  "targets": {
    "chaos-runner": {
      "resourceType": "aws:ec2:instance",
      "resourceTags": { "Role": "chaos-runner" },
      "selectionMode": "ALL"
    }
  },
  "stopConditions": [
    { "source": "aws:cloudwatch:alarm", "value": "arn:aws:cloudwatch:us-east-2:111122223333:alarm:checkout-errors" }
  ],
  "roleArn": "arn:aws:iam::111122223333:role/fis-chaos-runner"
}
```

## Azure Chaos Studio

В [Azure Chaos Studio](https://learn.microsoft.com/azure/chaos-studio/) тоже нет сбоя, отправляющего HTTP-запрос.
Сделайте вызов в шаге вокруг эксперимента: в runbook Azure Automation, в Logic App или в задаче конвейера. Время жизни
страхует на случай, когда runbook или конвейер так и не дошёл до очистки.

Runbook Azure Automation на PowerShell:

```powershell
Invoke-RestMethod -Method Put `
  -Uri "http://mock-server:1080/mockserver/serviceChaos" `
  -ContentType "application/json" `
  -Body '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
```

Шаг конвейера в Azure Pipelines или GitHub Actions:

```yaml
- script: |
    curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos \
      -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
  displayName: Break payments.svc for 5 minutes
```

## LitmusChaos

В [LitmusChaos](https://litmuschaos.io) весь эксперимент могут выполнить пробы: `cmdProbe` в режиме `SOT` (начало
теста) внедряет, `httpProbe` в режиме `Continuous` проверяет, а `cmdProbe` в режиме `EOT` (конец теста) отменяет. Время
жизни страхует на случай, когда под эксперимента вытеснен до своей пробы `EOT`:

```yaml
probe:
  - name: break-payments
    type: cmdProbe
    mode: SOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\"host\":\"payments.svc\",\"chaos\":{\"errorStatus\":503,\"errorProbability\":0.3},\"ttlMillis\":300000}'"
      source:
        image: "curlimages/curl:8.11.1"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
  - name: checkout-health
    type: httpProbe
    mode: Continuous
    httpProbe/inputs:
      url: "http://checkout:8080/health"
      method:
        get:
          criteria: "=="
          responseCode: "200"
    runProperties:
      probeTimeout: 5s
      interval: 5s
  - name: heal-payments
    type: cmdProbe
    mode: EOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\"host\":\"payments.svc\",\"remove\":true}'"
      source:
        image: "curlimages/curl:8.11.1"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
```

## Из конвейера, cron или нагрузочного теста

Поскольку один вызов внедряет самоустраняющийся сбой, платформа хаоса не нужна: учения (game day) может провести задание
cron, конвейер CI, `setup()` в k6, состояние AWS Step Functions или стенд нагрузочного тестирования. Этот пример ломает
половину платежей на десять минут, каждый — с задержкой в секунду:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "payments.svc",
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.5,
    "latency": { "timeUnit": "MILLISECONDS", "value": 1000 }
  },
  "ttlMillis": 600000
}'
```

## Что сейчас действует

`GET /mockserver/serviceChaos` перечисляет все хосты с профилем и оставшееся у каждого время:

```bash
curl -s http://localhost:1080/mockserver/serviceChaos
```

```text
{
  "services" : {
    "payments.svc" : {
      "errorProbability" : 0.5,
      "errorStatus" : 503,
      "latency" : {
        "timeUnit" : "MILLISECONDS",
        "value" : 1000
      }
    }
  },
  "ttlRemainingMillis" : {
    "payments.svc" : 599955
  }
}
```

При `metricsEnabled=true` показатель `mock_server_active_service_chaos` (gauge) считает действующие профили по
внедряемому сбою; его метка `fault_type` принимает одно из значений `error`, `latency`, `drop`, `slow`, `truncate`,
`malformed`, `quota` и `graphql`. Профиль и с ошибкой, и с задержкой учитывается в двух сериях. Каждая серия возвращается
к 0, когда профили удаляются или истекают, поэтому `sum(mock_server_active_service_chaos) > 0` годится как оповещение об
эксперименте, который всё ещё идёт. Вкладка Chaos в [панели управления](../../../guide/dashboard.md) показывает те же профили и
позволяет регистрировать и удалять их вручную.

Уберите за собой после последнего примера:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## Справочник

`PUT /mockserver/serviceChaos` принимает одно из:

| Тело | Действие | Ответ |
| --- | --- | --- |
| `{ "host": "…", "chaos": { … }, "ttlMillis": n }` | регистрирует профиль для хоста, заменяя прежний; `ttlMillis` необязателен | `{ "status": "registered", "host": "…", "ttlMillis": n }` |
| `{ "host": "…", "remove": true }` | удаляет профиль хоста | `{ "status": "removed", "host": "…" }` |
| `{ "clear": true }` | удаляет все профили | `{ "status": "cleared" }` |

`GET /mockserver/serviceChaos` отвечает полями `services` (профиль каждого хоста) и `ttlRemainingMillis` (оставшееся
время жизни каждого хоста). Сброс сервера (`PUT /mockserver/reset`) удаляет все профили. Поля профиля и то, как
chaos уровня сервиса применяется к запросам, описаны на странице [Хаос-тестирование](chaos-testing.md).
