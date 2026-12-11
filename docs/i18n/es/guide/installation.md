# Instalación

<!-- languages:begin -->
[English](../../../guide/installation.md) · [Русский](../../ru/guide/installation.md) · [中文](../../zh/guide/installation.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/installation.md: 0053c6d7973c -->

mock-server es un único ejecutable estático, `mock-server`. Puede ejecutarlo como imagen de contenedor, instalarlo en
Kubernetes con su chart de Helm, descargarlo de una versión o compilarlo desde este repositorio. Esta página explica
cada opción, cómo configurar la imagen y comprobar su salud, y cómo llega al servidor un conjunto de pruebas Java.

Cada versión publica:

| Qué | Dónde | Firmado |
| --- | --- | --- |
| la imagen de contenedor, para `linux/amd64` y `linux/arm64` | `quay.io/oxidestack/mock-server`, replicada en `ghcr.io/oxidestack/mock-server` | sí, con SBOM y procedencia de la compilación |
| el chart de Helm | `oci://quay.io/oxidestack/charts/mock-server`, replicado en ghcr.io | sí |
| el ejecutable para Linux y macOS | la [versión de GitHub](https://github.com/oxidestack/mock-server/releases) | sí, con SBOM |

No hay fórmula de Homebrew, paquete npm ni archivo Java de este servidor: `brew install mockserver`,
`npx mockserver-node` y el jar `mockserver-netty` arrancan otro servidor, el de Java. Las bibliotecas cliente se usan
tal cual ([Clientes](clients.md)), y un conjunto de pruebas Java arranca este servidor como muestra
[Desde pruebas Java](#desde-pruebas-java).

## Ejecutar la imagen

Con [Docker](https://docs.docker.com/get-docker/) instalado, un comando arranca el servidor:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

La imagen contiene el ejecutable y nada más. Escucha en un solo puerto, `1080`, para los mocks, el proxy y el plano de
control, tanto por HTTP como por HTTPS y SOCKS; `-p` lo asigna a un puerto de su máquina. Para que Docker elija uno
libre, use `-P` y lea el puerto en `docker ps`:

```sh
docker run -d --rm -P quay.io/oxidestack/mock-server:9.2.1
docker ps
```

### Descargar la imagen

`docker run` descarga una imagen que no tiene; haga pull para asegurarse de tener la imagen actual de la etiqueta:

```sh
docker pull quay.io/oxidestack/mock-server:9.2.1
```

La misma imagen, con el mismo digest, firma y atestaciones, se replica en GitHub Container Registry:

```sh
docker pull ghcr.io/oxidestack/mock-server:9.2.1
```

| Etiqueta | Apunta a |
| --- | --- |
| `9.2.0` | la versión; su número es la versión de la API que implementa el servidor, la que hablan los clientes 9.2.0 |
| `mockserver-9.2.0` | la misma versión, con la etiqueta que llevan otras imágenes de esta API |
| `latest` | la versión más reciente |
| `9.2.0-rc.1` | una versión candidata, etiquetada solo con su versión |

Hay una sola imagen: HTTP/3 y el clúster vienen incluidos, y no hay variante que elegir. No tiene motor JavaScript, así
que una plantilla de respuesta JavaScript falla ([Plantillas de respuesta](response-templates.md)).

### Verificar una imagen

Cada imagen publicada está firmada con [cosign](https://docs.sigstore.dev/cosign/overview/), sin clave, por el flujo de
publicación de `oxidestack/mock-server`, y lleva como atestaciones su procedencia de compilación SLSA y un SBOM SPDX
por arquitectura. No hay clave que descargar: la firma nombra el flujo que la hizo. Con cosign y la
[CLI de GitHub](https://cli.github.com/):

```sh
cosign verify quay.io/oxidestack/mock-server:9.2.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://quay.io/oxidestack/mock-server:9.2.1 --repo oxidestack/mock-server
```

Se imprime una firma válida y `cosign` termina con `0`. Los mismos comandos comprueban la copia de ghcr.io. La página de
GitHub de cada versión tiene los comandos para su versión y sus SBOM como archivos.

### Configurar el servidor

Cada [propiedad de configuración](configuration.md) `mockserver.<name>` es también la variable de entorno
`MOCKSERVER_<NAME>`:

```sh
docker run -d --rm -p 1090:1090 -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_SERVER_PORT=1090 \
  quay.io/oxidestack/mock-server:9.2.1
```

Para más de unas pocas, escriba un archivo de propiedades. La imagen lee `/config/mockserver.properties` si existe;
móntelo, junto con los archivos que nombra (inicializadores de expectativas, su propia CA, certificado y clave), en
`/config`:

```sh
docker run -v "$(pwd):/config" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

El servidor se ejecuta como el usuario `65532:65532`, no como root, así que los archivos montados deben poder leerse con
él (`chmod o+r mockserver.properties`).

### HTTP/3

HTTP/3 funciona sobre UDP, en un puerto propio. Defina `MOCKSERVER_HTTP3_PORT` y publique ese puerto como UDP:

```sh
docker run -d --rm -p 1080:1080 -p 8443:8443/udp -e MOCKSERVER_HTTP3_PORT=8443 \
  quay.io/oxidestack/mock-server:9.2.1
```

Un servidor que no puede abrir su puerto HTTP/3 no arranca: termina indicando el motivo ([HTTP/3](http3.md)).

### Memoria

No hay JVM: ni un heap que dimensionar ni un recolector de basura que elegir. La memoria del servidor crece con lo que
guarda, sobre todo las entradas de registro retenidas (unos 4,6 KiB cada una), y luego las expectativas, los cuerpos y
las conexiones abiertas. El número de entradas de registro que se conservan, `MOCKSERVER_MAX_LOG_ENTRIES`, por defecto
se calcula a partir del límite de memoria del contenedor (o de la memoria de la máquina si no lo hay), con un máximo de
250 000. Dé al contenedor un límite de memoria y fije las entradas según lo que permita; el límite por defecto del
chart es 512 MiB:

```sh
docker run -d --rm -p 1080:1080 --memory=512m -e MOCKSERVER_MAX_LOG_ENTRIES=50000 \
  quay.io/oxidestack/mock-server:9.2.1
```

`JAVA_TOOL_OPTIONS` y las demás opciones de JVM no tienen nada que configurar. Un contenedor iniciado con ellas imprime
una advertencia, `JVM-only settings have no effect in mock-server: [...]`, y funciona; las opciones de heap (`-Xmx`,
`-XX:MaxRAMPercentage=`) y `-XX:ActiveProcessorCount=` se siguen leyendo, para dimensionar los valores por defecto que
dependen de la memoria y los procesadores ([divergencias](../../../divergences.md), «Startup with JVM-only input»). La
página de [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) tiene cifras medidas, y
[Operaciones](operations.md) el resto.

### Modificar el comando por defecto

El punto de entrada de la imagen es el ejecutable con la ubicación del archivo de propiedades; su comando está vacío:

```text
ENTRYPOINT ["/mock-server", "-Dmockserver.propertyFile=/config/mockserver.properties"]
CMD []
```

Los argumentos tras el nombre de la imagen son la línea de comandos del servidor:

```sh
docker run --rm -p 1080:1090 quay.io/oxidestack/mock-server:9.2.1 \
  -logLevel INFO -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
```

Si sustituye el propio punto de entrada (un `ENTRYPOINT` de Dockerfile, un `entrypoint:` de Compose, un `command:` de
Kubernetes), parta del de la imagen, que imprime `docker inspect --format '{{json .Config.Entrypoint}}'`, y conserve en
él `-Dmockserver.propertyFile=/config/mockserver.properties`, o un archivo de propiedades montado dejará de leerse.

### Añadir plugins

La imagen carga [plugins de callback](../../../callback-plugins.md), módulos WASM (`.wasm`), desde `/libs` y
`/extensions` (`MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions`). Monte una carpeta con ellos en solo lectura:

```sh
docker run -v "$(pwd)/plugins:/extensions:ro" -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Cada plugin se nombra en la consola al cargarse; el que falla se informa y se omite
([Operaciones](operations.md)). El servidor no carga clases Java: un jar en cualquiera de las carpetas se nombra en la
consola y se ignora, un callback de clase nombra un callback que proporciona un plugin, y una clase de extensión
indicada en `MOCKSERVER_EXTENSIONS` detiene el arranque. Los archivos que nombra una propiedad, como un documento
OpenAPI o un cuerpo de archivo, proceden del sistema de archivos o de las carpetas de `MOCK_SERVER_CLASS_PATH`
([divergencias](../../../divergences.md), «Where callback classes come from»).

### Sin shell interactiva

La imagen es `FROM scratch`: el ejecutable, las licencias y un `/config` vacío. No hay shell ni gestor de paquetes, así
que `docker exec <name> sh` falla, y `docker exec <name> /mock-server healthcheck` funciona. Nada más en la imagen puede
ser atacado ni necesita parches.

### Comprobaciones de salud

El `HEALTHCHECK` de la imagen pregunta al servidor si atiende peticiones, con la propia subcomanda del ejecutable:

```text
HEALTHCHECK --interval=5s --timeout=3s CMD ["/mock-server", "healthcheck"]
```

Envía `PUT /mockserver/status` por HTTP simple a `localhost`, al primer puerto de `MOCKSERVER_SERVER_PORT`, o si no de
`SERVER_PORT`, o si no `1080`, y está sano con `200`. Si fija el puerto de otro modo (`-serverPort`, un archivo de
propiedades), defina también `SERVER_PORT` con él. El servidor arranca en milisegundos, así que no hay periodo de
arranque.

Con Docker Compose, espérela con `depends_on`:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
  app:
    image: my-app:latest
    depends_on:
      mock-server:
        condition: service_healthy
```

En Kubernetes, use sondas HTTP. La ruta de disponibilidad, `/mockserver/ready`, responde `503` hasta que terminan los
inicializadores de expectativas y la carga desde OpenAPI, y luego `200`. La ruta de liveness está desactivada hasta que
`MOCKSERVER_LIVENESS_HTTP_GET_PATH` nombra una; sin ella, la ruta de la sonda responde `404`:

```yaml
containers:
  - name: mock-server
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - containerPort: 1080
    env:
      - name: MOCKSERVER_LIVENESS_HTTP_GET_PATH
        value: /liveness/probe
    livenessProbe:
      httpGet: { path: /liveness/probe, port: 1080 }
      periodSeconds: 5
    readinessProbe:
      httpGet: { path: /mockserver/ready, port: 1080 }
      periodSeconds: 5
```

El [chart](kubernetes.md) define ambas. Amazon ECS usa por sí mismo el `HEALTHCHECK` de la imagen; para definir uno,
llame al ejecutable, ya que no hay shell para `CMD-SHELL`:

```json
{
  "containerDefinitions": [{
    "name": "mock-server",
    "image": "quay.io/oxidestack/mock-server:9.2.1",
    "healthCheck": {
      "command": ["CMD", "/mock-server", "healthcheck"],
      "interval": 10,
      "timeout": 5,
      "retries": 3
    }
  }]
}
```

## Docker Compose

El servidor es un servicio como cualquier otro. Configúrelo mediante el entorno, la línea de comandos o una carpeta
montada:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_LOG_LEVEL: INFO
      MOCKSERVER_MAX_EXPECTATIONS: 1000
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/expectations.json
    volumes:
      - ./mock-server:/config:ro
```

Para cargarlo desde un documento OpenAPI de la misma carpeta, defina en su lugar `MOCKSERVER_INITIALIZATION_OPENAPI_PATH:
/config/inventory.yaml` ([OpenAPI y WSDL](openapi.md)). Como comando, los argumentos siguen al punto de entrada:

```yaml
services:
  mock-server:
    image: quay.io/oxidestack/mock-server:9.2.1
    command: -logLevel DEBUG -serverPort 1090 -proxyRemoteHost example.com -proxyRemotePort 443
    ports:
      - "1080:1090"
```

[Ejecutar el servidor](running.md) tiene más configuraciones, como un proxy de grabación y un mock precargado.

## Kubernetes

El chart instala el servidor en cualquier clúster:

```sh
helm install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --namespace mock-server --create-namespace
```

[Helm y Kubernetes](kubernetes.md) trata su configuración, la persistencia, TLS, la agrupación en clúster y cómo
alcanzar el servidor.

## Descargar el binario

Cada versión adjunta el ejecutable a su [versión de GitHub](https://github.com/oxidestack/mock-server/releases): para
Linux, la propia compilación estática (musl) de la imagen, que no necesita nada más instalado, y la misma compilación
para macOS, cada una con el panel integrado. Funciona sin Docker: en CI, en un portátil, en una VM.

| Destino | Plataforma |
|---|---|
| `linux-amd64` | Linux, x86-64 |
| `linux-arm64` | Linux, ARM64 |
| `macos-arm64` | macOS 11 o posterior, Apple silicon |
| `macos-x86_64` | macOS 11 o posterior, Intel |

Cada archivo, `mock-server-<version>-<target>.tar.gz`, contiene el ejecutable con su `LICENSE`, `NOTICE` y
`DASHBOARD-THIRD-PARTY-NOTICES.txt`. Junto a él están su suma SHA-256 (`.sha256`), su firma (`.sigstore.json`) y sus
SBOM (`.spdx.json`, `.cdx.json`, con el nombre del archivo sin `.tar.gz`). Descargue el archivo, su suma y su firma:

```sh nocheck
VERSION=9.2.0 TARGET=linux-amd64   # or linux-arm64, macos-arm64, macos-x86_64
BASE=https://github.com/oxidestack/mock-server/releases/download/v$VERSION
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sha256"
curl -fsSLO "$BASE/mock-server-$VERSION-$TARGET.tar.gz.sigstore.json"
```

Compruebe la suma y luego la firma, que, como la de la imagen, es sin clave y la hace el flujo de publicación en la
etiqueta de la versión; `gh attestation verify` comprueba la procedencia de la compilación que GitHub guarda para ella:

```sh nocheck
sha256sum -c "mock-server-$VERSION-$TARGET.tar.gz.sha256"   # macOS: shasum -a 256 -c
cosign verify-blob "mock-server-$VERSION-$TARGET.tar.gz" \
  --bundle "mock-server-$VERSION-$TARGET.tar.gz.sigstore.json" \
  --certificate-identity "https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v$VERSION" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify "mock-server-$VERSION-$TARGET.tar.gz" --repo oxidestack/mock-server
```

Descomprímalo e inícielo:

```sh nocheck
tar -xzf "mock-server-$VERSION-$TARGET.tar.gz"
"./mock-server-$VERSION-$TARGET/mock-server" run -p 1080
```

La compilación de macOS no está notarizada por Apple. Descargada con `curl`, se ejecuta tal cual; la descarga de un
navegador queda en cuarentena hasta que ejecute `xattr -d com.apple.quarantine` sobre el ejecutable. [Ejecutar el
servidor](running.md) trata la línea de comandos.

## Compilar el binario

El código fuente está en [oxidestack/mock-server](https://github.com/oxidestack/mock-server) en GitHub, con sus
[issues](https://github.com/oxidestack/mock-server/issues), pull requests y
[versiones](https://github.com/oxidestack/mock-server/releases). Necesita una cadena de herramientas de Rust y los
submódulos de git:

```sh
git clone --recursive https://github.com/oxidestack/mock-server.git
cd mock-server
cargo build --release
```

En un clon hecho sin `--recursive`, ejecute una vez `git submodule update --init`. El ejecutable es
`target/release/mock-server`; inícielo con `target/release/mock-server run -p 1080` (la forma antigua,
`-serverPort 1080`, también funciona). `build.rs` integra el panel (`/mockserver/dashboard`) cuando están node 22 y el
submódulo `upstream/mockserver`, y en caso contrario avisa y no integra ninguno, de modo que la ruta responde `404`;
`make dashboard` lo construye por separado.

### Copiar el binario fuera de la imagen

El ejecutable de la imagen es estático, así que funciona en cualquier host Linux de su arquitectura sin Docker:

```sh
docker create --name mock-server-copy quay.io/oxidestack/mock-server:9.2.1
docker cp mock-server-copy:/mock-server ./mock-server
docker rm mock-server-copy
./mock-server run -p 1080
```

## Construir la imagen de contenedor

`make image` construye el `Dockerfile` para la arquitectura de su máquina, con el panel construido en una etapa propia:

```sh
make image                    # tags mock-server:latest, :<version> and :mockserver-<version>
make image IMAGE=mine/mock-server
docker run --rm -p 1080:1080 mock-server:latest
```

También construye el destino `clustered`, como `clustered-latest` y `clustered-<version>`: la misma imagen con otro
valor de `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION`. Las versiones publican solo la imagen normal.

| Lo que define la imagen | |
|---|---|
| Puerto | `SERVER_PORT=1080`, `EXPOSE 1080` |
| Punto de entrada | `/mock-server -Dmockserver.propertyFile=/config/mockserver.properties` |
| Usuario | `65532:65532`, propietario de `/config` |
| Plugins de callback | `MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions` |
| Comprobación de salud | `/mock-server healthcheck` cada 5 s, tiempo límite de 3 s |
| Licencias | `/licenses/` (`LICENSE`, `NOTICE`, `DASHBOARD-THIRD-PARTY-NOTICES.txt`) |

## Desde pruebas Java

Dos formas, ninguna cambia el código de las pruebas:

- **Testcontainers.** Use `MockServerContainer` con esta imagen, declarada sustituta de la que espera:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1").asCompatibleSubstituteFor("mockserver/mockserver")`.
  [Testcontainers](testcontainers.md) cubre todos los lenguajes.
- **Dentro de la JVM.** El módulo `java-launcher/` sustituye a `org.mock-server:mockserver-netty`: `ClientAndServer`,
  la regla de JUnit 4, la extensión de JUnit 5 y el listener de Spring arrancan el binario como proceso tras la misma
  API. Excluya `mockserver-netty` y añada el launcher; encuentra el binario mediante la propiedad del sistema
  `mockServer.binary`, luego la variable de entorno `MOCK_SERVER_BINARY` y después `mock-server` en el `PATH`. Aún no
  está publicado: `make java-launcher` lo prueba y lo instala en su repositorio Maven local. [Ejecutar el
  servidor](running.md) muestra cada punto de entrada, y `docs/java-launcher.md` sus límites.

## Compruebe que funciona

```sh
curl -s -X PUT http://localhost:1080/mockserver/status
```

responde con la versión y los puertos en que escucha el servidor. En un contenedor, `docker exec <name> /mock-server
healthcheck` termina con `0` cuando esa petición responde `200`.

A continuación: [Primeros pasos](../../../guide/getting-started.md), [Configuración](configuration.md),
[Operaciones](operations.md), [Solución de problemas](troubleshooting.md).
