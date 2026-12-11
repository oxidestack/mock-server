# Despliegue centralizado

<!-- languages:begin -->
[English](../../../guide/centralised-deployment.md) · [Русский](../../ru/guide/centralised-deployment.md) · [中文](../../zh/guide/centralised-deployment.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/centralised-deployment.md: 087d1cb44334 -->

Cuando varios pipelines, suites o equipos comparten un único despliegue del servidor en lugar de arrancar uno por prueba,
hay tres formas de ejecutarlo: un servidor compartido, un clúster de servidores que comparten su estado, o un servidor
que guarda sus expectativas en disco. Esta página describe cada una, y [Elegir un despliegue](#elegir-un-despliegue) las
compara. Las expectativas y las grabaciones también pueden residir en un almacén de objetos en la nube, con cualquiera de
las tres.

## Opción 1: una única instancia compartida

Un servidor, o un Deployment de Kubernetes con `replicas: 1`, recibe todo el tráfico y guarda las expectativas, el estado
de los escenarios y los datos CRUD en su memoria. No hace falta nada más. Le sirve a unos pocos equipos que comparten un
conjunto estable de expectativas y pueden tolerar que el servidor no esté mientras se reinicia.

```mermaid
flowchart LR
    accTitle: Los pipelines de varios equipos comparten un servidor, opcionalmente tras un balanceador de carga
    A["Pipeline del equipo A"] --> LB["Balanceador de carga (opcional)"]
    B["Pipeline del equipo B"] --> LB
    C["Pipeline del equipo C"] --> LB
    LB --> M["mock-server, estado en memoria"]
```

```bash nocheck
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Con el chart de Helm ([Kubernetes](../../../guide/kubernetes.md)):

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

Las suites que comparten el servidor al mismo tiempo no deben responder a las peticiones de las demás: pon un
identificador de la ejecución (un UUID) en el matcher de petición de cada expectativa, como cabecera o cookie, o dale a
cada suite un [espacio de nombres](configuration.md) ([Ejecutar pruebas en paralelo](../../../guide/running-tests-in-parallel.md)).

| | |
| --- | --- |
| Disponibilidad | un punto único de fallo: mientras se reinicia, todos los equipos esperan |
| Escala | un servidor soporta una tasa alta de peticiones ([Rendimiento](../../../guide/performance.md)), pero solo crece con un clúster |
| Durabilidad | las expectativas se pierden al reiniciar, salvo que estén [persistidas](#opción-3-durabilidad-solo-con-persistencia) |
| Esfuerzo | el mínimo: un proceso, configuración por defecto |

## Opción 2: flota HA en clúster

Varios servidores tras un balanceador de carga, que comparten su estado, de modo que perder uno no pierde nada, más
servidores soportan más carga y una actualización progresiva no tiene tiempo de inactividad. La clusterización está
integrada en el binario: toda imagen puede unirse a un clúster, con `stateBackend=infinispan`, `clusterEnabled=true` y
una red entre los servidores para el transporte JGroups.

```mermaid
flowchart TD
    accTitle: Los pipelines llegan a tres servidores en clúster a través de un balanceador de carga, y los servidores replican su estado
    P["Pipelines de los equipos"] --> LB["Balanceador de carga"]
    LB --> A["Servidor A"]
    LB --> B["Servidor B"]
    LB --> C["Servidor C"]
    A <-- "estado replicado (JGroups, REPL_SYNC)" --> B
    B <-- "estado replicado" --> C
```

### Qué comparten los servidores

Se replica de forma síncrona a todos los servidores antes de que la escritura retorne, de modo que cualquier servidor
puede responder al instante:

- las expectativas, al añadirse, cambiarse y eliminarse;
- el estado de los escenarios, con transiciones compare-and-set entre servidores;
- los almacenes CRUD;
- los perfiles de caos (servicio HTTP, TCP, gRPC);
- los contadores de uso de las expectativas limitadas: `Times.exactly(3)` responde tres veces en todo el clúster, salvo
  que [`clusterSharedTimesEnabled`](configuration.md) esté desactivado.

El almacén replicado se ejecuta dentro de cada servidor; no hay una malla de datos aparte que ejecutar. Los servidores
hablan los protocolos de cable de JGroups e Infinispan.

Cada servidor guarda para sí:

- **El registro de eventos, y por tanto la verificación.** Un `verify` solo pregunta al servidor que lo recibe, y tras un
  balanceador de carga las peticiones que debería contar pueden haber ido a otro. Activa
  [`clusterVerifyFanIn`](configuration.md) con
  [`clusterVerifyFanInPeers`](configuration.md) fijado a las URL base de los demás servidores: el servidor que recibe una
  verificación de recuento (`exactly`, `atLeast`, `atMost`, `between`) o una recuperación de peticiones registradas
  pregunta entonces a sus pares por sus registros y responde por todo el clúster, fallando en lugar de responder con
  parte de los datos cuando no se puede llegar a un par. Con un plano de control autenticado, fija
  [`clusterFanInPeerAuthToken`](configuration.md) en cada servidor (`Bearer <jwt>`), o los pares rechazan las consultas.
  Las verificaciones de secuencia, las verificaciones de respuesta y el registro del panel siguen siendo por servidor. Sin
  fan-in, envía cada verificación al servidor que recibió la petición, o verifica en cada servidor y suma.
- **Los disparadores de escenarios.** Qué escenarios se disparan con qué eventos se registra por servidor; los cambios de
  estado que provocan sí se replican.
- **El reloj.** El tiempo de vida de un perfil de caos corre con el reloj de cada servidor; tras un
  `PUT /mockserver/clock` en un servidor, la expiración puede diferir entre servidores. Elimina los perfiles con `DELETE`
  para obtener el mismo resultado en todas partes.

### Configurar un clúster

| Propiedad | Variable de entorno | Por defecto | Fíjala a |
| --- | --- | --- | --- |
| [`stateBackend`](configuration.md) | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| [`clusterEnabled`](configuration.md) | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true`; con `false`, el backend Infinispan funciona solo, lo que prueba ese camino sin clúster |
| [`clusterName`](configuration.md) | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | el mismo nombre en cada servidor de un clúster |
| [`clusterTransportConfig`](configuration.md) | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | una pila de loopback para un solo proceso | un archivo XML de JGroups con transporte TCP, o el `jgroups-kubernetes.xml` integrado; obligatorio para servidores en una red |

Los protocolos de JGroups que ejecuta el servidor son `TCP`, `SHARED_LOOPBACK`, `TCPPING`, `dns.DNS_PING`,
`SHARED_LOOPBACK_PING`, `MERGE3`, `FD_ALL3`, `VERIFY_SUSPECT2`, `pbcast.NAKACK2`, `UNICAST3`, `pbcast.STABLE`,
`pbcast.GMS`, `UFC`, `MFC` y `FRAG2`; una pila que nombre otro protocolo detiene el arranque con
`unsupported protocol <name>`. `KUBE_PING`, que consulta la API de Kubernetes, no está entre ellos; `TCPPING` (una lista
fija de miembros) y `dns.DNS_PING` sí. El [manual de JGroups](https://jgroups.org/manual5/index.html#protlist) describe
cada protocolo.

### Docker Compose, dos servidores

Una pila TCP con una lista fija de miembros, `jgroups-tcp.xml`:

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

### Kubernetes con el chart de Helm

Al chart le basta `clustering.enabled=true` y más de una réplica. Entonces fija las cuatro variables de arriba, añade un
Service headless para el descubrimiento, fija `JGROUPS_DNS_QUERY` a él y abre el puerto de JGroups (7800) en cada pod:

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

El Service headless no tiene IP de clúster y publica los pods que aún no están listos; `DNS_PING` consulta
`<release>-headless.<namespace>.svc.cluster.local` y obtiene la dirección de cada pod, de modo que el clúster se forma
sin RBAC y sin acceso a la API de Kubernetes. Para otro descubrimiento o más ajustes, dale al chart un archivo JGroups
propio mediante `app.config.extraFiles`:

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

### Dar a todos los servidores la misma CA

> [!WARNING]
> Con [`dynamicallyCreateCertificateAuthorityCertificate`](configuration.md) cada servidor crea una CA propia, de modo
> que un cliente que confía en el `mockserver-ca.pem` de un servidor falla de vez en cuando en TLS, cuando el balanceador
> de carga lo envía a otro. El servidor no avisa de esto: dale a todos los servidores una misma CA.

En Kubernetes, pon la CA en un Secret (nunca en un ConfigMap: contiene una clave privada) mediante los valores
`app.tls` del chart, que también desactivan la generación dinámica:

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 -f cluster-values.yaml \
  --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Mantén la clave fuera del control de versiones: pásala con `--set-file`, o crea tú mismo el Secret y nómbralo con
`app.tls.create=false` y `app.tls.existingSecretName`. En otros entornos, fija
[`certificateAuthorityCertificate`](configuration.md) y
[`certificateAuthorityPrivateKey`](configuration.md) en cada servidor.

### Comprobar la pertenencia

`GET /mockserver/cluster` da la vista que un servidor tiene del clúster: cuántos miembros ve, cuál es el coordinador y
cuál es él mismo. Llámalo desde una comprobación de salud o un script para ver que todos los servidores se han unido y
coinciden. Un servidor que no está en clúster también responde, con `"clustered": false` y él mismo como único miembro,
de modo que las herramientas pueden llamarlo sea cual sea el despliegue:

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

Un servidor en clúster responde `"clustered": true` con su `clusterName` y una entrada por miembro. Con las métricas
activadas, el indicador `mock_server_cluster_members` lleva la cuenta para gráficos y alertas
([Observabilidad](../../../guide/observability.md)).

### A qué prestar atención

| | |
| --- | --- |
| Disponibilidad | sin punto único de fallo; los servidores se pueden actualizar uno a uno tras un balanceador de carga |
| Verificación | por servidor salvo que el fan-in esté activado ([arriba](#qué-comparten-los-servidores)) |
| Certificados | una sola CA para todos los servidores ([arriba](#dar-a-todos-los-servidores-la-misma-ca)) |
| Expulsión | el almacén acotado de expectativas expulsa por uso menos reciente aproximado; la caché de matchers de un servidor puede conservar una entrada de más hasta su próxima reconciliación |
| Transporte | la pila de loopback por defecto solo alcanza a servidores del mismo proceso; un clúster real necesita una pila TCP |
| Esfuerzo | red JGroups y, en Kubernetes, un Service headless: más piezas que un solo servidor |

## Opción 3: durabilidad solo con persistencia

Un servidor, sin clúster, que escribe sus expectativas en disco y las vuelve a leer al arrancar, de modo que un reinicio
no pierde nada. Sin clúster, sin otras dependencias.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -v /var/mock-server:/persistence \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

La imagen se ejecuta como el usuario 65532: el directorio del host debe poder escribirlo. Con el chart,
`app.persistence.enabled=true` hace lo mismo:

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 --set app.persistence.enabled=true \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Todo sigue ejecutándose en un solo servidor, con el punto único de fallo de la opción 1 y sin escalado horizontal, y un
fallo durante una escritura puede dejar el archivo sin el último cambio hasta la siguiente escritura. [Persistir
expectativas](../../../guide/persisting-expectations.md) tiene los detalles.

## Almacenamiento de blobs en la nube

Las expectativas persistidas, el tráfico grabado y los archivos de fixtures van por defecto al disco local
([`blobStoreType`](configuration.md) `filesystem`). Cuando varios servidores, o ejecutores de CI de vida corta, deben
compartirlos sin un volumen compartido (NFS, EFS, Azure Files), pueden ir en su lugar a un almacén de objetos: una
biblioteca compartida de fixtures, cintas grabadas por un job y reproducidas por otro, instantáneas que sobreviven a
cualquier pod. Funciona con cualquiera de las tres opciones.

| `blobStoreType` | Almacén | Necesita |
| --- | --- | --- |
| `s3` | Amazon S3, y almacenes compatibles con S3 como MinIO y LocalStack | `blobStoreBucket`; `blobStoreRegion`, `blobStoreEndpoint`, `blobStoreAccessKeyId` y `blobStoreSecretAccessKey` opcionales |
| `gcs` | Google Cloud Storage | `blobStoreBucket`; `blobStoreProjectId` y `blobStoreEndpoint` opcionales |
| `azure` | Azure Blob Storage | `blobStoreContainer` y `blobStoreConnectionString` |

Los tres almacenes están integrados en el binario, y uno está disponible cuando
[`blobStoreModules`](configuration.md) lo enumera; si no, un `blobStoreType` de nube detiene el arranque.
`blobStoreKeyPrefix` permite que varios despliegues compartan un bucket. Sin claves explícitas, S3 usa la cadena de
credenciales de AWS por defecto (entorno, perfil, rol de instancia o IRSA) y GCS las Application Default Credentials.
[Configuración del almacén de blobs en la nube](configuration.md) tiene todas las propiedades, y
[Persistir expectativas](../../../guide/persisting-expectations.md) cómo se almacenan las expectativas persistidas y grabadas.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_BLOB_STORE_MODULES=s3 \
  -e MOCKSERVER_BLOB_STORE_TYPE=s3 \
  -e MOCKSERVER_BLOB_STORE_BUCKET=inventory-fixtures \
  -e MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
  -e MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
  quay.io/oxidestack/mock-server:9.2.1
```

## Elegir un despliegue

| | Opción 1, un servidor | Opción 2, clúster | Opción 3, un servidor persistido |
| --- | --- | --- | --- |
| No necesita configuración adicional | sí | no: un transporte JGroups | sí |
| Sobrevive a la pérdida de un servidor | no | sí | no |
| Conserva las expectativas tras un reinicio | no | sí, replicadas | sí, en disco |
| Escala horizontalmente tras un balanceador de carga | no | sí | no |
| `verify` ve todas las peticiones | sí | con `clusterVerifyFanIn` | sí |
| Los límites de `Times` son globales | sí | sí, por compare-and-set | sí |
| Menor esfuerzo | sí | no | sí |

[Kubernetes](../../../guide/kubernetes.md) es la referencia del chart; [Rendimiento](../../../guide/performance.md) tiene el rendimiento de un solo
servidor.
