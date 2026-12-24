# Proxy transparente

<!-- languages:begin -->
[English](../../../guide/transparent-proxy.md) · [Русский](../../ru/guide/transparent-proxy.md) · [中文](../../zh/guide/transparent-proxy.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/transparent-proxy.md: 935f4a68add5 -->

En modo de proxy transparente, mock-server recibe conexiones que se redirigieron hacia él cuando iban a otra parte, por
una regla de cortafuegos, un balanceador de carga o una respuesta DNS, y averigua adónde se dirigía cada una. Responde a
las peticiones que coinciden con una expectativa y reenvía las demás a ese destino original. La aplicación no necesita
ningún ajuste de proxy ni cambio alguno. Esta página trata del modo en sí: cómo encuentra el destino y cómo ejecutarlo
junto a una aplicación en Kubernetes. [Intercepción transparente](transparent-interception.md) tiene una receta para
cada forma de enviarle el tráfico.

Los ejemplos siguen una aplicación de pago cuyo pod llama a `payments.svc` en el puerto 80 y a `api.stripe.com` en el
puerto 443; mock-server se ejecuta a su lado, responde a algunas de las llamadas de pago y deja pasar el resto.

```mermaid
flowchart LR
    accTitle: Una conexión redirigida llega a mock-server, que la responde o la reenvía a su destino original
    A[Aplicación de pago] -->|connect payments.svc:80| R[iptables REDIRECT]
    R -->|al puerto 1080| M[mock-server]
    M -->|la expectativa coincide| A
    M -->|sin coincidencia: reenvío| P[payments.svc:80]
```

## Activarlo

Pon `transparentProxyEnabled` en `true`, con la variable de entorno `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true` o la
propiedad del sistema `-Dmockserver.transparentProxyEnabled=true`. Entonces cada conexión se trata como una que va hacia
otro servidor: su destino original se resuelve [como se explica más abajo](#cómo-se-encuentra-el-destino) y una petición
que no coincide con ninguna expectativa se reenvía allí.

Las expectativas se escriben igual que para cualquier otra petición. Una que deba responder solo a las peticiones del
servicio de pagos nombra su host:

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

Entonces mock-server responde al `POST http://payments.svc/charges` de la aplicación de pago, y sus demás llamadas a
`payments.svc` llegan al servicio real. Lo que el servidor puede hacer con el tráfico es lo mismo que con cualquier
petición con proxy: [grabarlo](record-and-replay.md), [verificarlo](proxy-verification.md) o
[romperlo a propósito](chaos-testing.md).

HTTPS funciona igual en cuanto la aplicación confía en la autoridad de certificación de mock-server: mock-server termina
la conexión TLS, con un certificado para el nombre que pidió el cliente, y lee las peticiones que van dentro
([Intercepción transparente](transparent-interception.md)).

## Ejecutarlo junto a una aplicación en Kubernetes

En un pod, un contenedor de inicialización prepara reglas de `iptables` que envían las conexiones HTTP y HTTPS salientes
del pod al puerto de mock-server, y mock-server se ejecuta como segundo contenedor del pod. El contenedor de
inicialización necesita la capacidad (capability) `NET_ADMIN`; mock-server no.

```yaml
spec:
  initContainers:
    - name: redirect-to-mock-server
      image: alpine:3.19
      securityContext:
        capabilities:
          add: ["NET_ADMIN"]
      command:
        - sh
        - -c
        - |
          apk add --no-cache iptables
          # primero: dejar salir las conexiones del propio mock-server (usuario 65532), o volverán a él
          iptables -t nat -I OUTPUT -m owner --uid-owner 65532 -j RETURN
          # después: enviar HTTP y HTTPS a mock-server
          iptables -t nat -A OUTPUT -p tcp --dport 80 -j REDIRECT --to-port 1080
          iptables -t nat -A OUTPUT -p tcp --dport 443 -j REDIRECT --to-port 1080
  containers:
    - name: checkout
      image: checkout:1.4.0
    - name: mock-server
      image: quay.io/oxidestack/mock-server:9.4.1
      env:
        - name: MOCKSERVER_TRANSPARENT_PROXY_ENABLED
          value: "true"
```

La regla `RETURN` para el usuario del propio mock-server debe ir antes que las reglas `REDIRECT`. Sin ella, la conexión
que mock-server abre para reenviar una petición se redirige de vuelta a mock-server y la petición entra en bucle. La
imagen se ejecuta como el usuario 65532, igual que el chart de Helm de este proyecto (`app.runAsUser`); usa el usuario
con el que se ejecute tu contenedor de mock-server.

El chart de Helm de este proyecto no añade el sidecar ni el contenedor de inicialización: rechaza `sidecar.enabled`.
Escríbelos en la especificación del pod de la aplicación como arriba, o deja que los añada el webhook de admisión.

### Añadir el sidecar con el webhook de admisión

El webhook de admisión del repositorio, `k8s-webhook/`, es un webhook de admisión mutante (mutating): cuando se crea un
pod que lo pide, le añade el contenedor de inicialización y el contenedor de mock-server. Su imagen aún no está
publicada: constrúyela con `make webhook-image`, súbela a tu registro y despliégala con un Service y una
`MutatingWebhookConfiguration` que envíe las creaciones de pods a su ruta `/inject` por HTTPS. El chart de este proyecto
no lo despliega (rechaza `webhook.enabled`).

Un pod pide el sidecar con una anotación en su plantilla:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
spec:
  template:
    metadata:
      annotations:
        mockserver.org/inject: "true"
    spec:
      containers:
        - name: checkout
          image: checkout:1.4.0
```

El webhook añade entonces:

- un contenedor de inicialización, `mockserver-iptables-init`, con la imagen `IPTABLES_IMAGE`, con la regla `RETURN` para
  el usuario `EXCLUDE_UID` y una regla `REDIRECT` para cada puerto de `REDIRECT_PORTS`;
- un contenedor `mockserver-sidecar`, con la imagen `MOCKSERVER_IMAGE`, que se ejecuta como el usuario `EXCLUDE_UID`,
  con `MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true` y sondas de disponibilidad y de vida;
- la anotación `mockserver.org/injected: "true"`, para que un pod nunca se modifique dos veces.

Se configura mediante su entorno:

| Variable | Valor por defecto | Qué establece |
| --- | --- | --- |
| `MOCKSERVER_IMAGE` | ninguno útil: defínela siempre | la imagen del sidecar, `quay.io/oxidestack/mock-server:9.4.1` |
| `IPTABLES_IMAGE` | `alpine:3.19` | la imagen del contenedor de inicialización |
| `MOCKSERVER_PORT` | `1080` | el puerto del sidecar y el destino de la redirección |
| `REDIRECT_PORTS` | `80,443` | los puertos que se redirigen al sidecar |
| `EXCLUDE_UID` | `65534` | el usuario del sidecar y el usuario al que la regla `RETURN` deja salir |
| `LOG_LEVEL` | `INFO` | el nivel de registro del sidecar |
| `WEBHOOK_PORT` | `8443` | el puerto HTTPS propio del webhook |
| `WEBHOOK_TLS_CERT_FILE`, `WEBHOOK_TLS_KEY_FILE` | `/etc/webhook/tls/tls.crt`, `/etc/webhook/tls/tls.key` | el certificado y la clave del webhook, en los que debe confiar el servidor de la API |

Da a la `MutatingWebhookConfiguration` `failurePolicy: Ignore` si los pods deben arrancar aunque el webhook esté caído, y
un `namespaceSelector` (por ejemplo la etiqueta `mockserver.org/sidecar-injection=enabled`) para limitarlo a los
espacios de nombres en los que haces pruebas.

## Cómo se encuentra el destino

Una conexión redirigida llega dirigida a mock-server, así que la dirección que quería el cliente ya no consta en ella.
El servidor la necesita dos veces: para emparejar una expectativa por host y para reenviar la petición. Una cabecera del
protocolo PROXY, cuando la conexión la trae, decide siempre; si no, el servidor consulta una cadena de fuentes en orden y
toma la primera respuesta:

```mermaid
flowchart TD
    accTitle: El orden en que mock-server busca el destino original de una conexión
    C[Llega una conexión] --> H{¿Empieza con una cabecera del protocolo PROXY?}
    H -->|sí| U[Usar el destino de la cabecera]
    H -->|no| T{¿transparentProxyTproxy activado?}
    T -->|sí| U2[Usar la dirección local del socket]
    T -->|no| E{¿eBPF activado y el mapa tiene el socket?}
    E -->|sí| U3[Usar la entrada del mapa]
    E -->|no| O{¿SO_ORIGINAL_DST responde?}
    O -->|sí| U4[Usar la dirección previa a la redirección]
    O -->|no| K{¿La tabla conntrack tiene la conexión?}
    K -->|sí| U6[Usar el destino original de la tabla]
    K -->|no| D{¿La dirección la dio el servidor DNS?}
    D -->|sí| U5[Usar el nombre por el que se preguntó]
    D -->|no| HH[Usar la cabecera Host]
```

### Una cabecera del protocolo PROXY

Un balanceador de carga delante de mock-server, como un AWS Network Load Balancer con `proxy_protocol_v2.enabled`,
HAProxy con `send-proxy` o `send-proxy-v2`, o nginx con `proxy_protocol on`, puede anteponer a cada conexión una
cabecera que indica la dirección del cliente y la dirección a la que se conectó. Con el modo de proxy transparente
activado, mock-server lee esa cabecera, en cualquiera de sus dos versiones, en el mismo puerto (la versión 1 es una
línea de texto; la 2, binaria), y su destino tiene prioridad sobre cualquier otra fuente.

```text
PROXY TCP4 10.0.3.17 10.0.8.40 51744 80\r\n
PROXY TCP6 2001:db8::17 2001:db8::40 51744 443\r\n
PROXY UNKNOWN\r\n
```

- El destino se toma en conexiones IPv4 e IPv6. Una cabecera `LOCAL` de la versión 2 (una comprobación de estado), una
  dirección de socket Unix o `PROXY UNKNOWN` no dan ninguno, y la cadena continúa.
- Una conexión que no empieza con una cabecera se lee tal cual: no hay nada que configurar.
- Tras la cabecera, la conexión se trata como cualquier otra: las peticiones HTTP/1.1 y HTTP/2 se emparejan y, cuando
  ninguna coincide, se reenvían al destino de la cabecera; TLS se termina; todo lo demás se reenvía como binario, salvo
  que lo capture una expectativa binaria ([Configuración](configuration.md), `matchBinaryExpectationsWhenProxying`).
- La dirección de cliente de cada petición, `remoteAddress` en las callbacks y las plantillas de respuesta, es la
  dirección y el puerto de origen de la cabecera, no los del balanceador.

> [!WARNING]
> Cualquiera que pueda llegar directamente a mock-server puede enviar una cabecera propia y así elegir adónde se reenvían
> sus peticiones y qué dirección de cliente llevan, incluida la del registro de auditoría del plano de control. Activa el
> modo de proxy transparente solo donde todas las conexiones pasen por un balanceador de carga de confianza, y asigna a
> [`proxyProtocolTrustedSources`](configuration.md#orígenes-de-confianza-del-protocolo-proxy) la dirección de ese
> balanceador: una conexión de cualquier otro origen que empiece con una cabecera se cierra.

```text
MOCKSERVER_TRANSPARENT_PROXY_ENABLED=true
MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES=10.0.8.0/24
```

- El destino de una cabecera de la versión 1 debe ser una dirección IP de la familia que declara la cabecera (`TCP4`,
  una dirección IPv4; `TCP6`, una IPv6); un nombre de host o una dirección de la otra familia hace que la cabecera
  esté mal formada y se ignora.

### TPROXY

El objetivo `TPROXY` de `iptables` entrega una conexión sin cambiar su destino, de modo que la dirección local del
socket es el destino original y no hay que buscar nada. Actívalo con `transparentProxyTproxy=true`, junto a
`transparentProxyEnabled`. mock-server enlaza entonces su socket de escucha con `IP_TRANSPARENT`, lo que requiere Linux y
`CAP_NET_ADMIN` en el contenedor de mock-server. [Intercepción
transparente](transparent-interception.md) tiene las reglas.

### Metadatos de socket con eBPF

Un programa BPF tuyo puede registrar el destino de cada conexión antes de que se reescriba, en un mapa hash BPF fijado
(pinned) con el cookie del socket como clave y, como valor, la dirección IPv4 y el puerto (seis bytes, en orden de red).
Con `transparentProxyEbpf=true`, mock-server lee ese mapa en `transparentProxyEbpfMapPath` (por defecto
`/sys/fs/bpf/mockserver_orig_dst`). Solo lee el mapa: cargar y enganchar el programa es cosa tuya. Requiere Linux y
`CAP_BPF`.

### SO_ORIGINAL_DST

En Linux, una conexión entregada por una regla `REDIRECT` de `iptables` o `nftables` conserva su dirección anterior a la
regla, y mock-server la lee con la opción de socket `SO_ORIGINAL_DST`. Esto es lo que responde en el pod de arriba, en
cualquier host Linux con tales reglas, en la imagen y en el binario de Linux, sin ninguna opción que establecer y sin
ninguna capability en el contenedor de mock-server.

### La tabla conntrack

Donde `SO_ORIGINAL_DST` no da ninguna dirección, en Linux mock-server busca la conexión en la tabla de seguimiento de
conexiones del núcleo, `/proc/net/nf_conntrack` (o el antiguo `/proc/net/ip_conntrack` si ese archivo no se puede
leer). Una entrada de una conexión TCP establecida desde la dirección y el puerto del cliente hacia el destino original,
cuya respuesta sale de la dirección y el puerto del propio mock-server, da ese destino original. La tabla se lee en cada
una de esas conexiones, hasta 200 000 líneas; una tabla ausente, ilegible o más larga, o la falta de una entrada
coincidente, no da respuesta y la cadena continúa. Una dirección IPv6 se compara como el texto que imprime el núcleo,
así que una dirección con una serie de grupos de ceros, como `::1`, no encuentra entrada.

### Una respuesta DNS

Cuando el [servidor DNS](dns.md) propio de mock-server está activado (`dnsEnabled=true`) y responde a una consulta de un
nombre con una dirección, recuerda para qué nombre dio esa dirección. Un cliente que después se conecta a esa dirección
se entiende que quiere ese nombre, de modo que el emparejamiento y el reenvío funcionan por nombre aunque el cliente se
conectara por dirección. Todas las fuentes anteriores van primero, así que un destino realmente redirigido siempre gana;
el nombre se vuelve a resolver cuando se reenvía la petición.

### La cabecera Host

Cuando nada más responde, el destino es la cabecera `Host` de la petición; en HTTPS, la cabecera `Host` de la petición
que va dentro de la conexión TLS. Los clientes HTTP siempre la envían.

### Túneles dentro de una conexión redirigida

Un cliente que envía `CONNECT`, o una petición SOCKS, por una conexión redirigida (porque `HTTPS_PROXY` también apunta al
puerto redirigido, por ejemplo) se trata como en cualquier otra conexión: mock-server abre el túnel hacia sí mismo,
empareja las peticiones de su interior y reenvía las que ninguna expectativa captura al host y puerto que nombró la
petición `CONNECT` o SOCKS, no al destino original. Lo mismo ocurre cuando se establece `proxyRemoteHost`.

## Dónde funciona

| Dónde | Qué encuentra el destino | Nota |
| --- | --- | --- |
| un pod de Kubernetes con `iptables` `REDIRECT` | `SO_ORIGINAL_DST`, luego la cabecera `Host` | el patrón de arriba |
| detrás de AWS NLB, HAProxy o nginx con el protocolo PROXY | la cabecera del protocolo PROXY | se detecta sola |
| un host Linux con reglas de `iptables` o `nftables` | `SO_ORIGINAL_DST`, luego la cabecera `Host` | |
| una ruta en la nube que le envía el tráfico de una subred | la cabecera `Host` | salvo que el host también redirija |
| macOS, BSD, Windows | una respuesta DNS, luego la cabecera `Host` | las fuentes del núcleo son de Linux |

[Intercepción transparente](transparent-interception.md) tiene estos casos y más, cada uno como una receta.

## Límites

- **Las fuentes del núcleo necesitan Linux.** TPROXY, eBPF, `SO_ORIGINAL_DST` y la tabla conntrack son de Linux; en otros sistemas el
  servidor encuentra el destino a partir de sus respuestas DNS y de la cabecera `Host`.
- **Algo más tiene que redirigir el tráfico.** mock-server no añade reglas de cortafuegos por sí mismo: lo hace un
  contenedor de inicialización, el webhook de admisión o la configuración de tu host.
- **Capabilities.** `NET_ADMIN` para lo que instale las reglas de `iptables`; `CAP_NET_ADMIN` en el contenedor del propio
  mock-server solo con TPROXY; `CAP_BPF` con eBPF.

## Referencia

| Propiedad | Variable de entorno | Valor por defecto | Efecto |
| --- | --- | --- | --- |
| `transparentProxyEnabled` | `MOCKSERVER_TRANSPARENT_PROXY_ENABLED` | `false` | tratar cada conexión como redirigida: resolver su destino original y reenviar allí las peticiones sin coincidencia |
| `transparentProxyTproxy` | `MOCKSERVER_TRANSPARENT_PROXY_TPROXY` | `false` | enlazar con `IP_TRANSPARENT` y leer el destino de la dirección local del socket; Linux, `CAP_NET_ADMIN` |
| `transparentProxyEbpf` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF` | `false` | leer el destino de un mapa BPF fijado; Linux, `CAP_BPF` |
| `transparentProxyEbpfMapPath` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH` | `/sys/fs/bpf/mockserver_orig_dst` | la ruta del mapa |
| `proxyProtocolTrustedSources` | `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES` | vacío (cualquier origen) | los únicos orígenes de los que se acepta una cabecera del protocolo PROXY |

## Adónde ir después

| Para | Lee |
| --- | --- |
| enviar tráfico a mock-server desde un host, una red, una nube o CI | [Intercepción transparente](transparent-interception.md) |
| poner mock-server delante de una dependencia sin redirigir nada | [Proxy de caos en Kubernetes](chaos-kubernetes.md), [Aislar un solo servicio](isolating-single-service.md) |
| añadir latencia y errores al tráfico interceptado | [Pruebas de caos](chaos-testing.md) |
