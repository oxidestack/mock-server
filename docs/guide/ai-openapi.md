# OpenAPI for AI

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-openapi.md) · [中文](../i18n/zh/guide/ai-openapi.md) · [Español](../i18n/es/guide/ai-openapi.md)
<!-- languages:end -->

Not every AI tool speaks MCP. For those that do not, such as a custom GPT or a chat assistant without tool support,
the server describes its own REST API in an OpenAPI 3 document: give the tool that document, and it can write correct
calls to the control plane. This page is about the server's own API; to check *your* service against *its* OpenAPI
contract, see [Contract verification with AI](ai-verification.md).

## Get the document

Every running server serves the document of its REST API at `/mockserver/openapi.yaml`:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n '1,7p'
```

```text
openapi: 3.0.0
servers:
  - url: 'http://localhost:1080/'
  - url: 'https://localhost:1080/'
info:
  title: MockServer API
  version: 9.2.0
```

It describes the 84 paths under `/mockserver/`: expectations, verification, retrieval, clearing, and the rest of the
control plane ([API reference](api.md) lists them). The same file is in this repository, as
[`spec/mockserver/mockserver-openapi.yaml`](../../spec/mockserver/mockserver-openapi.yaml), so you can hand it to a
tool without a server running. Save it for the steps below:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-openapi.yaml
```

The `servers` it lists are `localhost:1080`; where your server has another address, tell the tool so, or edit that
entry.

## Give it to a chat assistant

An assistant that cannot call tools can still write the calls for you to run. Attach the document (or paste it), then
ask for what you want in terms of the API:

> Using the attached OpenAPI document of mock-server's REST API, write a curl command that makes the server answer
> POST /inventory/42/reservations with 201 and the JSON body {"reservationId": "r-1"}.

The assistant answers with a call to `PUT /mockserver/expectation` that you run against your server. The document is
about 330 KB; an assistant with a small context window does better with only the paths you need cut out of it.

## Make it a ChatGPT action

A custom GPT can call the API itself, through an **action** built from the document:

1. In ChatGPT, open **My GPTs**, then **Create a GPT**, and on its **Configure** tab choose **Create new action**.
2. Paste the document into **Schema**.
3. Set the server URL to the address where your server is reachable from the internet. ChatGPT calls the action from
   its own servers, so `localhost` does not work: use a tunnel, or a server deployed where ChatGPT can reach it.
4. Set **Authentication** to **None**, or to what your server requires when
   [control plane authentication](control-plane-auth.md) is on.
5. Save. The GPT can now create expectations, verify requests and reset the server when you ask it.

> [!WARNING]
> An action needs the control plane reachable from the internet, and anyone who can reach it can change your mocks.
> Turn on control plane authentication before you expose it, or use the [MCP endpoint](mcp-setup.md) on localhost
> instead.

## MCP or OpenAPI

| | MCP | OpenAPI document |
| --- | --- | --- |
| Who makes the calls | the assistant, through the server's tools | you, or a ChatGPT action |
| Live state | the assistant reads expectations, requests and logs as resources | only by calling the retrieve endpoints |
| Results | come back to the assistant, which acts on them | you run the call and report back |
| Higher-level help | explanations of mismatches, fix suggestions, contract tests, LLM fixtures | the plain REST API |
| Set up | once, in the assistant's configuration | per conversation, or one action |
| Works with | Claude Code, Cursor, Windsurf, Cline, Continue, OpenCode, MCP client libraries | any assistant that reads a file |

Use [MCP](mcp-setup.md) where your assistant supports it; the document is the way in for the ones that do not.
