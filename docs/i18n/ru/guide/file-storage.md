# Файловое хранилище

<!-- languages:begin -->
[English](../../../guide/file-storage.md) · **Русский** · [中文](../../zh/guide/file-storage.md) · [Español](../../es/guide/file-storage.md)
<!-- languages:end -->
<!-- translation of docs/guide/file-storage.md: 24f6104c983d -->

Сервер держит в памяти небольшое хранилище именованных файлов. Тест один раз загружает файл под именем, а любой тест,
процесс или инструмент, способный обратиться к control plane, потом читает его обратно: фикстуру, общую для нескольких
тестовых классов, сертификат, который один шаг конвейера создаёт, а другой использует, большой образец документа, который
не хочется вставлять в каждый тест.

Хранилище живёт только на control plane. Тестируемый код его не видит, и ожидание не может назвать сохранённый файл. Чтобы
отвечать на запросы содержимым файла, задайте ответу тело, читаемое из файла на диске ([Ответы](response-actions.md)),
или пусть сервер отдаёт целый каталог на запросы, которым не соответствует ни одно ожидание (`staticFilesDirectory`,
[Конфигурация](configuration.md)).

Примеры на этой странице хранят фикстуры тестов каталога товаров: текст этикетки товара 42 и его картинку-миниатюру.

## Сохранить файл

У файла есть имя и содержимое. Текст передаётся как есть:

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

Сервер отвечает `201 Created` с именем и размером в байтах:

```text
{"name":"label-42.txt","size":17}
```

Двоичное содержимое передаётся в Base64, с `"base64": true`; сервер декодирует его и сохраняет байты. Клиенты кодируют за
вас, когда вы передаёте им байты: `storeFile(name, byte[])` в Java, `storeBinaryFile(name, buffer)` в JavaScript,
`store_file(name, b"...")` в Python. Вот миниатюра, PNG в один пиксель:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/files/store -d '{
  "name": "thumb-42.png",
  "content": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64": true
}'
```

Повторное сохранение под тем же именем заменяет файл.

## Прочитать обратно

Получение файла отвечает его байтами ровно в том виде, в каком они сохранены, без обёртки JSON:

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

Двоичный файл возвращается теми байтами, в которые он был декодирован, — всеми 70 байтами миниатюры (`curl -o thumb-42.png`
записывает картинку на диск):

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve -d '{ "name": "thumb-42.png" }' | wc -c
```

Имя, которого в хранилище нет, получает ответ `404` с `file not found: <name>`; клиент Java выбрасывает
`ClientException`, клиент Node отклоняет промис, а клиент Python поднимает `MockServerError` с этим сообщением.

## Перечислить и удалить файлы

Список — это массив JSON из имён, в произвольном порядке; отсортируйте его, если ваш тест его сравнивает:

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

Удаление отвечает `200` без тела или `404`, если имя неизвестно.

## Как долго живут файлы

Файлы хранятся только в памяти и никогда не пишутся на диск, поэтому они живут, пока сервер не остановлен или не
[сброшен](clearing-and-resetting.md): сброс опустошает хранилище. Очистка ожиданий или записанных запросов его не
затрагивает. Размер файла ограничен только памятью сервера, поэтому не держите большие файлы на сервере, который работает
долго.

## Справочник

Каждый вызов — это `PUT` с телом JSON под `/mockserver/files/`, и ему нужны те же
[учётные данные control plane](control-plane-auth.md), что и остальному control plane, когда они включены.

| Вызов | Тело | Ответ |
| --- | --- | --- |
| `files/store` | `name`, `content` и `base64` (по умолчанию `false`) | `201`, `{"name": …, "size": <bytes>}` |
| `files/retrieve` | `name` | `200`, байты файла; `404`, если неизвестен |
| `files/list` | нет | `200`, массив имён JSON |
| `files/delete` | `name` | `200`, без тела; `404`, если неизвестен |

Тело без полей, которые нужны вызову, получает ответ `400` с `request body must contain 'name' and 'content' fields`
(или `'name' field`); содержимое с пометкой `base64`, не являющееся корректным Base64, получает `400` с
`failed to store file: Illegal base64 character …`.
