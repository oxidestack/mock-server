# Централизованное развёртывание

<!-- languages:begin -->
[English](../../../guide/centralised-deployment.md) · **Русский** · [中文](../../zh/guide/centralised-deployment.md) · [Español](../../es/guide/centralised-deployment.md)
<!-- languages:end -->
<!-- translation of docs/guide/centralised-deployment.md: 087d1cb44334 -->

Когда несколько конвейеров, наборов тестов или команд пользуются одним развёртыванием сервера, а не запускают его для
каждого теста, есть три способа его запустить: один общий сервер, кластер серверов с общим состоянием или один сервер,
хранящий ожидания на диске. Эта страница описывает каждый, а раздел [Выбор развёртывания](#выбор-развёртывания)
сравнивает их. Ожидания и записи можно также хранить в облачном хранилище объектов при любом из трёх.

## Вариант 1: один общий экземпляр

Один сервер или Kubernetes Deployment с `replicas: 1` принимает весь трафик и хранит ожидания, состояние сценариев и
данные CRUD в своей памяти. Больше ничего не нужно. Он подходит нескольким командам с устойчивым набором ожиданий,
которые могут мириться с недоступностью сервера во время перезапуска.

```mermaid
flowchart LR
    accTitle: Конвейеры нескольких команд используют один сервер, при желании за балансировщиком нагрузки
    A["Конвейер команды A"] --> LB["Балансировщик нагрузки (необязательно)"]
    B["Конвейер команды B"] --> LB
    C["Конвейер команды C"] --> LB
    LB --> M["mock-server, состояние в памяти"]
```

```bash nocheck
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

С Helm-чартом ([Kubernetes](../../../guide/kubernetes.md)):

```yaml
replicaCount: 1
app:
  serverPort: "1080"
  logLevel: INFO
```

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Наборы тестов, одновременно пользующиеся сервером, не должны отвечать на запросы друг друга: поместите идентификатор
прогона (UUID) в сопоставитель запроса каждого ожидания, в заголовок или cookie, либо дайте каждому набору своё
[пространство имён](configuration.md) ([Параллельный запуск тестов](../../../guide/running-tests-in-parallel.md)).

| | |
| --- | --- |
| Доступность | одна точка отказа: пока он перезапускается, ждут все команды |
| Масштаб | один сервер держит высокую частоту запросов ([Производительность](../../../guide/performance.md)), но растёт только кластеризацией |
| Долговечность | ожидания теряются при перезапуске, если не [сохраняются](#вариант-3-только-сохранение-на-диск) |
| Трудозатраты | наименьшие: один процесс, конфигурация по умолчанию |

## Вариант 2: кластер высокой доступности

Несколько серверов за балансировщиком нагрузки с общим состоянием: потеря одного ничего не теряет, больше серверов
принимают больше нагрузки, а плавное обновление проходит без простоя. Кластеризация встроена в бинарный файл: каждый
образ может войти в кластер при `stateBackend=infinispan`, `clusterEnabled=true` и сети между серверами для транспорта
JGroups.

```mermaid
flowchart TD
    accTitle: Конвейеры обращаются к трём серверам кластера через балансировщик нагрузки, серверы реплицируют своё состояние
    P["Конвейеры команд"] --> LB["Балансировщик нагрузки"]
    LB --> A["Сервер A"]
    LB --> B["Сервер B"]
    LB --> C["Сервер C"]
    A <-- "реплицируемое состояние (JGroups, REPL_SYNC)" --> B
    B <-- "реплицируемое состояние" --> C
```

### Что общее у серверов

Реплицируется синхронно на каждый сервер до возврата записи, так что любой сервер может сразу ответить:

- ожидания по мере добавления, изменения и удаления;
- состояние сценариев, с переходами compare-and-set между серверами;
- хранилища CRUD;
- профили хаоса (HTTP-сервис, TCP, gRPC);
- счётчики использования ожиданий с ограничением: `Times.exactly(3)` отвечает три раза на весь кластер, если не выключен
  [`clusterSharedTimesEnabled`](configuration.md).

Реплицируемое хранилище работает внутри каждого сервера; отдельную сетку данных запускать не нужно. Серверы говорят на
сетевых протоколах JGroups и Infinispan.

Каждый сервер хранит для себя:

- **Журнал событий, а значит и верификацию.** `verify` спрашивает только тот сервер, который его получил, а за
  балансировщиком нагрузки запросы, которые он должен посчитать, могли уйти на другой. Включите
  [`clusterVerifyFanIn`](configuration.md), задав в
  [`clusterVerifyFanInPeers`](configuration.md) базовые URL остальных серверов: сервер, получивший верификацию числа
  (`exactly`, `atLeast`, `atMost`, `between`) или выборку записанных запросов, спрашивает у соседей их записи и отвечает
  за весь кластер, а когда сосед недоступен, завершается ошибкой, а не отвечает по части данных. При аутентифицируемом
  control plane задайте на каждом сервере
  [`clusterFanInPeerAuthToken`](configuration.md) (`Bearer <jwt>`), иначе соседи отклонят запросы. Верификации
  последовательностей, верификации ответов и журнал панели остаются на каждом сервере свои. Без fan-in отправляйте
  каждую верификацию на сервер, принявший запрос, или верифицируйте на каждом сервере и суммируйте.
- **Триггеры сценариев.** Какие сценарии срабатывают на какие события, регистрируется на каждом сервере отдельно;
  вызванные ими изменения состояния реплицируются.
- **Часы.** Время жизни профиля хаоса отсчитывается по часам каждого сервера; после `PUT /mockserver/clock` на одном
  сервере истечение может различаться между серверами. Удаляйте профили через `DELETE`, чтобы результат был одинаков
  везде.

### Настройка кластера

| Свойство | Переменная окружения | По умолчанию | Задайте |
| --- | --- | --- | --- |
| [`stateBackend`](configuration.md) | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| [`clusterEnabled`](configuration.md) | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true`; при `false` бэкенд Infinispan работает в одиночку, что проверяет этот путь без кластера |
| [`clusterName`](configuration.md) | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | одно и то же имя на каждом сервере одного кластера |
| [`clusterTransportConfig`](configuration.md) | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | loopback-стек для одного процесса | XML-файл JGroups с транспортом TCP или встроенный `jgroups-kubernetes.xml`; обязателен для серверов в сети |

Протоколы JGroups, которые запускает сервер: `TCP`, `SHARED_LOOPBACK`, `TCPPING`, `dns.DNS_PING`,
`SHARED_LOOPBACK_PING`, `MERGE3`, `FD_ALL3`, `VERIFY_SUSPECT2`, `pbcast.NAKACK2`, `UNICAST3`, `pbcast.STABLE`,
`pbcast.GMS`, `UFC`, `MFC` и `FRAG2`; стек, называющий другой протокол, останавливает запуск сообщением
`unsupported protocol <name>`. `KUBE_PING`, который обращается к API Kubernetes, среди них нет; `TCPPING` (фиксированный
список участников) и `dns.DNS_PING` есть. Каждый протокол описывает [руководство JGroups](https://jgroups.org/manual5/index.html#protlist).

### Docker Compose, два сервера

Стек TCP с фиксированным списком участников, `jgroups-tcp.xml`:

```xml
<config xmlns="urn:org:jgroups">
    <TCP bind_port="7600" />
    <TCPPING initial_hosts="inventory-mock-a[7600],inventory-mock-b[7600]" />
    <MERGE3/>
    <FD_ALL3/>
    <VERIFY_SUSPECT2/>
    <pbcast.NAKACK2/>
    <UNICAST3/>
    <pbcast.STABLE/>
    <pbcast.GMS/>
</config>
```

```yaml
x-cluster: &cluster
  image: quay.io/oxidestack/mock-server:9.2.1
  environment:
    MOCKSERVER_STATE_BACKEND: infinispan
    MOCKSERVER_CLUSTER_ENABLED: "true"
    MOCKSERVER_CLUSTER_NAME: inventory-mocks
    MOCKSERVER_CLUSTER_TRANSPORT_CONFIG: /config/jgroups-tcp.xml
  volumes:
    - ./jgroups-tcp.xml:/config/jgroups-tcp.xml:ro

services:
  inventory-mock-a:
    <<: *cluster
    ports: ["1080:1080"]
  inventory-mock-b:
    <<: *cluster
    ports: ["1081:1080"]
```

### Kubernetes с Helm-чартом

Чарту достаточно `clustering.enabled=true` и более чем одной реплики. Тогда он задаёт четыре переменные выше, добавляет
headless Service для обнаружения, задаёт `JGROUPS_DNS_QUERY` на него и открывает порт JGroups (7800) на каждом поде:

```yaml
replicaCount: 3
clustering:
  enabled: true
  # clusterName: "mockserver-cluster"
  # transportConfig: "jgroups-kubernetes.xml"   # TCP and DNS_PING
  # jgroupsPort: 7800
```

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 -f cluster-values.yaml \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

У headless Service нет cluster IP, и он публикует ещё не готовые поды; `DNS_PING` запрашивает
`<release>-headless.<namespace>.svc.cluster.local` и получает адрес каждого пода, так что кластер формируется без RBAC и
без доступа к API Kubernetes. Для другого обнаружения или более тонкой настройки передайте чарту собственный файл JGroups
через `app.config.extraFiles`:

```yaml
replicaCount: 3
clustering:
  enabled: true
  transportConfig: /config/jgroups-custom.xml
app:
  config:
    enabled: true
    extraFiles:
      jgroups-custom.xml: |
        <config xmlns="urn:org:jgroups">
            <TCP bind_port="7800" />
            <dns.DNS_PING dns_query="inventory-mock-headless.mock-server.svc.cluster.local" />
            <MERGE3/>
            <FD_ALL3/>
            <VERIFY_SUSPECT2/>
            <pbcast.NAKACK2/>
            <UNICAST3/>
            <pbcast.STABLE/>
            <pbcast.GMS/>
        </config>
```

### Один CA для каждого сервера

> [!WARNING]
> С [`dynamicallyCreateCertificateAuthorityCertificate`](configuration.md) каждый сервер создаёт свой CA, поэтому клиент,
> доверяющий `mockserver-ca.pem` одного сервера, время от времени получает сбой TLS, когда балансировщик нагрузки
> направляет его на другой. Сервер об этом не предупреждает: вместо этого дайте всем серверам один CA.

В Kubernetes положите CA в Secret (но не в ConfigMap: там закрытый ключ) через значения `app.tls` чарта, которые заодно
выключают динамическую генерацию:

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 -f cluster-values.yaml \
  --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Не храните ключ в системе контроля версий: передавайте его через `--set-file` или создайте Secret сами и назовите его
через `app.tls.create=false` и `app.tls.existingSecretName`. В других средах задайте
[`certificateAuthorityCertificate`](configuration.md) и
[`certificateAuthorityPrivateKey`](configuration.md) на каждом сервере.

### Проверка состава кластера

`GET /mockserver/cluster` показывает взгляд сервера на кластер: сколько участников он видит, кто координатор и кто он
сам. Вызывайте его из проверки работоспособности или скрипта, чтобы убедиться, что все серверы вошли и согласны между
собой. Сервер вне кластера тоже отвечает, с `"clustered": false` и собой как единственным участником, так что
инструменты могут вызывать его при любом развёртывании:

```bash
curl -s http://localhost:1080/mockserver/cluster
```

```text
{
  "clustered" : false,
  "nodeId" : "f4a59308-aaa0-42f1-b08e-bbae63e4cfd9",
  "coordinator" : "f4a59308-aaa0-42f1-b08e-bbae63e4cfd9",
  "memberCount" : 1,
  "members" : [ {
    "id" : "f4a59308-aaa0-42f1-b08e-bbae63e4cfd9",
    "coordinator" : true,
    "local" : true
  } ]
}
```

Сервер в кластере отвечает `"clustered": true` с его `clusterName` и записью на каждого участника. При включённых метриках
показатель `mock_server_cluster_members` несёт число для графиков и оповещений ([Наблюдаемость](../../../guide/observability.md)).

### На что обратить внимание

| | |
| --- | --- |
| Доступность | нет единой точки отказа; серверы можно обновлять по одному за балансировщиком нагрузки |
| Верификация | на каждом сервере отдельно, пока не включён fan-in ([выше](#что-общее-у-серверов)) |
| Сертификаты | один CA для всех серверов ([выше](#один-ca-для-каждого-сервера)) |
| Вытеснение | ограниченное хранилище ожиданий вытесняет по приблизительной давности последнего использования; кэш сопоставителей сервера может держать одну лишнюю запись до следующей сверки |
| Транспорт | стек loopback по умолчанию достигает только серверов в том же процессе; настоящему кластеру нужен стек TCP |
| Трудозатраты | сеть JGroups и, в Kubernetes, headless Service: больше частей, чем у одного сервера |

## Вариант 3: только сохранение на диск

Один сервер, не в кластере, который записывает ожидания на диск и читает их при запуске, так что перезапуск ничего не
теряет. Никакого кластера, никаких других зависимостей.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -v /var/mock-server:/persistence \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

Образ работает от пользователя 65532: каталог хоста должен быть для него доступен на запись. С чартом то же делает
`app.persistence.enabled=true`:

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 --set app.persistence.enabled=true \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Всё по-прежнему работает на одном сервере, с единой точкой отказа варианта 1 и без горизонтального масштабирования, а
сбой во время записи может оставить файл без последнего изменения до следующей записи. Подробности — в разделе
[Сохранение ожиданий](../../../guide/persisting-expectations.md).

## Облачное хранилище объектов

Сохранённые ожидания, записанный трафик и файлы фикстур по умолчанию идут на локальный диск
([`blobStoreType`](configuration.md) `filesystem`). Когда нескольким серверам или недолговечным CI-раннерам нужно делить
их без общего тома (NFS, EFS, Azure Files), они могут идти в хранилище объектов: общая библиотека фикстур, кассеты,
записанные одним заданием и воспроизводимые другим, снимки, переживающие любой под. Это работает с любым из трёх
вариантов.

| `blobStoreType` | Хранилище | Нужно |
| --- | --- | --- |
| `s3` | Amazon S3 и совместимые с S3 хранилища, такие как MinIO и LocalStack | `blobStoreBucket`; необязательны `blobStoreRegion`, `blobStoreEndpoint`, `blobStoreAccessKeyId` и `blobStoreSecretAccessKey` |
| `gcs` | Google Cloud Storage | `blobStoreBucket`; необязательны `blobStoreProjectId` и `blobStoreEndpoint` |
| `azure` | Azure Blob Storage | `blobStoreContainer` и `blobStoreConnectionString` |

Три хранилища встроены в бинарный файл, и одно становится доступным, когда [`blobStoreModules`](configuration.md)
его перечисляет; иначе облачный `blobStoreType` останавливает запуск. `blobStoreKeyPrefix` позволяет развёртываниям
делить корзину. Без явных ключей S3 использует цепочку учётных данных AWS по умолчанию (окружение, профиль, роль
экземпляра или IRSA), а GCS — Application Default Credentials. Все свойства перечислены в разделе
[Конфигурация облачного хранилища объектов](configuration.md), а как хранятся сохранённые и записанные ожидания — в
разделе [Сохранение ожиданий](../../../guide/persisting-expectations.md).

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_BLOB_STORE_MODULES=s3 \
  -e MOCKSERVER_BLOB_STORE_TYPE=s3 \
  -e MOCKSERVER_BLOB_STORE_BUCKET=inventory-fixtures \
  -e MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
  -e MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
  quay.io/oxidestack/mock-server:9.2.1
```

## Выбор развёртывания

| | Вариант 1, один сервер | Вариант 2, кластер | Вариант 3, один сервер с сохранением |
| --- | --- | --- | --- |
| Не требует дополнительной настройки | да | нет: транспорт JGroups | да |
| Переживает потерю сервера | нет | да | нет |
| Сохраняет ожидания при перезапуске | нет | да, реплицируются | да, на диске |
| Масштабируется за балансировщиком нагрузки | нет | да | нет |
| `verify` видит каждый запрос | да | с `clusterVerifyFanIn` | да |
| Ограничения `Times` глобальны | да | да, через compare-and-set | да |
| Наименьшие трудозатраты | да | нет | да |

[Kubernetes](../../../guide/kubernetes.md) — справочник по чарту; в разделе [Производительность](../../../guide/performance.md) приведена пропускная
способность одного сервера.
