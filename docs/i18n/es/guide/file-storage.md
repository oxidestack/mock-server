# Almacenamiento de archivos

<!-- languages:begin -->
[English](../../../guide/file-storage.md) · [Русский](../../ru/guide/file-storage.md) · [中文](../../zh/guide/file-storage.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/file-storage.md: 24f6104c983d -->

El servidor guarda en memoria un pequeño almacén de archivos con nombre. Una prueba sube un archivo una vez, por
nombre, y cualquier prueba, proceso o herramienta que pueda llegar al plano de control lo lee después: un fixture que
comparten varias clases de prueba, un certificado que un paso de una canalización produce y otro necesita, un documento
de muestra grande que preferirías no pegar en cada prueba.

El almacén vive solo en el plano de control. El código bajo prueba nunca lo ve, y una expectativa no puede nombrar un
archivo almacenado. Para responder a las peticiones con el contenido de un archivo, da a la respuesta un cuerpo leído de
un archivo en disco ([Respuestas](response-actions.md)), o deja que el servidor sirva un directorio entero a las
peticiones con las que no coincide ninguna expectativa (`staticFilesDirectory`, [Configuración](configuration.md)).

Los ejemplos de esta página guardan los fixtures de las pruebas de un catálogo de productos: el texto de la etiqueta del
artículo 42 y su imagen en miniatura.

## Almacenar un archivo

Un archivo tiene un nombre y un contenido. El texto entra tal cual:

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.storeFile("label-42.txt", "SKU 42 - blue mug");
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.storeFile('label-42.txt', 'SKU 42 - blue mug');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.store_file("label-42.txt", "SKU 42 - blue mug")
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/files/store -d '{
  "name": "label-42.txt",
  "content": "SKU 42 - blue mug"
}'
```

<!-- /tabs -->

El servidor responde `201 Created` con el nombre y el tamaño en bytes:

```text
{"name":"label-42.txt","size":17}
```

El contenido binario viaja en Base64, con `"base64": true`; el servidor lo decodifica y almacena los bytes. Los clientes
hacen la codificación por ti cuando les pasas bytes: `storeFile(name, byte[])` en Java, `storeBinaryFile(name, buffer)`
en JavaScript, `store_file(name, b"...")` en Python. Aquí está la miniatura, un PNG de un píxel:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/files/store -d '{
  "name": "thumb-42.png",
  "content": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64": true
}'
```

Almacenar de nuevo un nombre sustituye el archivo.

## Leerlo de vuelta

Recuperar un archivo responde con sus bytes exactamente como se almacenaron, sin JSON alrededor:

<!-- tabs -->

**Java**

```java
byte[] label = mockServer.retrieveFile("label-42.txt");
```

**JavaScript**

```javascript
const label = await mockServer.retrieveFile('label-42.txt');
```

**Python**

```python
label = mock_server.retrieve_file("label-42.txt")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve -d '{ "name": "label-42.txt" }'
```

<!-- /tabs -->

```text
SKU 42 - blue mug
```

Un archivo binario vuelve como los bytes a los que se decodificó, los 70 de la miniatura (`curl -o thumb-42.png` escribe
la imagen en disco):

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve -d '{ "name": "thumb-42.png" }' | wc -c
```

Un nombre que el almacén no tiene responde `404` con `file not found: <name>`; el cliente de Java lanza una
`ClientException`, el cliente de Node rechaza la promesa y el cliente de Python lanza `MockServerError` con ese mensaje.

## Listar y eliminar archivos

La lista es un array JSON de nombres, sin ningún orden concreto; ordénala si tu prueba la compara:

<!-- tabs -->

**Java**

```java
import java.util.Set;

Set<String> names = mockServer.listFiles();
mockServer.deleteFile("thumb-42.png");
```

**JavaScript**

```javascript
const names = await mockServer.listFiles();
await mockServer.deleteFile('thumb-42.png');
```

**Python**

```python
names = mock_server.list_files()
mock_server.delete_file("thumb-42.png")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/list
curl -i -X PUT http://localhost:1080/mockserver/files/delete -d '{ "name": "thumb-42.png" }'
```

<!-- /tabs -->

```text
[ "label-42.txt", "thumb-42.png" ]
```

Eliminar responde `200` sin cuerpo, o `404` cuando el nombre es desconocido.

## Cuánto duran los archivos

Los archivos se guardan solo en memoria y nunca se escriben en disco, así que duran hasta que el servidor se detiene o se
[restablece](clearing-and-resetting.md): un restablecimiento vacía el almacén. Borrar expectativas o peticiones
registradas no lo toca. No hay límite para el tamaño de un archivo más allá de la memoria del servidor, así que no
dejes archivos grandes en un servidor que funciona durante mucho tiempo.

## Referencia

Cada llamada es un `PUT` con un cuerpo JSON, bajo `/mockserver/files/`, y necesita las mismas
[credenciales del plano de control](control-plane-auth.md) que el resto del plano de control cuando están activadas.

| Llamada | Cuerpo | Respuesta |
| --- | --- | --- |
| `files/store` | `name`, `content` y `base64` (`false` por defecto) | `201`, `{"name": …, "size": <bytes>}` |
| `files/retrieve` | `name` | `200`, los bytes del archivo; `404` si es desconocido |
| `files/list` | ninguno | `200`, un array JSON de nombres |
| `files/delete` | `name` | `200`, sin cuerpo; `404` si es desconocido |

Un cuerpo sin los campos que necesita una llamada responde `400`, con `request body must contain 'name' and 'content'
fields` (o `'name' field`); un contenido marcado como `base64` que no es Base64 válido responde `400` con
`failed to store file: Illegal base64 character …`.
