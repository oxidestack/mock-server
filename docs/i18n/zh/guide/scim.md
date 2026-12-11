# 模拟 SCIM 服务

<!-- languages:begin -->
[English](../../../guide/scim.md) · [Русский](../../ru/guide/scim.md) · **中文** · [Español](../../es/guide/scim.md)
<!-- languages:end -->
<!-- translation of docs/guide/scim.md: 08a94ce7d63d -->

SCIM 2.0（[RFC 7644](https://datatracker.ietf.org/doc/html/rfc7644)）是身份提供商或人事系统用来创建、更新和删除应用的用户与组的 API。
一次请求 `PUT /mockserver/scim` 就能让 mock-server 提供这套 API：用户和组保存在内存中，可以像 SCIM 服务那样被创建、读取、列出、
过滤、排序、替换、打补丁和删除，同时提供客户端最先读取的发现文档。

用它来测试负责开通用户的代码：目录同步任务、连接器、身份提供商的出站 SCIM 集成。你的代码发送真实的 SCIM 请求，得到真实的 SCIM
应答，之后你再向服务器查询代码留下了什么。

```mermaid
sequenceDiagram
    accTitle: 同步任务通过模拟 SCIM API 开通一名新员工
    accDescr: 任务先查找该用户，创建她，把她加入一个组，之后再将她停用。
    participant J as 你的同步任务
    participant M as mock-server
    J->>M: GET /scim/v2/Users?filter=userName eq "ada@example.com"
    M-->>J: 200, totalResults 0
    J->>M: POST /scim/v2/Users
    M-->>J: 201, 带有 id 的用户
    J->>M: PATCH /scim/v2/Groups/g-eng (add member)
    M-->>J: 200, 带有该成员的组
    J->>M: PATCH /scim/v2/Users/{id} (active false)
    M-->>J: 200, 已停用的用户
```

本页的示例模拟一个团队聊天服务的 SCIM API。被测代码是让聊天服务的用户与公司目录保持一致的任务：它发现新员工 Ada 还不在，
就创建她，并把她加入 Engineering 组，她的同事 Grace 已经在那里。

## 创建 SCIM 服务

发送服务的配置。所有字段都是可选的：空请求体会在 `/scim/v2` 创建一个没有用户和组的服务。下面这个服务要求同步任务发送的令牌，
并带有一个用户和一个组启动：

<!-- tabs -->

**Java**

```java
import java.util.List;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.mockserver.client.MockServerClient;
import org.mockserver.scim.ScimProviderConfiguration;

MockServerClient mockServer = new MockServerClient("localhost", 1080);
ObjectMapper json = new ObjectMapper();

mockServer.mockScimProvider(
    new ScimProviderConfiguration()
        .setRequireBearerToken(true)
        .setExpectedBearerToken("sync-token")
        .setInitialUsers(List.of((ObjectNode) json.readTree(
            "{\"id\": \"u-grace\", \"userName\": \"grace@example.com\", \"active\": true,"
                + " \"name\": {\"givenName\": \"Grace\", \"familyName\": \"Hopper\"}}")))
        .setInitialGroups(List.of((ObjectNode) json.readTree(
            "{\"id\": \"g-eng\", \"displayName\": \"Engineering\","
                + " \"members\": [{\"value\": \"u-grace\", \"display\": \"grace@example.com\"}]}")))
);
```

**JavaScript**

```javascript
// mockserver-client 没有针对该服务的调用：通过 HTTP 发送配置
await fetch('http://localhost:1080/mockserver/scim', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    requireBearerToken: true,
    expectedBearerToken: 'sync-token',
    initialUsers: [{
      id: 'u-grace', userName: 'grace@example.com', active: true,
      name: { givenName: 'Grace', familyName: 'Hopper' },
    }],
    initialGroups: [{
      id: 'g-eng', displayName: 'Engineering',
      members: [{ value: 'u-grace', display: 'grace@example.com' }],
    }],
  }),
});
```

**Python**

```python
import requests

# Python 客户端没有针对该服务的调用：通过 HTTP 发送配置
requests.put(
    "http://localhost:1080/mockserver/scim",
    json={
        "requireBearerToken": True,
        "expectedBearerToken": "sync-token",
        "initialUsers": [{
            "id": "u-grace", "userName": "grace@example.com", "active": True,
            "name": {"givenName": "Grace", "familyName": "Hopper"},
        }],
        "initialGroups": [{
            "id": "g-eng", "displayName": "Engineering",
            "members": [{"value": "u-grace", "display": "grace@example.com"}],
        }],
    },
).raise_for_status()
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/scim -d '{
  "requireBearerToken": true,
  "expectedBearerToken": "sync-token",
  "initialUsers": [{
    "id": "u-grace", "userName": "grace@example.com", "active": true,
    "name": { "givenName": "Grace", "familyName": "Hopper" }
  }],
  "initialGroups": [{
    "id": "g-eng", "displayName": "Engineering",
    "members": [{ "value": "u-grace", "display": "grace@example.com" }]
  }]
}'
```

<!-- /tabs -->

服务器以 `201 Created` 应答，返回它在基础路径 `/scim/v2` 下添加的十五个期望（expectation）；Java 客户端把它们作为 `Expectation[]`
返回。它们的 id 以 `scim` 和基础路径开头，斜杠换成点：`scim.scim.v2.Users.list`、`scim.scim.v2.Users.create`，依此类推。

| 请求 | 作用 |
| --- | --- |
| `GET`、`POST /scim/v2/Users` | 列出用户；创建一个用户 |
| `GET`、`PUT`、`PATCH`、`DELETE /scim/v2/Users/{id}` | 读取、替换、打补丁、删除一个用户 |
| `GET`、`POST /scim/v2/Groups` | 列出组；创建一个组 |
| `GET`、`PUT`、`PATCH`、`DELETE /scim/v2/Groups/{id}` | 读取、替换、打补丁、删除一个组 |
| `GET /scim/v2/ServiceProviderConfig` | 服务支持的功能 |
| `GET /scim/v2/ResourceTypes` | `User` 和 `Group` 资源类型及其端点 |
| `GET /scim/v2/Schemas` | `User` 和 `Group` 模式 |

把被测代码指向 `http://localhost:1080/scim/v2`，并给它令牌。

## 开通用户

没有正确令牌的请求会得到 `401` 和一个 SCIM 错误：

```bash status=401
curl -s http://localhost:1080/scim/v2/Users
```

```text
{
  "schemas" : [ "urn:ietf:params:scim:api:messages:2.0:Error" ],
  "detail" : "Unauthorized",
  "status" : "401"
}
```

带上令牌后，同步任务按用户名查找 Ada，没有找到，于是创建她：

```bash status=200,201
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=userName eq "ada@example.com"' | jq -c '{totalResults, Resources}'

curl -s -i -X POST http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  -H 'Content-Type: application/scim+json' -d '{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User"],
  "userName": "ada@example.com",
  "name": { "givenName": "Ada", "familyName": "Lovelace" },
  "emails": [{ "value": "ada@example.com", "primary": true }],
  "active": true
}'
```

```text
{"totalResults":0,"Resources":[]}
HTTP/1.1 201 Created
content-type: application/scim+json
Location: http://localhost:1080/scim/v2/Users/5ae79d0d-a8fd-4d02-9791-24e435b51313
connection: keep-alive
content-length: 592

{
  "schemas" : [ "urn:ietf:params:scim:schemas:core:2.0:User" ],
  "userName" : "ada@example.com",
  "name" : {
    "givenName" : "Ada",
    "familyName" : "Lovelace"
  },
  "emails" : [ {
    "value" : "ada@example.com",
    "primary" : true
  } ],
  "active" : true,
  "meta" : {
    "created" : "2026-12-01T22:03:36.866093Z",
    "resourceType" : "User",
    "lastModified" : "2026-12-01T22:03:36.866109Z",
    "location" : "http://localhost:1080/scim/v2/Users/5ae79d0d-a8fd-4d02-9791-24e435b51313",
    "version" : "W/\"89c15fea\""
  },
  "id" : "5ae79d0d-a8fd-4d02-9791-24e435b51313"
}
```

服务器保留收到的每个属性，并添加 `id` 和 `meta`；请求中的 `id` 会被忽略。用户需要 `userName`，组需要 `displayName`：缺少时应答
`400`，`scimType` 为 `invalidValue`。

然后任务用一个向组的 `members` 追加内容的 `PatchOp` 把 Ada 加入 Engineering：

```bash
ADA=$(curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=userName eq "ada@example.com"' | jq -r '.Resources[0].id')

curl -s -X PATCH http://localhost:1080/scim/v2/Groups/g-eng -H 'Authorization: Bearer sync-token' -d '{
  "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [{
    "op": "add", "path": "members",
    "value": [{ "value": "'"$ADA"'", "display": "ada@example.com" }]
  }]
}' | jq -c '[.members[].display]'
```

```text
["grace@example.com","ada@example.com"]
```

Ada 离职时，任务把她停用，而不是删除：

```bash
ADA=$(curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=userName eq "ada@example.com"' | jq -r '.Resources[0].id')

curl -s -X PATCH "http://localhost:1080/scim/v2/Users/$ADA" -H 'Authorization: Bearer sync-token' -d '{
  "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [{ "op": "replace", "path": "active", "value": false }]
}' | jq -c '{userName, active}'
```

```text
{"userName":"ada@example.com","active":false}
```

## 检查代码留下了什么

存储就是证据：被测代码运行之后，把它读回来并对其断言。这些都是普通的 SCIM 读取，因此任何测试代码都可以发出同样的请求：

```bash
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'filter=active eq "false"' | jq -c '[.Resources[].userName]'

curl -s http://localhost:1080/scim/v2/Groups/g-eng -H 'Authorization: Bearer sync-token' \
  | jq -c '{displayName, members: [.members[].display]}'
```

```text
["ada@example.com"]
{"displayName":"Engineering","members":["grace@example.com","ada@example.com"]}
```

服务器还会记录每个请求，因此[验证](../../../guide/verification.md)可以检查代码是如何做到这一步的，例如它恰好发送了一个 `POST /scim/v2/Users`。

## 过滤、排序和分页列表

列表请求 `GET .../Users` 或 `GET .../Groups` 接受 RFC 7644 的查询参数，并按如下顺序应用它们：

```mermaid
flowchart TD
    accTitle: SCIM 服务如何应答列表请求
    R[GET /scim/v2/Users?...] --> F{filter?}
    F -->|是| K[保留匹配的资源]
    F -->|否| S
    K --> S{sortBy?}
    S -->|是| O[排序，sortOrder 升序或降序]
    S -->|否| P
    O --> P[跳到 startIndex，取 count 个]
    P --> L[200, ListResponse]
```

- **`filter`** 是对顶层属性的一个比较：`attribute eq "value"`、`co`（包含）、`sw`（以其开头），或 `attribute pr`（存在且不为空）。
  比较忽略大小写，值始终带引号（`active eq "false"`），没有任何资源拥有的属性不匹配任何内容。其他任何形式——`and`、`or`、`not`、
  `gt`、子属性（`name.familyName eq "Hopper"`）或不带引号的值——都应答 `400`，`scimType` 为 `invalidFilter`。
- **`sortBy`** 是属性，或形如 `name.familyName` 的子属性；**`sortOrder`** 是 `ascending`（默认）或 `descending`。排序忽略大小写，
  没有该属性的资源无论哪种顺序都排在最后。不是名称的属性路径，或其他的 `sortOrder`，应答 `400`，`scimType` 为 `invalidValue`。
- **`startIndex`**（从 1 开始，默认值）和 **`count`**（默认全部）用于选取一页。

```bash
curl -s -G http://localhost:1080/scim/v2/Users -H 'Authorization: Bearer sync-token' \
  --data-urlencode 'sortBy=name.familyName' --data-urlencode 'sortOrder=descending' --data-urlencode 'count=1' \
  | jq -c '{totalResults, startIndex, itemsPerPage, users: [.Resources[].userName]}'
```

```text
{"totalResults":2,"startIndex":1,"itemsPerPage":1,"users":["ada@example.com"]}
```

`totalResults` 统计匹配的资源；`itemsPerPage` 统计当前页上的资源。

## 替换、打补丁和删除

- **`PUT .../Users/{id}`** 用请求体替换资源。`id` 保持路径中的值，`meta.created` 保持原值。
- **`PATCH .../Users/{id}`** 按顺序应用 `PatchOp` 的 `Operations`，要么全部生效，要么全部不生效：

  | `op` | 带 `path` | 不带 `path` |
  | --- | --- | --- |
  | `add` | 若属性是数组则追加（数组值会逐项追加），否则设置该属性 | 把值的属性合并进资源 |
  | `replace` | 设置该属性 | 把值的属性合并进资源 |
  | `remove` | 删除该属性 | `400` |

  `path` 是一个属性（`active`）或其下一层（`name.familyName`）；带过滤的路径，如 `members[value eq "u-grace"]`，不受支持。对 `id`、
  `meta` 和 `schemas` 的操作会被忽略。其他的 `op`、更深的路径，或没有 `Operations` 数组的请求体，应答 `400`，`scimType` 为
  `invalidSyntax`。
- **`DELETE .../Users/{id}`** 应答 `204 No Content`。服务器不会把该用户从列出他的组中移除：组的 `members` 保存的是你的代码放进去的内容。

资源不存在时，这三种请求以及 `GET` 都应答 `404`。

## 测试缺少某项功能的服务

真实的 SCIM 服务支持的功能各不相同，客户端应当能够应对。两个设置可以关闭功能：

- `enforceFilter: false`：带 `filter` 的列表请求应答 `501`，`ServiceProviderConfig` 声明 `"filter": {"supported": false}`；
- `enforcePatch: false`：每个 `PATCH` 都应答 `501`，`ServiceProviderConfig` 声明 `"patch": {"supported": false}`。

```bash status=201,501
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/scim -d '{"basePath": "/basic/scim", "enforceFilter": false}'

curl -s -G http://localhost:1080/basic/scim/Users --data-urlencode 'filter=userName eq "ada@example.com"'
```

```text
{
  "schemas" : [ "urn:ietf:params:scim:api:messages:2.0:Error" ],
  "detail" : "filtering is not supported",
  "status" : "501"
}
```

批量操作、实体标签和密码修改不受支持，`ServiceProviderConfig` 也如此声明；排序则无论设置如何都受支持。

## 服务如何工作

### 多个服务，每个基础路径一个

每次 `PUT /mockserver/scim` 都在其 `basePath` 创建一个服务，并带有自己的存储。不同基础路径的服务并行运行（上面那个运行在 `/basic/scim`，
与 `/scim/v2` 并存）；用相同基础路径的第二次调用会替换该服务，连同其数据。请求会交给其所属路径最长的基础路径所对应的服务。
[重置](clearing-and-resetting.md)会移除所有服务、它们的数据和期望。

### id

`idStrategy` 决定创建资源的 id：`UUID`（默认）给出随机的 UUID 字符串；`AUTO_INCREMENT` 给出数字 `1`、`2`、`3`，从初始资源中最大的数字 id
之后继续。初始资源保留给定的 `id`；没有 `id` 的会被略过。名称不区分大小写（`auto_increment` 有效），两者都不是的值不会被拒绝：服务使用 `UUID`。

### 资源带有什么

服务器返回的每个资源都有 `schemas`（若发送时没有，则为核心的 `User` 或 `Group` 模式）、`id`，以及包含 `resourceType`、`created`、
`location`、`lastModified` 和 `version` 的 `meta`。`location` 由请求的 `Host` 头构造。`lastModified` 和 `version` 在每次返回资源时计算，
因此每次读取都会变化，并不说明资源是否被修改过。列表以 `ListResponse` 返回；错误是带有 `status`、`detail` 的 SCIM `Error`，SCIM 定义了
`scimType` 时也会带上；每个应答的内容类型都是 `application/scim+json`。

每个服务最多保存 10,000 个用户和 10,000 个组；超出后创建会应答 `500`。

### Bearer 令牌

启用 `requireBearerToken` 后，每个对用户和组的请求都需要带有 `expectedBearerToken` 的 `Authorization: Bearer`；其他请求应答 `401`，
并带 `WWW-Authenticate: Bearer`。没有 `expectedBearerToken` 时不接受任何令牌，因此两者都要设置。发现文档无需令牌即可应答。

## 配置

`PUT /mockserver/scim` 的请求体；所有字段都是可选的。模式见 [API 参考](api.md)。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `basePath` | `/scim/v2` | 服务端点所在位置；以 `/` 开头，末尾的 `/` 会被去掉，且不能是 `/mockserver` 或位于其下（`400`） |
| `idStrategy` | `UUID` | 创建资源的 id：`UUID` 或 `AUTO_INCREMENT`，不区分大小写；其他任何值都按 `UUID` 处理 |
| `initialUsers` | 无 | 服务启动时已有的用户，每个都带有 `id` |
| `initialGroups` | 无 | 服务启动时已有的组，每个都带有 `id` |
| `enforceFilter` | `true` | 应用 `filter`；`false` 时带过滤的列表应答 `501` |
| `enforcePatch` | `true` | 应用 `PATCH`；`false` 时应答 `501` |
| `requireBearerToken` | `false` | 对用户和组要求 Bearer 令牌 |
| `expectedBearerToken` | 无 | `requireBearerToken` 接受的令牌 |

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 检查你的代码发送了哪些请求以及次数 | [验证](../../../guide/verification.md) |
| 模拟用户登录所用的身份提供商 | [模拟 OpenID Connect 提供商](oidc-provider.md)、[SAML](saml.md) |
| 从仪表盘创建服务 | [仪表盘](dashboard.md) |
| 以同样方式，根据你自己的定义存储并提供其他资源 | [CRUD 数据存储](crud-data-store.md) |
