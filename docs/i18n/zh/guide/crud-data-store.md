# CRUD 数据存储

<!-- languages:begin -->
[English](../../../guide/crud-data-store.md) · [Русский](../../ru/guide/crud-data-store.md) · **中文** · [Español](../../es/guide/crud-data-store.md)
<!-- languages:end -->
<!-- translation of docs/guide/crud-data-store.md: e359c8610962 -->

你的代码调用的某些服务只是记录的存储：创建一个订单，读回它，修改它，删除它。为这样一段对话的每一步都写一个期望既慢，
而且期望记不住创建过什么。**CRUD 资源**替你完成这件事：向控制面发一个请求注册一个基础路径，
服务器随后就用一个小型内存存储来响应该路径上的创建、读取、更新和删除请求。

本页的示例模拟一家商店的订单 API：被测代码列出订单、下单、修改数量并取消订单，全都在 `/orders` 之下。

```mermaid
sequenceDiagram
    accTitle: CRUD 资源保存被测代码创建的订单
    accDescr: 测试只注册一次 /orders；之后被测代码创建、读取并删除一个订单，服务器每次都从它的存储中响应。
    participant T as 你的测试
    participant M as mock-server
    participant C as 被测代码
    T->>M: PUT /mockserver/crud {"basePath": "/orders"}
    M-->>T: 201 Created
    C->>M: POST /orders {"item": "42", "qty": 1}
    M-->>C: 201 {"item": "42", "qty": 1, "id": 8}
    C->>M: GET /orders/8
    M-->>C: 200 已存储的订单
    C->>M: DELETE /orders/8
    M-->>C: 204 No Content
```

## 注册资源

发送基础路径，以及存储初始就有的记录（如果测试需要的话）。被测代码启动时，7 号订单已经存在：

<!-- tabs -->

**Java**

```java
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import org.mockserver.client.MockServerClient;
import org.mockserver.model.CrudExpectationsDefinition;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

ObjectNode order7 = new ObjectMapper().createObjectNode()
    .put("id", 7)
    .put("item", "42")
    .put("qty", 2);

mockServer.crud(
    new CrudExpectationsDefinition()
        .withBasePath("/orders")
        .withInitialData(List.of(order7))
);
```

**JavaScript**

```javascript
// Node 客户端没有针对 CRUD 资源的调用：请自己发送请求
await fetch('http://localhost:1080/mockserver/crud', {
  method: 'PUT',
  body: JSON.stringify({
    basePath: '/orders',
    initialData: [{ id: 7, item: '42', qty: 2 }],
  }),
});
```

**Python**

```python
# Python 客户端没有针对 CRUD 资源的调用：请自己发送请求
import requests

requests.put(
    "http://localhost:1080/mockserver/crud",
    json={
        "basePath": "/orders",
        "initialData": [{"id": 7, "item": "42", "qty": 2}],
    },
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/crud -d '{
  "basePath": "/orders",
  "initialData": [
    { "id": 7, "item": "42", "qty": 2 }
  ]
}'
```

<!-- /tabs -->

服务器返回 `201 Created`，并附上它注册的定义，其中已填入默认值：

```text
{
  "basePath" : "/orders",
  "idField" : "id",
  "idStrategy" : "AUTO_INCREMENT",
  "itemCount" : 1
}
```

## 操作记录

从现在起，服务器自己响应 `/orders` 上的这些请求。被测代码下了一个订单；服务器给它分配比现有最大 id 大一的下一个 id，即 8，
并返回存储下来的记录：

```bash status=201
curl -i -X POST http://localhost:1080/orders -d '{ "item": "42", "qty": 1 }'
```

```text
HTTP/1.1 201 Created
content-type: application/json; charset=utf-8
connection: keep-alive
content-length: 28

{"item":"42","qty":1,"id":8}
```

列表按添加顺序返回每条记录：

```bash
curl -s http://localhost:1080/orders
```

```text
[{"id":7,"item":"42","qty":2},{"item":"42","qty":1,"id":8}]
```

`PATCH` 只修改它发送的字段；id 始终是路径中的那个，即使请求体里写的是另一个：

```bash
curl -s -X PATCH http://localhost:1080/orders/8 -d '{ "qty": 5 }'
```

```text
{"item":"42","qty":5,"id":8}
```

`PUT` 替换整条记录，所以请求体中没有的字段会丢失。`DELETE` 删除记录，此后该记录就不存在了：

```bash status=200,204,404
curl -s -X PUT http://localhost:1080/orders/8 -d '{ "item": "43", "qty": 1 }'
curl -i -X DELETE http://localhost:1080/orders/8
curl -i http://localhost:1080/orders/8
```

不存在的记录返回 `404`，带一个简短的 JSON 正文 `{"error":"not found"}`。

## 过滤、排序和分页

列表接受查询参数，所以被测代码可以请求某个客户的订单、最新的在前、一次一页。只要用了其中任何一个，响应就会在
`X-Total-Count` 中带上分页前的记录数，在 `X-Page` 中带上页码，并在请求了页大小时在 `X-Page-Size` 中带上页大小：

```bash
curl -i "http://localhost:1080/orders?filterField=item&filterValue=42&sortBy=qty&sortOrder=desc&size=10"
```

| 参数 | 作用 |
| --- | --- |
| `filterField`、`filterValue` | 保留字段值等于给定值的记录，忽略大小写；两者必须同时给出，或都不给。带点的名称（`customer.country`）会深入嵌套对象 |
| `sortBy` | 按该字段排序，按文本比较并忽略大小写（所以 `10` 排在 `9` 之前）；没有该字段的记录排在最后 |
| `sortOrder` | `asc`（默认）或 `desc`，也可用 `ascending` 和 `descending`；需要同时给出 `sortBy` |
| `size` | 每页的记录数；不给或为 `0` 时返回全部 |
| `page` | 要返回的页，从 `0` 开始 |

服务器无法解析的参数（不是整数的 `page`，没有 `sortBy` 的 `sortOrder`）会返回 `400`，原因放在 `{"error": …}` 中。

## 工作原理

- **先于期望。** 请求首先交给已注册的资源；只有没有资源接手时，才开始匹配期望。资源接手基础路径上的 `GET` 和 `POST`，
  以及基础路径加一段之后的 `GET`、`PUT`、`PATCH` 和 `DELETE`。其他所有请求，例如 `DELETE /orders` 或 `GET /orders/8/lines`，
  会继续交给期望，所以期望可以补充资源不响应的部分。
- **和任何请求一样被记录。** 资源响应的请求连同它给出的响应一起被记录，因此[验证](../../../guide/verification.md)会统计它们，
  [检索](../../../guide/verification.md)会显示它们。
- **id。** `AUTO_INCREMENT` 给出迄今见过的最大数值 id 加一，在空存储中从 `1` 开始；带数值 id 的初始记录会把这个计数器向前推。
  `UUID` 给出一个随机 UUID 字符串。没有 id 字段的初始记录不会进入存储。
- **多个资源**并存，各自有自己的基础路径。再次注册同一基础路径会替换那里的资源，连同其中的记录。
- **[重置](clearing-and-resetting.md)会移除所有资源**，而不只是它们的记录：重置之后要重新注册。清除期望不会动这些资源。
- **限制。** 一个存储最多容纳 10,000 条记录；超出之后的 `POST` 返回 `507 Insufficient Storage`。

## 参考

### 注册：`PUT /mockserver/crud`

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `basePath` | 必填 | 资源的路径，如 `/orders`；必须以 `/` 开头，不能是 `/` 本身，不能包含 `..`，也不能位于 `/mockserver` 之下。末尾的 `/` 会被忽略 |
| `idField` | `id` | 每条记录中存放其 id 的字段 |
| `idStrategy` | `AUTO_INCREMENT` | `POST` 如何生成 id：`AUTO_INCREMENT` 或 `UUID`；其他任何值都按默认值处理 |
| `initialData` | 无 | 存储初始就有的记录，一个 JSON 对象数组 |

响应为 `201`，带有注册的定义和 `itemCount`（存储初始的记录数）。服务器拒绝的定义返回 `400`，原因为文本，例如 `basePath is required` 或
`failed to register CRUD resource: basePath must not overlap with the /mockserver control plane`。

### 资源响应的请求

| 请求 | 响应 |
| --- | --- |
| `GET <basePath>` | `200`，记录为 JSON 数组，按上文所述过滤、排序和分页 |
| `POST <basePath>` | `201`，新记录及服务器分配给它的 id；存储已满时为 `507` |
| `GET <basePath>/<id>` | `200`，该记录 |
| `PUT <basePath>/<id>` | `200`，请求体作为记录存储，id 取自路径 |
| `PATCH <basePath>/<id>` | `200`，请求体中的顶层字段被替换或添加后的记录；id 字段不会改变 |
| `DELETE <basePath>/<id>` | `204`，无正文 |

未知的 id 返回 `404`；缺少请求体或请求体不是 JSON 对象时返回 `400`。每个带正文的响应都是 `application/json`。

## 接下来读什么

- 需要的不只是存储的记录，例如每次请求后状态都会推进的订单：[有状态场景](../../../guide/stateful-scenarios.md)。
- 测试上传到服务器的固定数据文件：[文件存储](../../../guide/file-storage.md)。
