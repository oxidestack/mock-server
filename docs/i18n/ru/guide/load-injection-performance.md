# Производительность подачи нагрузки

<!-- languages:begin -->
[English](../../../guide/load-injection-performance.md) · **Русский** · [中文](../../zh/guide/load-injection-performance.md) · [Español](../../es/guide/load-injection-performance.md)
<!-- languages:end -->
<!-- translation of docs/guide/load-injection-performance.md: 27ad0cd83ba6 -->

Сколько нагрузки может отправить один mock-server своими [сценариями нагрузки](load-injection.md), как измерить это для
вашего сценария и как отправить больше, запустив несколько экземпляров рядом. Проект пока не публиковал для этого
цифру: страница [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) измеряет, как сервер отвечает на
запросы, а не как отправляет их. Здесь описан метод.

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

| Страница | На какой вопрос отвечает |
| --- | --- |
| [Производительность](../../../guide/performance.md) | Сколько трафика выдерживает один экземпляр, **обслуживая** его как заглушка? |
| [Подача нагрузки](load-injection.md) | Как **отправить** нагрузку из сервера? |
| Производительность подачи нагрузки (эта страница) | Сколько нагрузки сервер может **отправить** и как это масштабируется? |

Примеры следуют за командой, которой нужно узнать, сколько запросов в секунду выдерживает сервис инвентаря на
`GET /inventory/42`, а значит, сколько инжекторов нужно, чтобы достичь цели.

## Что ограничивает один экземпляр

Экземпляр отправляет запросы сценария до первого из трёх пределов:

1. **Его защитные лимиты.** Каждый экземпляр запускается с низкими лимитами, чтобы запуск нагрузки не мог перегрузить
   сервер, который при этом отвечает и на мок-трафик: 500 запросов в секунду и 200 запросов «в полёте» на каждый запуск,
   50 виртуальных пользователей, интенсивность поступления 5000 итераций в секунду. Итерация, которую лимит
   сдерживает, считается пропущенной.
2. **Его процессор.** Когда лимиты подняты, потолок задаёт собственная работа экземпляра по построению и отправке
   запросов. Он делит свои рабочие потоки, по одному на процессор, со всем остальным, что обслуживает.
3. **Цель или сеть.** За этой точкой повышение интенсивности поступления не добавляет запросов: цель или канал между
   ними насытились, и нагрузочный тест нашёл то, что искал.

По мере роста заданной интенсивности достигнутая растёт вместе с ней до потолка экземпляра, а затем остаётся ровной.
Более тяжёлый запрос упирается в потолок раньше: больше или шаблонизированное тело, несколько шагов в итерации,
захваты (captures) и источники данных (feeders), TLS до цели. Реальная задержка у цели также увеличивает число запросов
в полёте (`в полёте ≈ интенсивность × задержка`), а с ним и память: рассчитайте под это лимит запросов в полёте.

## Измерьте свой сценарий

Запустите свой сценарий против цели, которая никогда не станет узким местом, узнайте, сколько запросов отправил один
экземпляр, и проверьте, что ничего не было сдержано и не завершилось ошибкой. Здесь сервер сам является своей целью,
поэтому запуск помещается на одной машине: шаг отправляется на его `socketAddress`, если он есть, иначе на хост и порт
его заголовка `Host`, иначе на `localhost` порт 80; поэтому этот шаг называет `localhost:1080`.
Начните с ожидания, в которое будут попадать шаги:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Затем зарегистрируйте сценарий, который отправляет `GET /inventory/42` с частотой 20 итераций в секунду в течение трёх
секунд, и запустите его. Сервер должен работать с `loadGenerationEnabled=true` (`MOCKSERVER_LOAD_GENERATION_ENABLED=true`):

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-calibration",
  "profile": { "stages": [ { "type": "RATE", "rate": 20, "durationMillis": 3000 } ] },
  "steps": [
    { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } }
  ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-calibration" }'
sleep 4
```

Когда он завершится, в его отчёте будут число отправленных запросов, ошибки, пропущенные итерации и длительность:

```bash
curl -s http://localhost:1080/mockserver/loadScenario/inventory-calibration/report | jq '{timing, counts}'
```

```text
{
  "timing": {
    "startedAtEpochMillis": 1796163368261,
    "endedAtEpochMillis": 1796163371264,
    "durationMillis": 3003
  },
  "counts": {
    "requestsSent": 58,
    "succeeded": 58,
    "failed": 0,
    "droppedIterations": 0,
    "errorRate": 0.0
  }
}
```

Достигнутая интенсивность — это `requestsSent`, делённое на `durationMillis`: здесь 58 запросов за 3 секунды, около 20 в
секунду, как и просила стадия. Метрики считают те же запросы по сценарию, маршруту, классу статуса и запуску:

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="89978e95-a24b-48a1-8fd5-ea96ed8a3613",scenario="inventory-calibration",status_class="2xx",step="0"} 58.0
```

`mock_server_load_throttled_total` и `mock_server_load_errors_total` появляются, когда что-то было сдержано или
завершилось ошибкой; в чистом запуске нет ни той, ни другой.

Чтобы найти потолок, повышайте `rate` стадии от запуска к запуску и записывайте каждый результат:

| Заданная интенсивность (запр./с) | Достигнутая интенсивность (запр./с) | CPU инжектора | Сдержано | Ошибки |
| --- | --- | --- | --- | --- |
| | | | | |

Запуск засчитывается, только если `throttled` и `errors` остаются нулевыми: запуск, в котором что-то сдерживалось,
измерил лимит, а не экземпляр. Наибольшая достигнутая интенсивность при обоих нулях — это потолок для этого сценария, на
этой машине, с этими ядрами.

### Как измерять всерьёз

Запуск выше лишь показывает, что именно считывать. Для цифры, на которую можно опереться при расчётах:

- **Отдельная цель, которая поглощает всё**: экземпляр mock-server на собственных ядрах или собственной машине с одним
  ожиданием, отвечающим `200`, либо маршрут Envoy `direct_response`. Она должна принимать намного больше, чем отправляют
  инжекторы, чтобы ровная линия была пределом инжектора.
- **Лимиты, поднятые заметно выше интенсивности**, как в разделе [Поднимите лимиты](#поднимите-лимиты).
- **Фиксированное, но меняемое число ядер**: запускайте инжектор с `docker run --cpus 1`, затем 2, 4 и 8 и каждый раз
  записывайте потолок и использованные ядра. Это покажет, стоит ли давать экземпляру больше ядер или запускать больше
  экземпляров.
- **Сверка со счётчиком цели**: число запросов, полученных целью (`mock_server_requests_received_total`, когда цель —
  mock-server), должно равняться числу запросов, отправленных инжекторами.
- **Тёплый пул соединений** (`forwardConnectionPoolKeepAlive=true`, ниже), когда интенсивность высока.
- **Та же упаковка, что в production**: экземпляр на хосте в одиночку отправляет больше, чем делящий хост с другими.

## Поднимите лимиты

Лимиты — это защитные ограничения, которые на выделенном инжекторе поднимают намеренно. Первые два сдерживают запросы в
момент отправки; два других ограничивают то, что сценарий вправе запросить, и сценарий, запрашивающий больше, отклоняется
при регистрации:

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_LOAD_GENERATION_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS=5000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_RATE=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS=2000 \
  -e MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE=true \
  quay.io/oxidestack/mock-server:9.2.1
```

| Переменная окружения | По умолчанию | Что ограничивает |
| --- | --- | --- |
| `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | `500` | запросы в секунду, отправляемые одним запуском |
| `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | `200` | запросы одного запуска, одновременно ожидающие ответа |
| `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | `5000` | интенсивность поступления, которую может запросить стадия `RATE`, в итерациях в секунду |
| `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | `50` | виртуальные пользователи, которых может запросить стадия `VU` |
| `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | `false` | не лимит: см. ниже |

Запросы к цели используют пул соединений, но по умолчанию для каждой цели сохраняется лишь 8 простаивающих соединений, а
запуск с сотнями запросов в полёте закрывает остальные и открывает новые. При `forwardConnectionPoolKeepAlive=true` пул
хранит до `forwardConnectionPoolMaxTotalPerKey` (2000), так что запуск с высокой интенсивностью тратит время на отправку, а
не на установление соединений. Цена: к цели остаётся открытым столько соединений. Все свойства нагрузки перечислены в
разделе [Подача нагрузки](load-injection.md).

## Больше нагрузки с несколькими экземплярами

Экземпляр отправляет только свою нагрузку: ни один экземпляр не координирует другой. Чтобы отправить больше, чем может
один экземпляр, запустите N экземпляров с одним сценарием против одной цели, стартуйте их одновременно и сложите их
метрики в Prometheus:

```mermaid
flowchart TD
    accTitle: Несколько инжекторов, запущенных одновременно, шлют нагрузку на одну цель, а Prometheus опрашивает их метрики
    Y[Ваш скрипт] -->|PUT /mockserver/loadScenario/start| I1[injector-0]
    Y -->|PUT /mockserver/loadScenario/start| I2[injector-1]
    Y -->|PUT /mockserver/loadScenario/start| I3[injector-2]
    I1 -->|GET /inventory/42| T[inventory.svc]
    I2 -->|GET /inventory/42| T
    I3 -->|GET /inventory/42| T
    P[Prometheus] -->|GET /mockserver/metrics| I1
    P --> I2
    P --> I3
```

Экземпляры ничего не разделяют, поэтому кластеризация им не нужна. Одновременный запуск и сложение метрик — задача вашего
развёртывания: Docker Compose, Deployment Kubernetes или Job.

### Развёртывание инжекторов

В Docker Compose определите сервис `injector` с описанным выше окружением и масштабируйте его:

```sh
docker compose up -d --scale injector=8
```

С Helm-чартом проекта задайте число реплик и передайте окружение в `app.extraEnv` ([Kubernetes](kubernetes.md)):

```sh
helm upgrade --install injectors oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set replicaCount=8 \
  --set 'app.extraEnv[0].name=MOCKSERVER_LOAD_GENERATION_ENABLED' --set-string 'app.extraEnv[0].value=true' \
  --set 'app.extraEnv[1].name=MOCKSERVER_METRICS_ENABLED' --set-string 'app.extraEnv[1].value=true' \
  --set 'app.extraEnv[2].name=MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND' --set-string 'app.extraEnv[2].value=100000' \
  --set 'app.extraEnv[3].name=MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS' --set-string 'app.extraEnv[3].value=5000' \
  --set 'app.extraEnv[4].name=MOCKSERVER_LOAD_GENERATION_MAX_RATE' --set-string 'app.extraEnv[4].value=100000' \
  --set 'app.extraEnv[5].name=MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS' --set-string 'app.extraEnv[5].value=2000'
```

### Одновременный запуск

Зарегистрируйте один и тот же сценарий на каждом экземпляре, затем запустите их все сразу. `startDelayMillis` в сценарии
откладывает первую итерацию каждого запуска на одно и то же время после его старта, что поглощает время, нужное циклу,
чтобы добраться до последнего экземпляра. Шаг с `socketAddress` отправляется на этот хост и порт, а его заголовок `Host`
называет сервис:

```bash nocheck
INJECTORS="http://injector-0:1080 http://injector-1:1080 http://injector-2:1080"

SCENARIO='{
  "name": "inventory-peak",
  "startDelayMillis": 2000,
  "profile": { "stages": [ { "type": "RATE", "rate": 4000, "durationMillis": 120000 } ] },
  "steps": [
    {
      "request": {
        "method": "GET",
        "path": "/inventory/42",
        "headers": { "Host": ["inventory.svc:8080"] },
        "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
      }
    }
  ]
}'

for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario" -d "$SCENARIO" > /dev/null
done

for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario/start" -d '{ "name": "inventory-peak" }' > /dev/null &
done
wait
```

(Хосты принадлежат кластеру, поэтому проверка примеров этот код не запускает.)

### Сложение метрик

Каждый запуск получает новый `run_id`, поэтому ряды каждого экземпляра остаются раздельными в Prometheus, а их сумма
даёт итог:

```text
# все инжекторы вместе, запросов в секунду
sum(rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# по одному ряду на инжектор
sum by (run_id) (rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# должно оставаться 0: инжектор, сдерживаемый своими лимитами
sum(rate(mock_server_load_throttled_total{scenario="inventory-peak"}[1m]))
```

Смотрите рядом и метрики самой цели: итог инжекторов — это отправленное, итог цели — принятое.
Все метрики и метки нагрузки перечислены в разделе [Подача нагрузки](load-injection.md).

### Сколько экземпляров

Когда вы измерили интенсивность одного экземпляра, `R`, для своего сценария, развёрнутого так, как будете разворачивать:

```text
instances ≈ target rate / R
```

Для 100 000 запросов в секунду и `R` в 20 000 это пять экземпляров. Распределите их по достаточному числу машин, чтобы ни
один хост не насытился, следите за итогом выше и добавляйте экземпляры, пока он не достигнет цели. Проведите
масштабирование один раз на 1, 2, 4 и 8 экземплярах и сравните итог с N, умноженным на интенсивность одного экземпляра:
там, где он оказывается ниже, общий ресурс (ядра хоста, его сеть, цель) заполнен, и лишние экземпляры нужно размещать на
других машинах.

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| писать сценарии, стадии, шаги и пороги | [Подача нагрузки](load-injection.md) |
| узнать, сколько трафика сервер обслуживает как заглушка | [Производительность](../../../guide/performance.md) |
| запустить сервер как кластер за балансировщиком нагрузки | [Централизованное развёртывание](centralised-deployment.md) |
| добавить сбои в цель, пока она под нагрузкой | [Хаос-тестирование](chaos-testing.md) |
