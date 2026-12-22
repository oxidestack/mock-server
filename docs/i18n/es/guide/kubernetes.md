# Helm y Kubernetes

<!-- languages:begin -->
[English](../../../guide/kubernetes.md) · [Русский](../../ru/guide/kubernetes.md) · [中文](../../zh/guide/kubernetes.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/kubernetes.md: f7e217a3f5f8 -->

El chart `charts/mock-server` ejecuta mock-server en un clúster de Kubernetes, como simulación de los servicios contra los
que prueba un equipo o como proxy delante de los reales. Esta página lo instala, lo configura, le da archivos,
almacenamiento y una autoridad de certificación, y explica cómo llegar al servidor desde dentro y fuera del clúster.

Requiere Kubernetes 1.30 o posterior (`kubeVersion` en `Chart.yaml`) y Helm 3.8 o posterior, para charts OCI.

```mermaid
flowchart TD
    accTitle: Lo que crea el chart en el espacio de nombres de la versión desplegada
    S[Service mock-server, puerto 1080] --> P[Pods del Deployment mock-server]
    C[ConfigMap montado en /config] --> P
    V[PersistentVolumeClaim en /persistence, opcional] --> P
    T[Secret con la CA en /tls, opcional] --> P
    B[PodDisruptionBudget] -.-> P
```

## Instalar el chart

El chart se publica con cada versión, con el número de versión de esta, como artefacto OCI en quay.io. Es público, así que no
hace falta iniciar sesión ni `helm repo add`:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.0 \
  --namespace mock-server --create-namespace
```

El servidor se ejecuta entonces en el espacio de nombres `mock-server`, con los valores por defecto del
[`values.yaml`](../../../../charts/mock-server/values.yaml) del chart, en `mock-server.mock-server.svc.cluster.local:1080`
para todos los espacios de nombres a los que llegue la red. Espera a que arranque y pruébalo:

```sh
kubectl -n mock-server rollout status deployment mock-server
helm test -n mock-server mock-server
```

`helm test` crea una expectativa (expectation) a través del Service de la versión desplegada, la solicita y falla si no
llega la respuesta. Los registros del servidor, cuyas primeras líneas enumeran el entorno y la línea de comandos con los que arrancó:

```sh
kubectl -n mock-server logs --tail=100 -l app.kubernetes.io/instance=mock-server
```

Para eliminar la versión desplegada:

```sh
helm uninstall -n mock-server mock-server
```

### Otras fuentes del chart

| Desde | Comando |
| --- | --- |
| el espejo en ghcr.io (mismo digest y firma) | `helm upgrade --install mock-server oci://ghcr.io/oxidestack/charts/mock-server --version 9.4.0` |
| el paquete de la [release de GitHub](https://github.com/oxidestack/mock-server/releases), `mock-server-<version>.tgz`, con su firma y procedencia (provenance) | `helm upgrade --install mock-server ./mock-server-9.4.0.tgz` |
| un clon de este repositorio | `helm upgrade --install mock-server charts/mock-server` |

`helm show chart oci://quay.io/oxidestack/charts/mock-server --version 9.4.0` muestra los metadatos de una versión, y
[quay.io](https://quay.io/repository/oxidestack/charts/mock-server) lista todas las versiones. Para guardar una copia en un
registro privado (Harbor, Artifactory, ECR, GAR, ACR):

```sh
helm pull oci://quay.io/oxidestack/charts/mock-server --version 9.4.0
helm push mock-server-9.4.0.tgz oci://<your registry>/<namespace>
```

Este chart no tiene repositorio de charts HTTP.

### Verificar la firma del chart

El flujo de trabajo de publicación firma el chart con [cosign](https://docs.sigstore.dev/cosign/overview/), sin claves
(keyless), igual que la imagen ([Instalación](installation.md)):

```sh
cosign verify quay.io/oxidestack/charts/mock-server:9.4.0 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.4.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Se imprime una firma válida y `cosign` termina con `0`.

## Configurar el servidor

Define los valores con `--set`, o en un archivo de valores con `-f`. Para que el servidor sea un proxy que reenvía cada
petición sin coincidencia al sandbox de un proveedor de pagos:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.0 \
  --namespace mock-server --set app.proxyRemoteHost=sandbox.example.com --set app.proxyRemotePort=443
```

| Valor | Por defecto | Qué hace |
| --- | --- | --- |
| `app.serverPort` | `1080` | el puerto del servidor (`SERVER_PORT`), para HTTP, HTTPS, HTTP/2 y el plano de control |
| `app.logLevel` | `INFO` | `MOCKSERVER_LOG_LEVEL`: `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` u `OFF` |
| `app.proxyRemoteHost`, `app.proxyRemotePort` | ninguno | reenviar cada petición sin coincidencia a este host y puerto |
| `app.extraEnv` | `[]` | más entradas de entorno: cualquier propiedad `mockserver.<name>` es `MOCKSERVER_<NAME>` |
| `image.repository`, `image.tag`, `image.digest` | `quay.io/oxidestack/mock-server`, la versión del chart, ninguno | la imagen; un digest la fija, y entonces `tag` se ignora |
| `image.repositoryNameAndTag` | ninguno | una referencia completa a la imagen en un solo valor |
| `imagePullSecrets` | `[]` | secretos para descargar la imagen de un registro privado |
| `podLabels` | `{}` | más etiquetas en los pods |
| `replicaCount` | `1` | el número de pods |
| `app.terminationGracePeriodSeconds` | `45` | segundos desde la eliminación del pod hasta `SIGKILL`: la pausa previa a la parada, luego `SIGTERM` y, con persistencia, el drenaje de `stopDrainMillis`; manténgalo por encima de su suma |
| `app.preStopSleepSeconds` | `5` | el pod duerme este tiempo antes de `SIGTERM`, para que los endpoints y los balanceadores dejen antes de enviarle tráfico; `0` para ninguna pausa |
| `service.type`, `service.port` | `ClusterIP`, `1080` | el Service |

La pausa previa a la parada es la acción `sleep` propia del kubelet, ya que la imagen no tiene shell. La sonda de
disponibilidad consulta `/mockserver/ready` cada segundo desde el arranque del pod (`failureThreshold: 20`); responde
`503` hasta que se han cargado los inicializadores de expectativas. Con la persistencia activada, el servidor drena con `SIGTERM` las peticiones en curso hasta `stopDrainMillis` y escribe sus archivos
antes de salir; si no, sale de inmediato ([Operación](operations.md)). El README del chart, [`charts/mock-server/README.md`](../../../../charts/mock-server/README.md),
lista todos los valores.

Algunos valores no tienen nada que configurar y se tratan con un mensaje: `app.jvmOptions` se acepta y se ignora, porque no
hay JVM, y las notas de la instalación lo dicen; `image.snapshot: true` y `image.variant: graaljs` se rechazan, porque no
hay imagen snapshot ni motor de JavaScript; `image.variant: http3` es la única imagen, que sirve HTTP/3 cuando se define
`mockserver.http3Port` y ese puerto se expone como UDP en tu Service. Un archivo de valores escrito para el chart
`mockserver/mockserver` instala este; la sección del README sobre cómo venir de ese chart lista las diferencias
([Migrar desde MockServer](migrating.md)).

## Darle archivos de configuración

El servidor lee `mockserver.properties`, los inicializadores de expectativas y los certificados desde `/config`. El chart
los coloca allí a partir de sus propios valores, o de un ConfigMap que gestionas tú.

### Desde los valores

Con `app.config.enabled`, el chart crea el ConfigMap con el texto de los archivos y apunta `MOCKSERVER_PROPERTY_FILE` a
él. Un archivo de valores es la forma clara de escribirlos:

```yaml
app:
  config:
    enabled: true
    properties: |
      mockserver.initializationJsonPath=/config/initializerJson.json
      mockserver.enableCORSForAllResponses=true
    initializerJson: |
      [
        {
          "httpRequest": { "method": "GET", "path": "/inventory/42" },
          "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      ]
```

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.0 \
  --namespace mock-server -f values.yaml
```

En la línea de comandos, `--set` divide los valores en las comas, lo que rompe el JSON: usa `--set-string` y escapa cada
coma (`\,`), o un archivo de valores. Los pods llevan una suma de verificación del ConfigMap, así que una actualización
que cambie la configuración los reinicia.

| Valor | Por defecto | Qué hace |
| --- | --- | --- |
| `app.config.enabled` | `false` | crear el ConfigMap a partir de los valores siguientes |
| `app.config.properties` | `""` | el texto de `mockserver.properties` |
| `app.config.initializerJson` | `""` | el texto de `initializerJson.json` |
| `app.config.extraFiles` | `{}` | más archivos, `{<name>: <text>}`, cada uno en `/config/<name>` |

### Desde un ConfigMap propio

Un ConfigMap llamado `mockserver-config` en el espacio de nombres de la versión desplegada, creado a mano o por tu
pipeline, se monta en `/config` cuando existe. La imagen lee `/config/mockserver.properties` por sí sola; para un archivo
de propiedades con otro nombre, define también `app.mountConfigMap=true`.

| Valor | Por defecto | Qué hace |
| --- | --- | --- |
| `app.mountedConfigMapName` | `mockserver-config` | el ConfigMap montado en `/config` |
| `app.propertiesFileName` | `mockserver.properties` | el nombre del archivo de propiedades en él |
| `app.mountConfigMap` | `false` | apuntar `MOCKSERVER_PROPERTY_FILE` a `/config/<propertiesFileName>` |

[Configuración](configuration.md) lista todas las propiedades, y [Inicializar
expectativas](initializing-expectations.md) el formato del inicializador.

## Añadir plugins

El servidor carga [plugins de callback](../../../callback-plugins.md), módulos WASM, desde `/libs` y `/extensions`. Dos
valores los montan, en solo lectura:

- `app.mountedLibsConfigMapName` nombra un ConfigMap de archivos `.wasm` (como `binaryData`), montado en `/libs`; vacío,
  el valor por defecto, no monta nada.
- `extensions.volume` admite cualquier origen de volumen (un ConfigMap, un Secret, un PersistentVolumeClaim), montado en
  `/extensions`:

```yaml
extensions:
  volume:
    configMap:
      name: mock-server-plugins
```

El servidor no carga clases de Java, así que el chart rechaza `extensions.classes` y `extensions.scanning` con un mensaje.

## Almacenamiento persistente

El servidor guarda las expectativas en memoria, así que desaparecen cuando se reinicia un pod. Con el almacenamiento
persistente activado, las guarda en un volumen y las carga al arrancar:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.0 \
  --namespace mock-server --set app.persistence.enabled=true
```

Entonces el chart crea un PersistentVolumeClaim de 256 MiB de la StorageClass por defecto del clúster (o usa
`app.persistence.existingClaimName`), lo monta en `/persistence` y define:

- `MOCKSERVER_PERSIST_EXPECTATIONS=true`
- `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json`
- `MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json`

Son valores por defecto: una propiedad en `mockserver.properties` prevalece sobre ellos ([Configuración](configuration.md)),
así que define allí las propiedades para otras rutas, o para no cargar nada al arrancar.

| Valor | Por defecto | Qué hace |
| --- | --- | --- |
| `app.persistence.enabled` | `false` | activar el almacenamiento persistente |
| `app.persistence.existingClaimName` | `""` | un claim propio (GitOps, Terraform); vacío: lo crea el chart |
| `app.persistence.storageClass` | `""` | la StorageClass del claim creado; vacío: la del clúster por defecto |
| `app.persistence.accessModes` | `[ReadWriteOnce]` | los modos de acceso del claim creado |
| `app.persistence.size` | `256Mi` | el tamaño del claim creado |
| `app.persistence.mountPath` | `/persistence` | dónde se monta el volumen |
| `app.persistence.annotations` | `{}` | las anotaciones del claim creado |

El Deployment arranca un pod nuevo antes de detener el antiguo; con un claim `ReadWriteOnce`, define
`strategy: {type: Recreate}` para que el pod nuevo pueda montarlo.

### Permisos de escritura

El pod se ejecuta como el usuario de la imagen, `65532`, con `fsGroup: 65532`, de modo que el volumen pertenece al grupo
y se puede escribir en él. Define `podSecurityContext` según lo que necesite tu almacenamiento (`fsGroup`,
`fsGroupChangePolicy`, `runAsGroup`, `seccompProfile`); lo que definas se combina con los valores por defecto. El pod
tiene además un sistema de archivos raíz de solo lectura, sin capabilities y con el perfil seccomp por defecto del runtime.

### Varias réplicas que comparten expectativas

`clustering.enabled` convierte las réplicas en un clúster, que encuentra a sus miembros mediante un Service headless y
sirve las mismas expectativas; cualquier imagen puede formar clúster. Con persistencia, dales un claim `ReadWriteMany`
en un sistema de archivos compartido (NFS, [AWS EFS](https://aws.amazon.com/efs/),
[Azure Files](https://learn.microsoft.com/azure/storage/files/)):

```yaml
replicaCount: 3
clustering:
  enabled: true
app:
  persistence:
    enabled: true
    accessModes: [ReadWriteMany]
    storageClass: efs-sc
```

[Persistir expectativas](persisting-expectations.md) explica cómo funciona el clustering.

## Una CA para todas las réplicas

Para leer HTTPS como proxy, el servidor firma certificados con una autoridad de certificación. `app.tls` da a cada réplica
la misma, de modo que un cliente que confía en ella confía en todas: el certificado y la clave de la CA y, opcionalmente,
el certificado del propio servidor, como valores PEM (`--set-file`) o un Secret propio (`app.tls.existingSecretName`). Se
montan en solo lectura en `/tls`, y el servidor ya no crea una CA propia.

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.0 \
  --namespace mock-server --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem
```

`app.dynamicCertificateDir.enabled` da a una CA que crea el servidor, y a sus certificados, un directorio escribible, ya
que el sistema de archivos raíz es de solo lectura. [TLS](tls.md) trata los certificados en sí.

## Seguridad y disponibilidad

| Valor | Por defecto | Qué hace |
| --- | --- | --- |
| `networkPolicy` | desactivado | admite solo a los pares que nombres, y puede restringir la salida; desactivado por defecto porque el servidor reenvía adonde dicen sus expectativas |
| `podDisruptionBudget` | activado, `maxUnavailable: 1` | limita las interrupciones voluntarias |
| `serviceMonitor` | desactivado | un ServiceMonitor para el operador de Prometheus ([Observabilidad](observability.md)) |
| `strategy` | actualización progresiva | la estrategia de actualización del Deployment |
| `topologySpreadConstraints` | ninguno | cómo se reparten los pods entre nodos y zonas |
| `nameOverride`, `fullnameOverride` | ninguno | los nombres de los objetos del chart |

El webhook de admisión que inyectaría un sidecar proxy en otros pods no forma parte del chart: `sidecar.enabled` y
`webhook.enabled` se rechazan, porque su imagen aún no está publicada. Su código fuente está en `k8s-webhook/`, y se
construye con `make webhook-image`; [Proxy transparente](transparent-proxy.md) muestra cómo ejecutar el servidor junto a
una aplicación sin él.

## Llegar al servidor

### Dentro del clúster

El servidor está en `<release>.<namespace>.svc.cluster.local`, aquí `mock-server.mock-server.svc.cluster.local:1080`
([DNS para Services](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)). Las notas de la
instalación imprimen la dirección y un `curl` para ella.

### Desde tu máquina, con un reenvío de puerto

Funciona con cualquier clúster, local o remoto (AKS, EKS, GKE):

```sh
kubectl -n mock-server port-forward svc/mock-server 1080:1080
```

El servidor está entonces en `http://localhost:1080`, y `curl -X PUT http://localhost:1080/mockserver/status` responde con
sus puertos.

### Con un node port

En un clúster local (minikube, microk8s), instala con `--set service.type=NodePort` y luego:

```sh
NODE_PORT=$(kubectl -n mock-server get service mock-server -o jsonpath='{.spec.ports[0].nodePort}')
NODE_IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[0].address}')
echo "http://$NODE_IP:$NODE_PORT"
```

### Con un balanceador de carga

El clúster de Docker Desktop sirve Services `LoadBalancer` en `localhost`, y la dirección de su nodo no es accesible desde
el host. Instala con `--set service.type=LoadBalancer --set service.port=1080`; el servidor está en
`http://localhost:1080`. En un clúster en la nube, la dirección del balanceador de carga es:

```sh
kubectl -n mock-server get service mock-server -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```
