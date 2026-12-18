# Перехват трафика без изменения приложения

<!-- languages:begin -->
[English](../../../guide/transparent-interception.md) · **Русский** · [中文](../../zh/guide/transparent-interception.md) · [Español](../../es/guide/transparent-interception.md)
<!-- languages:end -->
<!-- translation of docs/guide/transparent-interception.md: 9ba8dc32d66f -->

Способы направить исходящий трафик приложения через mock-server, не меняя приложение: настройка прокси, правило
брандмауэра на хосте, sidecar в поде, маршрут в облачной сети, ответ DNS. Каждый рецепт говорит, как нужно настроить
mock-server и как он затем находит, куда шло каждое соединение. Как он это находит, описано на странице
[Прозрачный прокси](transparent-proxy.md).

Примеры строятся вокруг приложения оформления заказа с той страницы, которое обращается к `payments.svc` и
`api.stripe.com`, с ожиданием, которое отвечает на его `POST /charges` к `payments.svc`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/charges",
    "headers": { "Host": ["payments.svc"] }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": "{\"id\": \"ch_1\", \"status\": \"succeeded\"}"
  }
}'
```

## Выберите способ

Способы делятся на два вида:

- **Приложение использует mock-server как свой прокси.** Оно отправляет каждый запрос, или `CONNECT` для HTTPS, вместе с
  назначением. Ничего восстанавливать не нужно, а режим прозрачного прокси остаётся выключенным. Это самый простой вид, и
  он работает везде, где приложение учитывает настройку прокси.
- **Трафик перенаправляется на mock-server.** Правило брандмауэра, маршрут, балансировщик нагрузки или ответ DNS
  направляет соединение на mock-server вместо его назначения. Задайте `transparentProxyEnabled=true`
  (`MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`), чтобы mock-server восстанавливал назначение.

```mermaid
flowchart TD
    accTitle: Выбор способа направить трафик приложения через mock-server
    Q{Учитывает ли приложение настройку прокси?} -->|да| P[Настройки прокси: HTTP_PROXY, свойства JVM, PAC]
    Q -->|нет| K{Где оно работает?}
    K -->|под Kubernetes| S[Sidecar с iptables REDIRECT]
    K -->|хост Linux| I[iptables или nftables REDIRECT]
    K -->|macOS, Windows| D[DNS-сервер mock-server или pf, netsh]
    K -->|облачная подсеть| L[NLB с протоколом PROXY или маршрут]
```

| Способ | Платформа | Требуется | Назначение берётся из | Охват |
| --- | --- | --- | --- | --- |
| [`HTTP_PROXY`, `HTTPS_PROXY`](#переменные-окружения-прокси) | любая | ничего | запроса | процесс или контейнер |
| [Свойства прокси JVM](#приложения-java) | любая | ничего | запроса | JVM |
| [Файл PAC](#файл-pac) | любая | ничего | запроса | браузер или система |
| [Флаг запуска браузера](#тестируемые-браузеры) | любая | ничего | запроса | браузер |
| [Сервисный контейнер CI](#конвейеры-ci) | любой CI | ничего | запроса | задание |
| [proxychains](#proxychains) | Linux, macOS | установка | запроса | одна команда |
| [DNS-сервер mock-server](#dns-сервер-mock-server) | любая | порт 53 или перенаправитель | ответа DNS | преобразователь имён хоста |
| [`iptables`, `nftables`](#linux-iptables-или-nftables) | Linux | root | `SO_ORIGINAL_DST` | хост |
| [TPROXY](#tproxy-вместо-redirect) | Linux | root; `CAP_NET_ADMIN` для mock-server | адреса сокета | хост |
| [pf](#macos-и-bsd-pf) | macOS, BSD | root | заголовка `Host` | хост |
| [netsh portproxy](#windows-netsh) | Windows | Администратор | заголовка `Host` | хост |
| [Sidecar в поде](#sidecar-в-поде) | Kubernetes | `NET_ADMIN` в init-контейнере | `SO_ORIGINAL_DST` | под |
| [DaemonSet](#каждый-под-на-узле) | Kubernetes | `NET_ADMIN`, `hostNetwork` | `SO_ORIGINAL_DST` | узел |
| [Istio `VirtualService`](#istio) | Kubernetes с Istio | конфигурация сервисной сетки | запроса | имя хоста |
| [Шлюз Compose](#шлюз-docker-compose) | Docker на Linux | привилегии хоста | `SO_ORIGINAL_DST` | сеть |
| [eBPF](#ebpf) | Linux | `CAP_BPF`, программа BPF | карты BPF | хост или под |
| [AWS NLB](#aws-network-load-balancer) | AWS | администратор сети | заголовка протокола PROXY | целевая группа |
| [Таблица маршрутов AWS](#таблица-маршрутов-aws) | AWS | администратор сети | заголовка `Host` или `SO_ORIGINAL_DST` | подсеть |
| [Маршрут GCP](#маршрут-google-cloud) | GCP | администратор сети | заголовка `Host` или заголовка PROXY | VPC |
| [Маршрут Azure](#пользовательский-маршрут-azure) | Azure | администратор сети | заголовка `Host` или заголовка PROXY | подсеть |
| [Шлюз по умолчанию](#шлюз-по-умолчанию) | любая сеть | администратор сети | `SO_ORIGINAL_DST` или заголовка `Host` | подсеть |
| [DNS сети](#dns-сети) | любая | администратор DNS | ответа DNS или заголовка `Host` | зона |

Для HTTPS каждому способу нужно, чтобы приложение [доверяло центру сертификации
mock-server](#доверьтесь-центру-сертификации); каждому правилу брандмауэра нужно [исключить из перенаправления собственный трафик
mock-server](#исключите-собственный-трафик-mock-server-из-перенаправления).

## Настройки прокси

Приложение отправляет запросы на mock-server и само называет их назначение. mock-server сопоставляет их и перенаправляет
то, что ничему не соответствует.

### Переменные окружения прокси

Большинство HTTP-клиентов читают `HTTP_PROXY`, `HTTPS_PROXY` и `NO_PROXY`:

```sh
export HTTP_PROXY=http://localhost:1080
export HTTPS_PROXY=http://localhost:1080
export NO_PROXY=localhost,127.0.0.1
```

`curl` их учитывает, как и свой параметр `-x`. Платёжный вызов приложения оформления заказа обслуживается ожиданием
выше:

```bash status=201
curl -i -x http://localhost:1080 -X POST http://payments.svc/charges -d '{"amount": 1999}'
```

```text
HTTP/1.1 201 Created
connection: keep-alive
content-length: 37

{"id": "ch_1", "status": "succeeded"}
```

### Приложения Java

JVM читает собственные свойства, а не переменные:

```sh
java -Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080 \
     -Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080 \
     -jar checkout.jar
```

Собственный модуль `http` Node.js не читает ни то, ни другое; пакет `global-agent` добавляет к нему переменные:

```sh
GLOBAL_AGENT_HTTP_PROXY=http://localhost:1080 node -r global-agent/bootstrap checkout.js
```

### Файл PAC

Файл автоматической настройки прокси направляет через mock-server только некоторые хосты. Отдайте его с любого веб-сервера
и задайте его URL в настройке прокси системы или браузера:

```javascript
function FindProxyForURL(url, host) {
  if (host === "payments.svc" || shExpMatch(host, "*.stripe.com")) {
    return "PROXY localhost:1080";
  }
  return "DIRECT";
}
```

### Тестируемые браузеры

Selenium, Playwright и Puppeteer передают прокси запускаемому браузеру:

```text
chromium --proxy-server="http://localhost:1080"
```

### Конвейеры CI

Запустите mock-server как сервисный контейнер и дайте шагу тестов переменные прокси. Правило брандмауэра не нужно, так
что это работает в любом CI:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.2
    ports:
      - 1080:1080

steps:
  - name: Run tests
    env:
      HTTP_PROXY: http://localhost:1080
      HTTPS_PROXY: http://localhost:1080
    run: mvn test
```

### proxychains

`proxychains-ng` перехватывает вызовы `connect()` запускаемой им программы и отправляет их через mock-server как запросы
`CONNECT`:

```text
# ~/.proxychains/proxychains.conf
[ProxyList]
http 127.0.0.1 1080
```

```sh
proxychains4 ./checkout
```

## На хосте

Отсюда трафик перенаправляется, поэтому mock-server работает с `transparentProxyEnabled=true`.

### Linux iptables или nftables

Перенаправьте исходящие HTTP и HTTPS хоста на mock-server, предварительно исключив из перенаправления пользователя mock-server.
mock-server читает назначение каждого соединения через `SO_ORIGINAL_DST`:

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
iptables -t nat -A OUTPUT -p tcp --dport 80  -j REDIRECT --to-port 1080
iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
```

То же с `nftables`:

```text
table ip nat {
  chain output {
    type nat hook output priority -100;
    meta skuid 65532 return
    tcp dport { 80, 443 } redirect to :1080
  }
}
```

### TPROXY вместо REDIRECT

Цель `TPROXY` доставляет соединение, не переписывая его назначение, так что mock-server читает его из самого сокета.
Задайте `transparentProxyTproxy=true` рядом с `transparentProxyEnabled=true`, дайте mock-server `CAP_NET_ADMIN` (он
привязывает свой порт с `IP_TRANSPARENT`) и направьте помеченные пакеты на локальный хост:

```sh
ip route add local 0.0.0.0/0 dev lo table 100
ip rule add fwmark 1 lookup 100
iptables -t mangle -A PREROUTING -p tcp --dport 80 -j TPROXY --tproxy-mark 0x1/0x1 --on-port 1080
```

Соединения, которые по-прежнему приходят по правилу `REDIRECT`, разрешаются через `SO_ORIGINAL_DST`, как раньше.

### macOS и BSD pf

`pf` перенаправляет правилами `rdr`. Исходные коды ядра — Linux, поэтому mock-server берёт назначение из заголовка
`Host`:

```text
# /etc/pf.anchors/mock-server
rdr pass on lo0 proto tcp from any to any port 80  -> 127.0.0.1 port 1080
rdr pass on lo0 proto tcp from any to any port 443 -> 127.0.0.1 port 1080
```

```sh
sudo pfctl -f /etc/pf.anchors/mock-server -e
```

Загрузка файла якоря таким образом заменяет весь активный набор правил, что подходит для машины разработчика. На общем
хосте добавьте `anchor "mock-server"` и `load anchor "mock-server" from "/etc/pf.anchors/mock-server"` в `/etc/pf.conf`
и перезагрузите его командой `sudo pfctl -f /etc/pf.conf`.

### Windows netsh

`netsh interface portproxy` пробрасывает локальный порт на mock-server; назначение берётся из заголовка `Host`:

```text
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=80  connectaddress=127.0.0.1 connectport=1080
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=443 connectaddress=127.0.0.1 connectport=1080
```

Инструменты, переписывающие пакеты в Windows, такие как WinDivert, требуют драйверов, которых в mock-server нет. Там
проще воспользоваться переменными прокси.

### DNS-сервер mock-server

У mock-server есть DNS-сервер. Направьте на него преобразователь имён хоста и дайте ему ожидание DNS, которое отвечает на
каждое имя, которое вы хотите перехватить, здесь `payments.svc`, записью `A` с собственным адресом mock-server
([Имитация DNS](dns.md)). Когда клиент затем подключается к этому адресу, mock-server знает по своему ответу, какое имя
нужно клиенту. Правило брандмауэра не требуется ни в какой операционной системе:

```sh
MOCKSERVER_DNS_ENABLED=true MOCKSERVER_DNS_PORT=5053 MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true \
  mock-server run -p 1080
```

Задайте ему фиксированный порт: значение по умолчанию, `0`, берёт любой свободный порт, на который невозможно направить
ни один преобразователь. Порту 53 нужна привилегия на привязку; свободному порту выше 1024 нужен перенаправитель перед
ним, например `dnsmasq` для одного домена:

```text
server=/payments.svc/127.0.0.1#5053
```

или преобразователь имён всего хоста, когда mock-server слушает порт 53:

```text
# /etc/resolv.conf
nameserver 127.0.0.1
```

Когда mock-server не может привязать свой порт DNS, потому что его держит другой преобразователь или процессу это не
разрешено, он не запускается и сообщает, какой порт и почему.

## В контейнерах и Kubernetes

### Sidecar в поде

Init-контейнер перенаправляет исходящий трафик пода на контейнер mock-server того же пода, который читает каждое
назначение через `SO_ORIGINAL_DST`. Спецификация пода и веб-хук допуска, добавляющий оба контейнера в под, который их
запрашивает, описаны на странице [Прозрачный прокси](transparent-proxy.md).

### Каждый под на узле

DaemonSet запускает mock-server на каждом узле с `hostNetwork: true` и `NET_ADMIN`, а правила `iptables` в сетевом
пространстве имён узла перенаправляют трафик подов:

```sh
iptables -t nat -A PREROUTING -p tcp --dport 80 -j REDIRECT --to-port 1080
```

Это охватывает каждый под на узле, если не сузить правило через `-m set --match-set` или совпадение по cgroup. Допуск по
безопасности подов может отказать в `hostNetwork` и `NET_ADMIN`.

### Istio

В сервисной сетке, которая уже маршрутизирует через Envoy, направьте хост на обычные Deployment и Service mock-server
через `VirtualService`. Сетка сохраняет заголовок `Host`, поэтому mock-server получает обычные запросы, а режим
прозрачного прокси остаётся выключенным:

```yaml
apiVersion: networking.istio.io/v1beta1
kind: VirtualService
metadata:
  name: payments-to-mock-server
spec:
  hosts:
    - payments.svc
  http:
    - route:
        - destination:
            host: mock-server
            port:
              number: 1080
```

### Шлюз Docker Compose

В сети Compose сделайте контейнер mock-server шлюзом сети, чтобы трафик остальных контейнеров уходил через него:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.2
    environment:
      MOCKSERVER_TRANSPARENT_PROXY_ENABLED: "true"
    networks:
      test-net:
        ipv4_address: 192.168.100.1
  checkout:
    image: checkout:1.4.0
    networks:
      - test-net

networks:
  test-net:
    driver: bridge
    ipam:
      config:
        - subnet: 192.168.100.0/24
          gateway: 192.168.100.1
```

Трафик, проходящий через шлюз, всё равно нужно перенаправить на порт mock-server правилами `iptables` на хосте или в
контейнере, а для этого нужны привилегии хоста; назначение затем даёт `SO_ORIGINAL_DST`. С Testcontainers проще
переменные прокси.

### eBPF

Программа BPF, которую вы разворачиваете, например из init-контейнера, записывает назначение каждого соединения до его
переписывания в закреплённую карту с ключом — cookie сокета; mock-server читает её при `transparentProxyEbpf=true` из
`transparentProxyEbpfMapPath` (по умолчанию `/sys/fs/bpf/mockserver_orig_dst`). Нужны Linux и `CAP_BPF`, а сам он не
загружает никакой программы.

## В сети или в облаке

Они направляют на mock-server трафик целой подсети, ничего не настраивая на клиентах.

### AWS Network Load Balancer

Поместите mock-server на экземпляре EC2 или в задаче ECS в целевую группу с атрибутом `proxy_protocol_v2.enabled=true`.
Тогда балансировщик нагрузки добавляет в начало каждого соединения заголовок протокола PROXY с адресами клиента и
назначения, и mock-server читает его без дополнительных настроек. Укажите в
[`proxyProtocolTrustedSources`](configuration.md#доверенные-источники-протокола-proxy) адреса, с которых подключается
балансировщик нагрузки, и никакой другой источник не сможет прислать заголовок. При включённом сохранении IP клиента
цель видит адрес клиента, а не балансировщика, поэтому список не может назвать балансировщик: отключите сохранение для
целевой группы или ограничьте доступ к порту группой безопасности.

AWS Gateway Load Balancer доставляет трафик в пакетах GENEVE по UDP-порту 6081, а не как соединения TCP, и mock-server не
распаковывает GENEVE: используйте Network Load Balancer или таблицу маршрутов.

### Таблица маршрутов AWS

Запустите mock-server на экземпляре EC2 с выключенной проверкой источника и назначения, чтобы он принимал пакеты,
адресованные другим, и направьте целевой диапазон на его сетевой интерфейс. mock-server берёт назначение из заголовка
`Host` или из `SO_ORIGINAL_DST`, когда экземпляр перенаправляет трафик правилами `iptables`.

### Маршрут Google Cloud

Пользовательский статический маршрут направляет диапазон на виртуальную машину mock-server или на внутренний
балансировщик нагрузки перед группой таких машин:

```sh
gcloud compute routes create payments-to-mock-server \
  --network=test-vpc \
  --destination-range=10.20.0.0/16 \
  --next-hop-instance=mock-server-vm \
  --next-hop-instance-zone=us-east1-b \
  --priority=900
```

Назначение берётся из заголовка протокола PROXY, когда его присылает стоящий впереди балансировщик нагрузки или HAProxy,
иначе из заголовка `Host`.

### Пользовательский маршрут Azure

Запись таблицы маршрутов с типом следующего перехода `VirtualAppliance` и частным адресом mock-server, привязанная к
подсети, с включённой пересылкой IP на сетевом интерфейсе mock-server. Назначение берётся так же, как в Google Cloud.

### Шлюз по умолчанию

В любой сети сделайте хост mock-server шлюзом по умолчанию или экземпляром NAT тестовой подсети. Назначение берётся из
`SO_ORIGINAL_DST`, когда хост перенаправляет трафик на порт mock-server, иначе из заголовка `Host`.

> [!IMPORTANT]
> Всякий раз, когда маршрут делает хост mock-server следующим переходом (таблица маршрутов, статический маршрут,
> пользовательский маршрут, шлюз), хост должен пересылать пакеты (`sysctl -w net.ipv4.ip_forward=1`) и перенаправлять их
> на порт mock-server правилами `iptables` или `nftables`. Иначе он передаёт их дальше, и mock-server их никогда не видит.

### DNS сети

Преобразователь имён сети отвечает адресом mock-server для некоторых имён (зона с разделённым горизонтом или
переопределение). Когда клиенты обращаются к собственному DNS-серверу mock-server, он знает имя по своему ответу; когда
адрес выдаёт другой преобразователь, назначение берётся из заголовка `Host`.

## Доверьтесь центру сертификации

mock-server отвечает по HTTPS сертификатами, которые создаёт для каждого имени и подписывает своим центром сертификации.
Каждому способу на этой странице, который несёт HTTPS, нужно, чтобы приложение доверяло этому центру; это единственное
изменение, которого перехват избежать не может. Получите сертификат, который использует сервер:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Сервер также записывает его в `mockserver-ca.pem` в своём рабочем каталоге при запуске и пишет путь в журнал. Сертификат
— это встроенный центр сертификации по умолчанию, центр, который сервер создаёт при
`dynamicallyCreateCertificateAuthorityCertificate=true` (или `mock-server run --proxy-setup`), или ваш при
`certificateAuthorityCertificate` ([TLS и HTTPS](tls.md)). Добавьте его в JVM:

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem \
  -cacerts -storepass changeit -noprompt
```

или в систему Debian или Ubuntu:

```sh
sudo cp mock-server-ca.pem /usr/local/share/ca-certificates/mock-server-ca.crt
sudo update-ca-certificates
```

## Исключите собственный трафик mock-server из перенаправления

Когда правило брандмауэра перенаправляет исходящий трафик на mock-server, собственные соединения mock-server, те, что он
открывает для перенаправления запросов, перенаправляться не должны, иначе они вернутся к нему и зациклятся. В Linux
сначала, до любого правила `REDIRECT`, исключите из перенаправления пользователя, от имени которого работает mock-server:

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
```

Образ работает от пользователя 65532; используйте того, от имени которого работает ваш mock-server.

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| понять, как находится назначение, и запустить sidecar | [Прозрачный прокси](transparent-proxy.md) |
| проксировать, записывать и проверять трафик | [Начало работы с проксированием](proxy.md), [Запись и воспроизведение](record-and-replay.md) |
| отвечать на запросы DNS для имён, которые вы перенаправляете | [DNS](dns.md) |
| намеренно ломать перехваченный трафик | [Хаос-тестирование](chaos-testing.md) |
