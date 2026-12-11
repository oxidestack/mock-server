# 文件存储

<!-- languages:begin -->
[English](../../../guide/file-storage.md) · [Русский](../../ru/guide/file-storage.md) · **中文** · [Español](../../es/guide/file-storage.md)
<!-- languages:end -->
<!-- translation of docs/guide/file-storage.md: 24f6104c983d -->

服务器在内存中保存一个存放具名文件的小型存储。测试按名称上传一次文件，之后任何能访问控制面的测试、进程或工具都可以把它读回来：几个测试类共用的夹具（fixture）、流水线某一步生成而另一步需要的证书、你不想粘贴进每个测试的大型示例文档。

该存储只存在于控制面。被测代码永远看不到它，期望也无法指明某个已存储的文件。要用文件内容来回答请求，请给响应设置一个从磁盘文件读取的主体（[响应](response-actions.md)），或者让服务器把整个目录提供给没有任何期望匹配的请求（`staticFilesDirectory`，[配置](configuration.md)）。

本页的示例保存的是某个商品目录测试的夹具：商品 42 的标签文本及其缩略图。

## 存储文件

文件有名称和内容。文本原样放入：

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

服务器以 `201 Created` 作答，并给出名称和以字节计的大小：

```text
{"name":"label-42.txt","size":17}
```

二进制内容以 Base64 传输，并带有 `"base64": true`；服务器会对其解码并存储字节。当你把字节交给客户端时，它们会替你编码：Java 中是 `storeFile(name, byte[])`，JavaScript 中是 `storeBinaryFile(name, buffer)`，Python 中是 `store_file(name, b"...")`。下面是缩略图，一张 1 像素的 PNG：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/files/store -d '{
  "name": "thumb-42.png",
  "content": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64": true
}'
```

再次存储同一名称会替换该文件。

## 读回文件

检索文件时，回答的是它被存储时的原样字节，外面没有 JSON 包裹：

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

二进制文件回来的是它被解码成的那些字节，缩略图的全部 70 字节（`curl -o thumb-42.png` 会把图片写到磁盘）：

```bash
curl -s -X PUT http://localhost:1080/mockserver/files/retrieve -d '{ "name": "thumb-42.png" }' | wc -c
```

存储中没有的名称会得到 `404` 和 `file not found: <name>`；Java 客户端抛出 `ClientException`，Node 客户端拒绝（reject），Python 客户端以该消息引发 `MockServerError`。

## 列出和删除文件

列表是名称的 JSON 数组，顺序不定；如果你的测试要比较它，请先排序：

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

删除以 `200` 作答且没有主体，名称未知时则是 `404`。

## 文件保留多久

文件只保存在内存中，从不写入磁盘，所以它们会一直保留到服务器停止或被[重置](clearing-and-resetting.md)：重置会清空存储。清除期望或已记录的请求则不会动它。除服务器内存之外，对文件大小没有限制，所以请不要把大文件放在长时间运行的服务器上。

## 参考

每个调用都是对 `/mockserver/files/` 下的 `PUT`，带 JSON 主体；当[控制面凭据](control-plane-auth.md)被启用时，它需要与控制面其余部分相同的凭据。

| 调用 | 主体 | 回答 |
| --- | --- | --- |
| `files/store` | `name`、`content` 和 `base64`（默认 `false`） | `201`，`{"name": …, "size": <bytes>}` |
| `files/retrieve` | `name` | `200`，文件的字节；未知时 `404` |
| `files/list` | 无 | `200`，名称的 JSON 数组 |
| `files/delete` | `name` | `200`，无主体；未知时 `404` |

缺少调用所需字段的主体会得到 `400`，并附带 `request body must contain 'name' and 'content' fields`（或 `'name' field`）；标为 `base64` 但不是有效 Base64 的内容会得到 `400` 和 `failed to store file: Illegal base64 character …`。
