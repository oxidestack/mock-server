# Interceptar tráfico sin cambiar la aplicación

<!-- languages:begin -->
[English](../../../guide/transparent-interception.md) · [Русский](../../ru/guide/transparent-interception.md) · [中文](../../zh/guide/transparent-interception.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/transparent-interception.md: ab8ef5cc6d63 -->

Las formas de enviar el tráfico saliente de una aplicación a través de mock-server sin cambiarla: un ajuste de proxy, una
regla de cortafuegos en el host, un sidecar en el pod, una ruta en la red de la nube, una respuesta DNS. Cada receta dice
cómo hay que configurar mock-server y cómo averigua luego adónde iba cada conexión. Cómo lo averigua está en
[Proxy transparente](transparent-proxy.md).

Los ejemplos siguen la aplicación de checkout de esa página, que llama a `payments.svc` y a `api.stripe.com`, con una
expectativa que responde a su `POST /charges` a `payments.svc`:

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

## Elegir una forma

Las formas se dividen en dos tipos:

- **La aplicación usa mock-server como su proxy.** Envía cada petición, o un `CONNECT` para HTTPS, con el destino
  incluido. No hay nada que recuperar y el modo de proxy transparente sigue desactivado. Es el tipo más sencillo y
  funciona allí donde la aplicación respeta un ajuste de proxy.
- **El tráfico se redirige a mock-server.** Una regla de cortafuegos, una ruta, un balanceador de carga o una respuesta
  DNS envía la conexión a mock-server en lugar de a su destino. Establece `transparentProxyEnabled=true`
  (`MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true`), para que mock-server recupere el destino.

```mermaid
flowchart TD
    accTitle: Elegir cómo enviar el tráfico de una aplicación a través de mock-server
    Q{¿La aplicación respeta un ajuste de proxy?} -->|sí| P[Ajustes de proxy: HTTP_PROXY, propiedades de la JVM, PAC]
    Q -->|no| K{¿Dónde se ejecuta?}
    K -->|pod de Kubernetes| S[Sidecar con iptables REDIRECT]
    K -->|host Linux| I[iptables o nftables REDIRECT]
    K -->|macOS, Windows| D[servidor DNS de mock-server, o pf, netsh]
    K -->|una subred de la nube| L[NLB con protocolo PROXY, o una ruta]
```

| Forma | Plataforma | Necesita | Destino a partir de | Alcance |
| --- | --- | --- | --- | --- |
| [`HTTP_PROXY`, `HTTPS_PROXY`](#variables-de-entorno-de-proxy) | cualquiera | nada | la petición | un proceso o contenedor |
| [Propiedades de proxy de la JVM](#aplicaciones-java) | cualquiera | nada | la petición | una JVM |
| [Archivo PAC](#un-archivo-pac) | cualquiera | nada | la petición | un navegador o el sistema |
| [Opción de arranque del navegador](#navegadores-bajo-prueba) | cualquiera | nada | la petición | un navegador |
| [Contenedor de servicio de CI](#pipelines-de-ci) | cualquier CI | nada | la petición | un trabajo |
| [proxychains](#proxychains) | Linux, macOS | una instalación | la petición | un comando |
| [Servidor DNS de mock-server](#el-servidor-dns-de-mock-server) | cualquiera | puerto 53, o un reenviador | una respuesta DNS | el resolvedor de un host |
| [`iptables`, `nftables`](#iptables-o-nftables-en-linux) | Linux | root | `SO_ORIGINAL_DST` | un host |
| [TPROXY](#tproxy-en-lugar-de-redirect) | Linux | root; `CAP_NET_ADMIN` para mock-server | la dirección del socket | un host |
| [pf](#pf-en-macos-y-bsd) | macOS, BSD | root | la cabecera `Host` | un host |
| [netsh portproxy](#netsh-en-windows) | Windows | Administrador | la cabecera `Host` | un host |
| [Sidecar del pod](#un-sidecar-en-el-pod) | Kubernetes | `NET_ADMIN` en un contenedor init | `SO_ORIGINAL_DST` | un pod |
| [DaemonSet](#todos-los-pods-de-un-nodo) | Kubernetes | `NET_ADMIN`, `hostNetwork` | `SO_ORIGINAL_DST` | un nodo |
| [`VirtualService` de Istio](#istio) | Kubernetes con Istio | configuración de la malla | la petición | un nombre de host |
| [Gateway de Compose](#gateway-de-docker-compose) | Docker en Linux | privilegios del host | `SO_ORIGINAL_DST` | una red |
| [eBPF](#ebpf) | Linux | `CAP_BPF`, un programa BPF | el mapa BPF | un host o pod |
| [AWS NLB](#aws-network-load-balancer) | AWS | administrador de red | la cabecera del protocolo PROXY | un grupo de destino |
| [Tabla de rutas de AWS](#tabla-de-rutas-de-aws) | AWS | administrador de red | la cabecera `Host`, o `SO_ORIGINAL_DST` | una subred |
| [Ruta de GCP](#ruta-de-google-cloud) | GCP | administrador de red | la cabecera `Host`, o una cabecera PROXY | una VPC |
| [Ruta de Azure](#ruta-definida-por-el-usuario-de-azure) | Azure | administrador de red | la cabecera `Host`, o una cabecera PROXY | una subred |
| [Gateway por defecto](#una-puerta-de-enlace-por-defecto) | cualquier red | administrador de red | `SO_ORIGINAL_DST`, o la cabecera `Host` | una subred |
| [DNS de red](#dns-de-red) | cualquiera | administrador de DNS | una respuesta DNS, o la cabecera `Host` | una zona |

Para HTTPS, todas las formas necesitan que la aplicación [confíe en la autoridad certificadora de
mock-server](#confiar-en-la-autoridad-certificadora); toda regla de cortafuegos necesita [dejar salir el tráfico propio de
mock-server](#dejar-fuera-el-tráfico-propio-de-mock-server).

## Ajustes de proxy

La aplicación envía sus peticiones a mock-server y nombra ella misma su destino. mock-server las compara con las
expectativas y reenvía lo que no coincide con ninguna.

### Variables de entorno de proxy

La mayoría de los clientes HTTP leen `HTTP_PROXY`, `HTTPS_PROXY` y `NO_PROXY`:

```sh
export HTTP_PROXY=http://localhost:1080
export HTTPS_PROXY=http://localhost:1080
export NO_PROXY=localhost,127.0.0.1
```

`curl` las respeta, y también su opción `-x`. La llamada de pago de la aplicación de checkout la responde la expectativa
de arriba:

```bash status=201
curl -i -x http://localhost:1080 -X POST http://payments.svc/charges -d '{"amount": 1999}'
```

```text
HTTP/1.1 201 Created
connection: keep-alive
content-length: 37

{"id": "ch_1", "status": "succeeded"}
```

### Aplicaciones Java

La JVM lee sus propias propiedades, no las variables:

```sh
java -Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080 \
     -Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080 \
     -jar checkout.jar
```

El módulo `http` propio de Node.js no lee ninguna de las dos; el paquete `global-agent` le añade las variables:

```sh
GLOBAL_AGENT_HTTP_PROXY=http://localhost:1080 node -r global-agent/bootstrap checkout.js
```

### Un archivo PAC

Un archivo de configuración automática de proxy envía solo algunos hosts a través de mock-server. Sírvelo desde cualquier
servidor web y establece su URL como configuración de proxy del sistema o del navegador:

```javascript
function FindProxyForURL(url, host) {
  if (host === "payments.svc" || shExpMatch(host, "*.stripe.com")) {
    return "PROXY localhost:1080";
  }
  return "DIRECT";
}
```

### Navegadores bajo prueba

Selenium, Playwright y Puppeteer pasan un proxy al navegador que arrancan:

```text
chromium --proxy-server="http://localhost:1080"
```

### Pipelines de CI

Arranca mock-server como contenedor de servicio y da al paso de pruebas las variables de proxy. No hace falta ninguna
regla de cortafuegos, así que esto funciona en cualquier CI:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.4.1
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

`proxychains-ng` intercepta las llamadas `connect()` del programa que arranca y las envía a través de mock-server como
peticiones `CONNECT`:

```text
# ~/.proxychains/proxychains.conf
[ProxyList]
http 127.0.0.1 1080
```

```sh
proxychains4 ./checkout
```

## En un host

A partir de aquí el tráfico se redirige, así que mock-server se ejecuta con `transparentProxyEnabled=true`.

### iptables o nftables en Linux

Redirige a mock-server el HTTP y el HTTPS salientes del host, después de dejar salir al propio usuario de mock-server.
mock-server lee el destino de cada conexión con `SO_ORIGINAL_DST`:

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
iptables -t nat -A OUTPUT -p tcp --dport 80  -j REDIRECT --to-port 1080
iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
```

Lo mismo con `nftables`:

```text
table ip nat {
  chain output {
    type nat hook output priority -100;
    meta skuid 65532 return
    tcp dport { 80, 443 } redirect to :1080
  }
}
```

### TPROXY en lugar de REDIRECT

El objetivo `TPROXY` entrega una conexión sin reescribir su destino, así que mock-server lo lee del propio socket.
Establece `transparentProxyTproxy=true` junto a `transparentProxyEnabled=true`, da a mock-server `CAP_NET_ADMIN` (enlaza
su puerto con `IP_TRANSPARENT`) y enruta los paquetes marcados al host local:

```sh
ip route add local 0.0.0.0/0 dev lo table 100
ip rule add fwmark 1 lookup 100
iptables -t mangle -A PREROUTING -p tcp --dport 80 -j TPROXY --tproxy-mark 0x1/0x1 --on-port 1080
```

Las conexiones que sigan llegando por una regla `REDIRECT` se resuelven con `SO_ORIGINAL_DST` como antes.

### pf en macOS y BSD

`pf` redirige con reglas `rdr`. Las fuentes del kernel son las de Linux, así que mock-server toma el destino de la
cabecera `Host`:

```text
# /etc/pf.anchors/mock-server
rdr pass on lo0 proto tcp from any to any port 80  -> 127.0.0.1 port 1080
rdr pass on lo0 proto tcp from any to any port 443 -> 127.0.0.1 port 1080
```

```sh
sudo pfctl -f /etc/pf.anchors/mock-server -e
```

Cargar el archivo de ancla de este modo reemplaza todo el conjunto de reglas activo, lo que conviene a una máquina de
desarrollo. En un host compartido, añade `anchor "mock-server"` y `load anchor "mock-server" from "/etc/pf.anchors/mock-server"`
a `/etc/pf.conf` y recárgalo con `sudo pfctl -f /etc/pf.conf`.

### netsh en Windows

`netsh interface portproxy` reenvía un puerto local a mock-server; el destino viene de la cabecera `Host`:

```text
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=80  connectaddress=127.0.0.1 connectport=1080
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=443 connectaddress=127.0.0.1 connectport=1080
```

Las herramientas que reescriben paquetes en Windows, como WinDivert, necesitan controladores que mock-server no incluye.
Allí las variables de proxy son la opción más sencilla.

### El servidor DNS de mock-server

mock-server tiene un servidor DNS. Apunta el resolvedor de un host a él y dale una expectativa DNS que responda a cada
nombre que quieras interceptar, aquí `payments.svc`, con un registro `A` con la propia dirección de mock-server
([Simular DNS](dns.md)). Cuando un cliente se conecta entonces a esa dirección, mock-server sabe por su respuesta qué
nombre quería el cliente. No hace falta ninguna regla de cortafuegos, en ningún sistema operativo:

```sh
MOCKSERVER_DNS_ENABLED=true MOCKSERVER_DNS_PORT=5053 MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true \
  mock-server run -p 1080
```

Dale un puerto fijo: el valor por defecto, `0`, toma cualquier puerto libre, y ningún resolvedor puede apuntar a uno así.
El puerto 53 necesita el privilegio de enlazarlo; un puerto libre por encima de 1024 necesita un reenviador delante, como
`dnsmasq` para un dominio:

```text
server=/payments.svc/127.0.0.1#5053
```

o el resolvedor de todo el host, cuando mock-server escucha en el 53:

```text
# /etc/resolv.conf
nameserver 127.0.0.1
```

Cuando mock-server no puede enlazar su puerto DNS, porque otro resolvedor lo tiene o porque el proceso no puede
enlazarlo, no arranca e indica qué puerto y por qué.

## En contenedores y Kubernetes

### Un sidecar en el pod

Un contenedor init redirige el tráfico saliente del pod a un contenedor mock-server del mismo pod, que lee cada destino
con `SO_ORIGINAL_DST`. [Proxy transparente](transparent-proxy.md) tiene la especificación del pod y el webhook de
admisión que añade ambos contenedores a un pod que los pide.

### Todos los pods de un nodo

Un DaemonSet ejecuta mock-server en cada nodo, con `hostNetwork: true` y `NET_ADMIN`, y las reglas `iptables` del espacio
de nombres de red del nodo redirigen el tráfico de los pods:

```sh
iptables -t nat -A PREROUTING -p tcp --dport 80 -j REDIRECT --to-port 1080
```

Esto alcanza a todos los pods del nodo salvo que se acote la regla, con `-m set --match-set` o una coincidencia de
cgroup. La admisión de seguridad de pods puede negar `hostNetwork` y `NET_ADMIN`.

### Istio

En una malla que ya enruta a través de Envoy, enruta un host a un Deployment y un Service de mock-server corrientes con un
`VirtualService`. La malla conserva la cabecera `Host`, así que mock-server recibe peticiones normales y el modo de proxy
transparente sigue desactivado:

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

### Gateway de Docker Compose

En una red de Compose, haz que el contenedor de mock-server sea la puerta de enlace de la red, de modo que el tráfico de
los demás contenedores salga a través de él:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.4.1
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

El tráfico que pasa por la puerta de enlace aún tiene que redirigirse al puerto de mock-server, con reglas `iptables` en
el host o en el contenedor, lo que necesita privilegios del host; `SO_ORIGINAL_DST` da entonces el destino. Con
Testcontainers, las variables de proxy son más sencillas.

### eBPF

Un programa BPF que despliegas, por ejemplo desde un contenedor init, registra el destino de cada conexión antes de que se
reescriba, en un mapa anclado con clave de cookie de socket; mock-server lo lee con `transparentProxyEbpf=true`, desde
`transparentProxyEbpfMapPath` (`/sys/fs/bpf/mockserver_orig_dst` por defecto). Necesita Linux y `CAP_BPF`, y no carga
ningún programa por sí mismo.

## En una red o en la nube

Estas envían a mock-server el tráfico de toda una subred, sin configurar nada en los clientes.

### AWS Network Load Balancer

Pon mock-server, en una instancia EC2 o una tarea ECS, en un grupo de destino con el atributo
`proxy_protocol_v2.enabled=true`. El balanceador de carga antepone entonces una cabecera del protocolo PROXY a cada
conexión, con las direcciones del cliente y del destino, y mock-server la lee sin más ajustes. Asigna a
[`proxyProtocolTrustedSources`](configuration.md#orígenes-de-confianza-del-protocolo-proxy) las direcciones desde las
que se conecta el balanceador, y ningún otro origen podrá enviar una cabecera. Con la conservación de la IP del cliente
activada, el destino ve la dirección del cliente y no la del balanceador, así que la lista no puede nombrar al
balanceador: desactiva la conservación en el grupo de destino o limita con un grupo de seguridad quién puede llegar al
puerto.

AWS Gateway Load Balancer entrega el tráfico en paquetes GENEVE sobre el puerto UDP 6081, no como conexiones TCP, y
mock-server no desencapsula GENEVE: usa un Network Load Balancer o una tabla de rutas.

### Tabla de rutas de AWS

Ejecuta mock-server en una instancia EC2 con la comprobación de origen y destino desactivada, de modo que acepte paquetes
dirigidos a otros, y enruta el rango de destino a su interfaz de red. mock-server toma el destino de la cabecera `Host`,
o de `SO_ORIGINAL_DST` cuando la instancia redirige el tráfico con `iptables`.

### Ruta de Google Cloud

Una ruta estática personalizada envía un rango a una VM de mock-server, o a un balanceador de carga interno delante de un
grupo de ellas:

```sh
gcloud compute routes create payments-to-mock-server \
  --network=test-vpc \
  --destination-range=10.20.0.0/16 \
  --next-hop-instance=mock-server-vm \
  --next-hop-instance-zone=us-east1-b \
  --priority=900
```

El destino viene de una cabecera del protocolo PROXY cuando la envía un balanceador de carga o HAProxy situado delante;
si no, de la cabecera `Host`.

### Ruta definida por el usuario de Azure

Una entrada de la tabla de rutas con tipo de siguiente salto `VirtualAppliance` y la dirección privada de mock-server,
asociada a la subred, con el reenvío de IP activado en la interfaz de red de mock-server. El destino viene como en Google
Cloud.

### Una puerta de enlace por defecto

En cualquier red, haz que el host de mock-server sea la puerta de enlace por defecto, o la instancia NAT, de la subred de
pruebas. El destino viene de `SO_ORIGINAL_DST` cuando el host redirige el tráfico al puerto de mock-server; si no, de la
cabecera `Host`.

> [!IMPORTANT]
> Siempre que una ruta convierte el host de mock-server en el siguiente salto (una tabla de rutas, una ruta estática, una
> ruta definida por el usuario, una puerta de enlace), el host debe reenviar paquetes (`sysctl -w net.ipv4.ip_forward=1`)
> y redirigirlos al puerto de mock-server con `iptables` o `nftables`. Si no, los pasa de largo y mock-server no los ve
> nunca.

### DNS de red

El resolvedor de la red responde la dirección de mock-server para algunos nombres (una zona de horizonte dividido o una
sobrescritura). Cuando los clientes consultan el propio servidor DNS de mock-server, este conoce el nombre por su
respuesta; cuando otro resolvedor reparte la dirección, el destino viene de la cabecera `Host`.

## Confiar en la autoridad certificadora

mock-server responde HTTPS con certificados que genera para cada nombre, firmados por su autoridad certificadora. Todas
las formas de esta página que transportan HTTPS necesitan que la aplicación confíe en esa autoridad; es el único cambio
que la interceptación no puede evitar. Obtén el certificado que usa el servidor:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

El servidor también lo escribe en `mockserver-ca.pem` en su directorio de trabajo al arrancar y registra la ruta. El
certificado es la autoridad incorporada por defecto, una que el servidor genera con
`dynamicallyCreateCertificateAuthorityCertificate=true` (o `mock-server run --proxy-setup`), o la tuya con
`certificateAuthorityCertificate` ([TLS y HTTPS](tls.md)). Añádelo a una JVM:

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem \
  -cacerts -storepass changeit -noprompt
```

o a un sistema Debian o Ubuntu:

```sh
sudo cp mock-server-ca.pem /usr/local/share/ca-certificates/mock-server-ca.crt
sudo update-ca-certificates
```

## Dejar fuera el tráfico propio de mock-server

Cuando una regla de cortafuegos redirige el tráfico saliente a mock-server, las propias conexiones de mock-server, las
que abre para reenviar peticiones, no deben redirigirse, o volverían a él y entrarían en bucle. En Linux, deja salir
primero al usuario con el que se ejecuta mock-server, antes de cualquier regla `REDIRECT`:

```sh
iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
```

La imagen se ejecuta como el usuario 65532; usa el usuario con el que se ejecute tu mock-server.

## Adónde ir después

| Para | Lee |
| --- | --- |
| entender cómo se encuentra el destino y ejecutar el sidecar | [Proxy transparente](transparent-proxy.md) |
| hacer de proxy, grabar y verificar tráfico | [Primeros pasos con el proxy](proxy.md), [Grabar y reproducir](record-and-replay.md) |
| responder consultas DNS para los nombres que redirigas | [DNS](dns.md) |
| romper a propósito el tráfico interceptado | [Pruebas de caos](chaos-testing.md) |
