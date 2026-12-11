# Persistencia de las expectativas

<!-- languages:begin -->
[English](../../../guide/persisting-expectations.md) · [Русский](../../ru/guide/persisting-expectations.md) · [中文](../../zh/guide/persisting-expectations.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/persisting-expectations.md: bba803a751c9 -->

El servidor guarda sus expectativas en memoria, así que un reinicio lo deja vacío. Eso conviene a una suite de pruebas, que
configura lo que necesita cada vez. Un servidor que funciona durante más tiempo, como el mock compartido de un entorno de
desarrollo o una demo, debe conservar lo que la gente configura en él: entonces escribe sus expectativas en un archivo cada
vez que cambian y las lee de nuevo al arrancar.

```mermaid
sequenceDiagram
    accTitle: Las expectativas sobreviven a un reinicio mediante un archivo
    accDescr: Cada cambio en las expectativas reescribe el archivo; en el siguiente arranque el servidor crea las expectativas a partir de él.
    participant U as Tú
    participant M as mock-server
    participant F as expectations.json
    U->>M: PUT /mockserver/expectation
    M->>F: escribir cada expectativa activa
    M-->>U: 201 Created
    Note over M: el servidor se detiene y arranca de nuevo
    F->>M: lectura al arrancar
    U->>M: GET /inventory/42
    M-->>U: 200, desde la expectativa restaurada
```

Los ejemplos de esta página mantienen el mock de un servicio de inventario con el que desarrolla un equipo de front-end.
Responde por el artículo 42 y debe seguir haciéndolo después de reiniciar el servidor para una actualización.

## Conservar las expectativas entre reinicios

Dale al servidor un único archivo para ambas tareas: `--persist` escribe las expectativas en él y `--init` las crea a partir
de él al arrancar.

```sh
mock-server run -p 1080 --persist expectations.json --init expectations.json
```

Con la imagen, coloca el archivo en un volumen en el que pueda escribir el usuario de la imagen (`65532`) e indícalo en el
entorno:

```sh
docker run --rm -p 1080:1080 -v "$PWD/mocks:/mocks" \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/mocks/expectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/expectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

`--persist` por sí solo escribe el archivo pero no lo vuelve a leer: sin `--init` con el mismo archivo, el siguiente arranque
está vacío.

Ahora configura el artículo 42, como en cualquier servidor. Puede usarse dos veces:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 }
}'
```

El servidor la ha escrito en el archivo de inmediato, en el formato de la API REST, con los valores por defecto rellenados:

```text
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/inventory/42"
  },
  "httpResponse" : {
    "body" : "{\"sku\": \"42\", \"inStock\": 3}"
  },
  "id" : "stock-42",
  "priority" : 0,
  "timeToLive" : {
    "unlimited" : true
  },
  "times" : {
    "remainingTimes" : 2
  }
} ]
```

El archivo sigue cada cambio de las expectativas activas: una creada, actualizada o borrada, una usada (sus usos restantes
disminuyen), una caducada y un restablecimiento, que deja `[]`. Tras una petición del artículo 42 el archivo dice
`"remainingTimes" : 1`; reinicia el servidor y el artículo 42 se responde una vez más, y luego ya no.

Como el archivo es JSON de expectativas corriente, también puedes escribirlo a mano, guardarlo en el control de versiones y
arrancar cualquier servidor a partir de él ([Inicialización de expectativas](initializing-expectations.md)).

### Una expectativa que el servidor no puede cargar

Cuando el servidor arranca desde el archivo en el que también escribe, una expectativa que no puede cargar (un código de
estado no válido, un matcher que no puede leer) desaparecería en el primer guardado. Por eso, antes de ese guardado, el
servidor copia el archivo una vez a `expectations.json.invalid-entries-<timestamp>.bak` junto a él y registra una
advertencia con el nombre de la copia: repara ahí las expectativas y cópialas de vuelta. Si no se puede escribir la copia,
el servidor registra un error y no guarda sobre el archivo; lo intenta de nuevo en el siguiente guardado.

Para detener el arranque en su lugar, establece `failOnInitializationError` en `true`: cualquier expectativa que el servidor
no pueda cargar hará entonces fallar el arranque ([Configuración](configuration.md)).

## Conservar lo que graba un proxy

Cuando el servidor [reenvía o actúa como proxy](proxy.md) de peticiones a un servicio real, graba cada intercambio como una
expectativa que respondería a la misma petición del mismo modo ([Grabar y reproducir](record-and-replay.md)). Con
`persistRecordedExpectations` activado, las escribe en un archivo propio a medida que se reenvía cada petición. Arranca un
servidor posterior con ese archivo como `initializationJsonPath` y responderá a partir de la grabación sin el servicio real:

```sh
mock-server run -p 1080 --proxy-to inventory.example.com:443 \
  -Dmockserver.persistRecordedExpectations=true \
  -Dmockserver.persistedRecordedExpectationsPath=recorded.json
# later, without the real service
mock-server run -p 1080 --init recorded.json
```

Este archivo es independiente del que escribe `--persist`; ambos pueden estar activos a la vez, con rutas distintas.

Para un archivo del tráfico en sí en lugar de expectativas, `persistRecordedRequestsToDisk` añade cada intercambio que graba
el servidor, reenviado y simulado, a un archivo NDJSON (`recordedRequests.ndjson` por defecto), con un objeto JSON compacto
con la petición y la respuesta por línea. El archivo se abre para añadir, así que crece a lo largo de los reinicios hasta que
lo trunques. Las líneas se escriben en lotes pequeños, y una terminación forzosa puede perder los últimos kilobytes. Los
cuerpos se escriben completos, antes de que `maxLoggedBodyBytes` los acorte en memoria, de modo que el archivo conserva todo
mientras `maxEventLogSizeInBytes` mantiene pequeña la memoria del servidor ([Rendimiento](performance.md)).

## En Kubernetes

Los archivos propios de un pod desaparecen cuando se reinicia. El chart de Helm coloca el archivo en un PersistentVolumeClaim
y configura por ti las tres propiedades:

```sh
helm upgrade --install mock-server charts/mock-server \
  --set app.persistence.enabled=true
```

El chart crea el claim (256 MiB, `ReadWriteOnce`, montado en `/persistence`) salvo que `existingClaimName` nombre uno tuyo.
Varias réplicas necesitan un claim `ReadWriteMany` en un sistema de archivos compartido, como NFS, Amazon EFS o Azure Files
([Helm y Kubernetes](kubernetes.md)).

## En un bucket en la nube

En lugar del disco local, el servidor puede guardar las expectativas persistidas, el tráfico grabado y los archivos de
fixtures en un almacén de objetos: útil para varios runners de CI efímeros o nodos que no comparten volumen. Elige el almacén
con `blobStoreType` y enumera los almacenes que uses en `blobStoreModules`; un almacén que no figure en la lista detiene el
arranque.

| `blobStoreType` | Almacén | Requiere |
| --- | --- | --- |
| `filesystem` | el disco local (por defecto) | |
| `s3` | Amazon S3, o un almacén compatible con S3 como MinIO o LocalStack | `blobStoreBucket`, `blobStoreRegion`; `blobStoreEndpoint` para un almacén compatible |
| `gcs` | Google Cloud Storage | `blobStoreBucket`; `blobStoreProjectId` para cambiar el proyecto |
| `azure` | Azure Blob Storage | `blobStoreContainer`, `blobStoreConnectionString` |
| `memory` | la memoria del servidor: el código de persistencia se ejecuta, pero no se almacena nada | |

Las credenciales de S3 provienen de la cadena estándar de AWS (entorno, perfil, rol de instancia o de IRSA) salvo que las den
`blobStoreAccessKeyId` y `blobStoreSecretAccessKey`; GCS usa Application Default Credentials; la cadena de conexión de Azure
lleva la cuenta, su clave y el endpoint, con los que el servidor firma una SAS de cuenta. `blobStoreKeyPrefix` coloca cada
objeto bajo un prefijo, de modo que varios despliegues puedan compartir un bucket.

```sh
MOCKSERVER_BLOB_STORE_MODULES=s3 \
MOCKSERVER_BLOB_STORE_TYPE=s3 \
MOCKSERVER_BLOB_STORE_BUCKET=team-mocks \
MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
mock-server run -p 1080
```

Con un almacén en la nube, el servidor restaura por sí solo desde él las expectativas persistidas al arrancar: no hace falta
`--init`, ya que este lee el disco local. El objeto se nombra con el prefijo y el **nombre de archivo** de
`persistedExpectationsPath`, sin sus directorios: con el `persistedExpectations.json` por defecto y el prefijo anterior es
`ci-shared/persistedExpectations.json`. Un servidor nuevo encuentra las expectativas cuando su bucket, prefijo y nombre de
archivo son los del servidor que las escribió; da su propio prefijo a los despliegues que no deban compartir expectativas.
Cuando no se encuentra nada, el servidor registra a nivel `INFO` el nombre que buscaba.

Un objeto escrito bajo la ruta local completa (como `ci-shared/var/folders/T/persistedExpectations.json`) no se encuentra con
ese nombre; renómbralo una vez antes del arranque, por ejemplo con `aws s3 mv`, `gsutil mv` o `az storage blob copy` y un
borrado.

La restauración ocurre antes de que el servidor empiece a escuchar y espera como máximo `blobStoreRestoreTimeoutSeconds` (10
por defecto). Si no se puede llegar al almacén en ese tiempo, el servidor registra una advertencia y arranca sin las
expectativas, para que una sonda de disponibilidad no falle; `0` omite la restauración.

## Compartir expectativas entre varios servidores

Varios servidores pueden servir un mismo conjunto de expectativas, por disponibilidad o para una actualización progresiva.
Hay dos maneras; la configuración completa, con Docker Compose y el chart de Helm, está en
[Despliegue centralizado](centralised-deployment.md).

```mermaid
flowchart TD
    accTitle: Dos maneras de que los servidores compartan expectativas
    accDescr: Los nodos de un clúster se replican el estado directamente entre sí; los nodos con archivo compartido escriben y vuelven a leer un archivo en un volumen compartido.
    C1[nodo de clúster 1] -->|replica cada cambio| C2[nodo de clúster 2]
    C2 -->|replica cada cambio| C1
    S1[nodo de archivo 1] -->|escribe y vuelve a leer| F[(expectations.json en un volumen compartido)]
    S2[nodo de archivo 2] -->|escribe y vuelve a leer| F
```

**Un clúster** replica el estado entre los nodos a medida que cambia: las expectativas, los estados de escenario, los
almacenes CRUD y los perfiles de caos están en cada nodo en cuanto uno los ha escrito, y un número limitado de `times` se
cuenta en todo el clúster. La agrupación en clúster forma parte de cada binario e imagen; se activa con las mismas tres
propiedades en cada nodo:

| Propiedad | Por defecto | Valor |
| --- | --- | --- |
| `stateBackend` | `memory` | `infinispan` |
| `clusterEnabled` | `false` | `true` |
| `clusterName` | `mockserver-cluster` | un nombre para todos los nodos que comparten |

Las peticiones grabadas se quedan en el nodo que las recibió, de modo que una verificación solo ve las peticiones de ese nodo.
Para verificar en todo el clúster, establece `clusterVerifyFanIn=true` y enumera los demás nodos en `clusterVerifyFanInPeers`
(`http://mock-server-1:1080,http://mock-server-2:1080`): una verificación de recuento y una recuperación de peticiones
grabadas preguntan entonces también a los pares. Las secuencias y el tráfico en vivo del panel siguen siendo por nodo. Si el
plano de control está protegido con credenciales, da a los nodos `clusterFanInPeerAuthToken`, el mismo en cada uno, para
presentarlo a sus pares.

**Un archivo compartido** no necesita conexión entre los servidores. Cada uno persiste en el mismo archivo de un volumen en el
que todos escriben (un host, NFS, Amazon EFS, Azure Files), arranca desde él y vigila los cambios de los demás, cada uno en su
propio puerto cuando comparten host:

```sh
mock-server run -p 1080 --persist /shared/expectations.json --init /shared/expectations.json --watch
```

Un cambio llega a los demás servidores cuando leen el archivo la siguiente vez (`--watch` lo mira cada 5 segundos,
`watchInitializationJsonPollPeriodMillis`), así que esto conviene a pocos servidores y a ajustes que cambian rara vez.

## Referencia

Cada propiedad se establece como `-Dmockserver.<name>=…`, como `MOCKSERVER_<NAME>` en el entorno (`persistExpectations` es
`MOCKSERVER_PERSIST_EXPECTATIONS`) o en un archivo de propiedades ([Configuración](configuration.md)). Las rutas de archivo
solo pueden establecerse antes del arranque: un `PUT /mockserver/configuration` que cambie una se ignora con una advertencia.

| Propiedad | Por defecto | Qué hace |
| --- | --- | --- |
| `persistExpectations` | `false` | escribe las expectativas activas en un archivo cada vez que cambian (`--persist`) |
| `persistedExpectationsPath` | `persistedExpectations.json` | ese archivo (`--persist <file>`) |
| `initializationJsonPath` | ninguna | crea expectativas a partir de este archivo JSON, o de archivos que coincidan con un glob, al arrancar (`--init`) |
| `initializationOpenAPIPath` | ninguna | crea expectativas a partir de una especificación OpenAPI al arrancar (`--openapi`) |
| `initializationClass` | ninguna | un inicializador que aporta un [plugin de callback](../../../callback-plugins.md); sin uno, el servidor avisa de que el ajuste no tiene efecto |
| `watchInitializationJson` | `false` | vuelve a leer los archivos de inicialización cuando cambian (`--watch`); una expectativa con el mismo `id` se actualiza en su sitio |
| `watchInitializationJsonPollPeriodMillis` | `5000` | cada cuánto se comprueban los archivos vigilados |
| `failOnInitializationError` | `false` | hace fallar el arranque cuando no se puede cargar un inicializador o se omite una expectativa de él |
| `persistRecordedExpectations` | `false` | escribe en un archivo las expectativas grabadas de las peticiones reenviadas |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | ese archivo |
| `persistRecordedRequestsToDisk` | `false` | añade cada intercambio grabado a un archivo NDJSON |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | ese archivo |
| `blobStoreType`, `blobStoreModules` y los ajustes `blobStore…` | `filesystem` | [En un bucket en la nube](#en-un-bucket-en-la-nube) |
| `stateBackend`, `clusterEnabled`, `clusterName`, `clusterVerifyFanIn…` | `memory`, `false` | [Compartir expectativas entre varios servidores](#compartir-expectativas-entre-varios-servidores) |

Un archivo de inicialización que no se puede leer se registra una vez como advertencia y el servidor arranca sin él; una
expectativa no válida dentro de un archivo legible se omite con una advertencia que indica su posición, id y ruta, y el resto
se cargan. Mientras se ejecuta un inicializador lento, `GET /mockserver/ready` responde `503`, y `200` cuando termina.
