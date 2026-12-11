# IA y MCP

<!-- languages:begin -->
[English](../../../guide/ai-overview.md) · [Русский](../../ru/guide/ai-overview.md) · [中文](../../zh/guide/ai-overview.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-overview.md: 5c262350302f -->

mock-server se encuentra con la IA desde tres lados. Un asistente de programación con IA puede manejar el servidor por
usted mediante el Model Context Protocol (MCP); el servidor puede hacerse pasar por los servicios de IA que llama su
propio código; y puede colocarse entre un agente y su proveedor de modelos para registrar y medir lo que el agente
envía. Cada lado funciona por sí solo, en el mismo puerto que todo lo demás, sin nada que instalar.

```mermaid
flowchart TD
    accTitle: Las tres formas en que mock-server trabaja con la IA
    accDescr: Un asistente maneja mock-server por MCP; mock-server responde a su código como un LLM falso, un servidor MCP o un agente A2A; y registra el tráfico real de un agente hacia un proveedor.
    A[Asistente de programación con IA] -->|POST /mockserver/mcp| M[mock-server]
    C[Su aplicación o agente] -->|POST /v1/chat/completions| M
    M -->|respuesta simulada| C
    M -.->|reenviado y registrado| P[Proveedor de LLM real]
```

## Deje que su asistente maneje el servidor

Claude Code, Cursor, Windsurf, Cline, Continue y OpenCode se conectan al endpoint `/mockserver/mcp` y después crean
expectativas, verifican solicitudes y explican fallos cuando se lo pide con sus propias palabras.

| Para | Lea |
| --- | --- |
| conectar su asistente al servidor | [Configuración de MCP](../../../guide/mcp-setup.md) |
| consultar todas las herramientas, prompts y recursos que ofrece el endpoint | [Herramientas MCP](../../../guide/mcp-tools.md) |
| averiguar por qué falló una llamada o una solicitud no coincidió | [Depuración con IA](ai-debugging.md) |
| comprobar el tráfico o un servicio en ejecución contra un contrato OpenAPI | [Verificación de contratos con IA](ai-verification.md) |
| usar el servidor desde un asistente sin MCP, mediante el documento OpenAPI de la API REST | [OpenAPI para IA](ai-openapi.md) |

## Sustituir servicios de IA

Sus pruebas no deberían depender del humor de un modelo, de su precio ni de sus límites de uso. El servidor responde en
el formato propio de cada proveedor, incluidas las respuestas en streaming, las llamadas a herramientas y los errores,
y hace de la otra parte en los protocolos de agentes.

| Para | Lea |
| --- | --- |
| responder como OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, Ollama y otros proveedores | [Simulación de respuestas de LLM](../../../guide/llm-response-mocking.md) |
| ser el servidor MCP o el agente A2A al que se conecta su aplicación | [Simulación de MCP y A2A](ai-protocol-mocking.md) |

## Observar y medir un agente

Ponga el servidor delante del proveedor y cada prompt, llamada a herramienta, respuesta en streaming y recuento de
tokens que su agente intercambie quedará registrado, se podrá ver en el panel y reproducir en las pruebas.

| Para | Lea |
| --- | --- |
| encaminar las llamadas de un agente por el servidor, verlas y reproducirlas sin conexión | [Inspección del tráfico de agentes](ai-traffic-inspection.md) |
| encontrar tokens repetidos, llamadas a herramientas deterministas y reintentos en lo registrado | [Optimización de agentes](ai-optimisation.md) |

## Combinarlos

Los tres lados comparten un servidor y un almacén de expectativas y solicitudes registradas, así que se combinan. Un
ciclo típico: registrar una vez la conversación real de un agente con su proveedor, guardarla como fixture,
reproducirla en CI sin clave y sin red, y dejar que su asistente escriba las expectativas y verificaciones a su
alrededor.

```mermaid
sequenceDiagram
    accTitle: Registrar un agente una vez y reproducirlo en CI
    participant D as Desarrollador
    participant M as mock-server
    participant P as Proveedor de LLM
    D->>M: ejecutar el agente a través del servidor
    M->>P: reenviar cada llamada
    P-->>M: respuestas reales, registradas
    D->>M: record_llm_fixtures
    M-->>D: un archivo de fixture, secretos ocultos
    Note over D,M: en CI
    D->>M: load_expectations_from_file
    M-->>D: las respuestas registradas, sin proveedor
```

[Inspección del tráfico de agentes](ai-traffic-inspection.md) recorre ese ciclo paso a paso.

## Contarle al asistente cómo es el servidor

Un asistente conectado por MCP no necesita instrucciones previas: la respuesta del endpoint a `initialize` incluye
indicaciones sobre qué herramienta usar para cada cosa, y cada herramienta describe sus propios parámetros. A un
asistente sin MCP, désele el documento OpenAPI de la API REST ([OpenAPI para IA](ai-openapi.md)). Este sitio de
documentación no publica un índice `llms.txt`.
