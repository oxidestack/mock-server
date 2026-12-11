# Мок DNS

<!-- languages:begin -->
[English](../../../guide/dns.md) · **Русский** · [中文](../../zh/guide/dns.md) · [Español](../../es/guide/dns.md)
<!-- languages:end -->
<!-- translation of docs/guide/dns.md: 5d7ec6f58b9d -->

mock-server может отвечать на DNS-запросы на UDP-порту по ожиданиям, которые вы создаёте и проверяете тем же API, что и
HTTP-ожидания. Это нужно, когда тестируемый код сам разрешает имена: чтобы направить имя хоста на тестовый двойник,
отдать MX- или SRV-записи, которые ищет клиент, или заставить поиск завершиться ошибкой и посмотреть, что сделает код.

<!-- example-env: MOCKSERVER_DNS_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: Тест подменяет DNS-запрос и проверяет его
    participant T as Ваш тест
    participant M as mock-server
    participant C as Тестируемый код
    T->>M: PUT /mockserver/expectation, dnsName inventory.example.com
    M-->>T: 201 Created
    T->>C: запустить сценарий
    C->>M: UDP-запрос: inventory.example.com, тип A
    M-->>C: inventory.example.com A 10.0.0.42
    T->>M: PUT /mockserver/verify, dnsName inventory.example.com
    M-->>T: 202 Accepted
```

Примеры на этой странице следуют одному сценарию: тестируемый код находит сервис склада, разрешая имя
`inventory.example.com`, а тест направляет это имя на `10.0.0.42`.

## Включение DNS

DNS-слушатель по умолчанию выключен. Задайте `dnsEnabled` равным `true`, а в `dnsPort` — UDP-порт, который он должен
слушать. При работе с образом опубликуйте этот порт как UDP:

```sh
docker run --rm -p 1080:1080 -p 5053:5053/udp \
  -e MOCKSERVER_DNS_ENABLED=true -e MOCKSERVER_DNS_PORT=5053 \
  quay.io/oxidestack/mock-server:9.2.1
```

Из Java-тестов задайте оба параметра в `Configuration`, с которой [Java-лончер](../../../java-launcher.md) запускает
сервер:

```java
import static org.mockserver.configuration.Configuration.configuration;

ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    configuration().dnsEnabled(true).dnsPort(5053)
);
```

Если `dnsPort` равен `0`, сервер выбирает свободный порт. Прочитайте его из статуса сервера:

```bash
curl -s -X PUT http://localhost:1080/mockserver/status | jq .dnsPort
```

Ответ статуса содержит `dnsPort` только при включённом DNS. Порт назван и в журнале запуска:
`DNS mock server started on port: 53053`. Через Java-лончер `getDnsPort()` порт прочитать не может (сервер работает
отдельным процессом) и бросает `UnsupportedOperationException`: читайте статус или задайте фиксированный `dnsPort`.

DNS-слушатель привязывается к адресу, который указан в `localBoundIP`, как и HTTP-порт, а если он не задан — ко всем
адресам. Он работает только по UDP.

## Ответ на запрос

У матчера DNS-ожидания есть `dnsName` и, по желанию, `dnsType` и `dnsClass`; его действие — `dnsResponse` с записями для
ответа. Это ожидание отвечает на запрос `A` для `inventory.example.com`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.DnsRecord.aRecord;
import static org.mockserver.model.DnsRecordType.A;
import static org.mockserver.model.DnsRequestDefinition.dnsRequest;
import static org.mockserver.model.DnsResponse.dnsResponse;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(dnsRequest("inventory.example.com", A))
    .respondWithDns(
        dnsResponse()
            .withAnswerRecord(aRecord("inventory.example.com", "10.0.0.42"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.respondWithDns(
  { dnsName: 'inventory.example.com', dnsType: 'A' },
  { answerRecords: [{ name: 'inventory.example.com', type: 'A', value: '10.0.0.42' }] },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import MockServerClient, DnsRecord, DnsRequestDefinition, DnsResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    DnsRequestDefinition.dns_request("inventory.example.com", dns_type="A")
).respond_with_dns(
    DnsResponse(answer_records=[DnsRecord.a_record("inventory.example.com", "10.0.0.42")])
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com", "dnsType": "A" },
  "dnsResponse": {
    "answerRecords": [
      { "name": "inventory.example.com", "type": "A", "value": "10.0.0.42" }
    ]
  }
}'
```

<!-- /tabs -->

Матчер лежит в `httpRequest`, как любой матчер запроса: наличие в нём `dnsName` и делает его DNS-матчером. Методы
`respondWith…` клиента для Node отвечают один раз, если не задать `times`, поэтому там `{ unlimited: true }`; во всех
остальных вариантах `times` не указан, и ожидание отвечает на каждый подходящий запрос.

Спросите слушатель, здесь на порту 5053:

```sh nocheck
dig @127.0.0.1 -p 5053 inventory.example.com A +noall +answer
```

```text
inventory.example.com.	300	IN	A	10.0.0.42
```

Как сопоставляется запрос:

- `dnsName` сравнивается без учёта регистра, а точка в конце с любой стороны игнорируется: запрос
  `INVENTORY.example.com.` подходит.
- `dnsType` и `dnsClass`, если заданы, должны совпадать с запросом; если не указаны, подходит любой тип или класс.
- `"not": true` в матчере инвертирует его, как в HTTP-матчере.
- Отвечает только на первый вопрос запроса.
- Запрос, которому не соответствует ни одно ожидание, получает ответ `NXDOMAIN`; так же отвечает и на `AAAA`-запрос
  имени, для которого есть ожидание только на `A`.

Приоритеты, `times` и `timeToLive` работают как у любого ожидания ([Создание ожиданий](creating-expectations.md)).

## Направьте тестируемый код на слушатель

Тестируемый код должен слать свои запросы на слушатель:

- через резолвер, который ваш код или его библиотека позволяет настроить: собственный резолвер в Java или Go,
  `dns.setServers(['127.0.0.1:5053'])` в Node.js;
- в контейнере: слушатель на порту 53 и `/etc/resolv.conf` с его адресом, поскольку в `resolv.conf` нельзя указать порт
  (запуск на 53 — в разделе [Порты ниже 1024](#порты-ниже-1024)).

## Другие типы записей

У `dnsResponse` три списка записей — `answerRecords`, `authorityRecords` и `additionalRecords` — и `responseCode`
(`NOERROR`, если не указан). У каждой записи есть `name`, `type`, `dnsClass` (`IN`, если не указан), `ttl` в секундах
(`300`, если не указан) и поля её типа:

| `type` | Поля | Фабрика в Java |
| --- | --- | --- |
| `A` | `value`: адрес IPv4 | `DnsRecord.aRecord(name, ip)` |
| `AAAA` | `value`: адрес IPv6 | `DnsRecord.aaaaRecord(name, ip)` |
| `CNAME` | `value`: каноническое имя | `DnsRecord.cnameRecord(name, cname)` |
| `MX` | `priority`, `value`: почтовый обменник | `DnsRecord.mxRecord(name, priority, exchange)` |
| `SRV` | `priority`, `weight`, `port`, `value`: цель | `DnsRecord.srvRecord(name, priority, weight, port, target)` |
| `TXT` | `value`: текст | `DnsRecord.txtRecord(name, text)` |
| `PTR` | `value`: имя, на которое указывает запись | `DnsRecord.ptrRecord(name, pointer)` |

Сервис склада публикует и SRV-запись, которая говорит, на каком порту он слушает; `A`-запись цели лежит в дополнительной
секции, поэтому клиенту не нужен второй запрос:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "_inventory._tcp.example.com", "dnsType": "SRV" },
  "dnsResponse": {
    "answerRecords": [
      { "name": "_inventory._tcp.example.com", "type": "SRV",
        "priority": 10, "weight": 5, "port": 8080, "value": "inventory.example.com" }
    ],
    "additionalRecords": [
      { "name": "inventory.example.com", "type": "A", "value": "10.0.0.42", "ttl": 30 }
    ]
  }
}'
```

```sh nocheck
dig @127.0.0.1 -p 5053 _inventory._tcp.example.com SRV +noall +answer +additional
```

```text
_inventory._tcp.example.com. 300 IN	SRV	10 5 8080 inventory.example.com.
inventory.example.com.	30	IN	A	10.0.0.42
```

Значение TXT длиннее 255 байт, например ключ DKIM, разбивается на несколько символьных строк, как требует DNS;
резолверы склеивают их обратно.

## Как заставить поиск завершиться ошибкой

Задайте в `responseCode` сбой, который должен увидеть тестируемый код: `NXDOMAIN` (нет такого имени), `SERVFAIL`,
`REFUSED`, `NOTIMP` или `FORMERR`. Чтобы проверить, что будет, когда имя сервиса склада перестанет разрешаться:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "dnsName": "inventory.example.com" },
  "dnsResponse": { "responseCode": "SERVFAIL" },
  "priority": 10,
  "times": { "remainingTimes": 1 }
}'
```

С более высоким приоритетом и одним использованием это ожидание ответит `SERVFAIL` на ближайший запрос, а последующие
запросы снова получат адрес: так можно проверить, что тестируемый код повторяет попытку.

Ожидание, записи которого нельзя записать как DNS, тоже отвечает `SERVFAIL`, а причина попадает в журнал: IP-адрес,
который не разбирается, `A`-запись с адресом IPv6, метка длиннее 63 байт, имя длиннее 255. Ошибка в записи никогда не
превращается в ответ, который выглядит правильным.

## Проверка запросов

Сервер записывает каждый DNS-запрос, поэтому проверка может их посчитать. Матчер — тот же, что в ожидании:

<!-- tabs -->

**Java**

```java
import static org.mockserver.verify.VerificationTimes.atLeast;

mockServer.verify(dnsRequest("inventory.example.com", A), atLeast(1));
```

**JavaScript**

```javascript
// at least once
await mockServer.verify({ dnsName: 'inventory.example.com', dnsType: 'A' }, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    DnsRequestDefinition.dns_request("inventory.example.com", dns_type="A"),
    VerificationTimes.at_least(1),
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "dnsName": "inventory.example.com", "dnsType": "A" },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

Пример REST страничная проверка не запускает: ей нечем сначала отправить DNS-запрос. Чтобы увидеть сами запросы,
получите их с DNS-матчером; получение без матчера перечисляет только HTTP-запросы:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "dnsName": "inventory.example.com" }'
```

```text
[ {
  "dnsClass" : "IN",
  "dnsName" : "inventory.example.com.",
  "dnsType" : "A"
} ]
```

## Большие ответы

Слушатель отвечает только по UDP. Ответ больше UDP-лимита клиента — 512 байт или большего размера, который клиент
предлагает через EDNS(0) (обычно 4096), — отправляется с таким числом целых записей, сколько помещается, и с флагом TC
(truncated). Резолвер повторяет усечённый ответ по TCP, которого сервер не обслуживает, и повтор не удаётся. Держите
ответ в пределах лимита или используйте клиент, который предлагает EDNS(0).

## Если сервер не запускается

Если DNS включён, а UDP-порт занять не удаётся, сервер не стартует без DNS: он закрывает уже открытый HTTP-порт и пишет
одну строку с названием порта и причиной:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: BindException: Address already in use)
```

Текст после `underlying error:` зависит от платформы; ищите `Address already in use` или `Permission denied`. `dnsPort`,
который вообще не номер порта, например больше 65535, приводит к тому же сбою, с текстом `its server could not start on
UDP port …`.

Бинарный файл и образ завершаются с ненулевым кодом, поэтому контейнер останавливается (в Kubernetes перезапускается,
затем показывает `CrashLoopBackOff`). Сервер, запущенный из Java-тестов через Java-лончер, не стартует с исключением
`org.mockserver.netty.dns.DnsStartupException` с тем же сообщением.

### Порт занят

- **Собственные DNS-службы хоста.** Порт 53 часто занят резолвером хоста (systemd-resolved, dnsmasq). Порт 5353 — это
  mDNS: он используется в macOS и на хостах Linux с Avahi.
- **Приложение, которое слушает только IPv4, в macOS.** macOS позволила бы серверу занять порт рядом с ним, но запросы на
  `127.0.0.1` попадали бы в то приложение, поэтому сервер отказывается от порта; в ошибке названы конфликт и команда
  `lsof`, которая находит приложение.
- **Другой сервер с той же конфигурацией**: параллельные форки тестов с одним `mockserver.dnsPort` или несколько
  экземпляров на одном хосте. Все, кроме первого, не стартуют. Дайте каждому свой порт или используйте `0`.

### Порты ниже 1024

В Linux занять порт ниже 1024, например 53, может только root, если `net.ipv4.ip_unprivileged_port_start` не разрешает
иное. Образ работает от пользователя, отличного от root. Docker задаёт этот предел равным `0` внутри контейнера, поэтому
порт 53 там обычно работает; не работает с `--network host` и везде, где предел равен 1024. Тогда ошибка так и говорит и
перечисляет выходы:

- слушать порт 1024 или выше и опубликовать его как нужный порт: `dnsPort=5053` с `-p 53:5053/udp`;
- запустить от root: `--user 0`;
- снизить предел: `--sysctl net.ipv4.ip_unprivileged_port_start=53`.

Добавление возможности `NET_BIND_SERVICE` через `--cap-add` не помогает: Docker не выдаёт её пользователю, отличному от
root.

## Справочник

| Свойство | По умолчанию | Что задаёт |
| --- | --- | --- |
| `dnsEnabled` | `false` | работает ли DNS-слушатель |
| `dnsPort` | `0` (свободный порт) | его UDP-порт |

Каждое также доступно как переменная окружения (`MOCKSERVER_DNS_ENABLED`, `MOCKSERVER_DNS_PORT`), системное свойство
(`-Dmockserver.dnsEnabled=true`) и строка файла свойств ([Конфигурация](configuration.md)).

| Поле матчера | Значение |
| --- | --- |
| `dnsName` | запрошенное имя, сравнивается без учёта регистра и точки в конце; обязательно |
| `dnsType` | `A`, `AAAA`, `CNAME`, `MX`, `SRV`, `TXT` или `PTR`; любой, если не указан |
| `dnsClass` | `IN`, `CH`, `HS` или `ANY`; любой, если не указан |
| `not` | `true` инвертирует совпадение |

| Поле `dnsResponse` | Значение |
| --- | --- |
| `answerRecords`, `authorityRecords`, `additionalRecords` | записи каждой секции, как в разделе [Другие типы записей](#другие-типы-записей) |
| `responseCode` | `NOERROR` (по умолчанию), `FORMERR`, `SERVFAIL`, `NXDOMAIN`, `NOTIMP` или `REFUSED` |

Полный JSON ожидания — в [справочнике API](api.md).
