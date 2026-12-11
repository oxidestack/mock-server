# OpenAPI para IA

<!-- languages:begin -->
[English](../../../guide/ai-openapi.md) · [Русский](../../ru/guide/ai-openapi.md) · [中文](../../zh/guide/ai-openapi.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ai-openapi.md: 3626a5f48c4b -->

No todas las herramientas de IA hablan MCP. Para las que no lo hacen, como un GPT personalizado o un asistente de chat
sin soporte de herramientas, el servidor describe su propia API REST en un documento OpenAPI 3: entregue ese documento
a la herramienta y podrá escribir llamadas correctas al plano de control. Esta página trata de la API del propio
servidor; para comprobar *su* servicio contra *su* contrato OpenAPI, consulte
[Verificación de contratos con IA](ai-verification.md).

## Obtener el documento

Todo servidor en ejecución sirve el documento de su API REST en `/mockserver/openapi.yaml`:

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

Describe las 84 rutas bajo `/mockserver/`: expectativas, verificación, recuperación, limpieza y el resto del plano de
control (la [Referencia de la API](api.md) las enumera). El mismo archivo está en este repositorio, como
[`spec/mockserver/mockserver-openapi.yaml`](../../../../spec/mockserver/mockserver-openapi.yaml), de modo que puede
entregarlo a una herramienta sin tener un servidor en marcha. Guárdelo para los pasos siguientes:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-openapi.yaml
```

Los `servers` que lista son `localhost:1080`; si su servidor tiene otra dirección, indíqueselo a la herramienta o edite
esa entrada.

## Dárselo a un asistente de chat

Un asistente que no puede llamar a herramientas puede escribir las llamadas para que usted las ejecute. Adjunte el
documento (o péguelo) y pida lo que quiere en términos de la API:

> Usando el documento OpenAPI adjunto de la API REST de mock-server, escribe un comando curl que haga que el servidor
> responda a POST /inventory/42/reservations con 201 y el cuerpo JSON {"reservationId": "r-1"}.

El asistente responde con una llamada a `PUT /mockserver/expectation` que usted ejecuta contra su servidor. El documento
pesa unos 330 KB; un asistente con una ventana de contexto pequeña rinde mejor si se le dan solo las rutas que necesita.

## Convertirlo en una acción de ChatGPT

Un GPT personalizado puede llamar a la API por sí mismo mediante una **acción** (action) creada a partir del documento:

1. En ChatGPT, abra **My GPTs**, después **Create a GPT** y, en su pestaña **Configure**, elija **Create new action**.
2. Pegue el documento en **Schema**.
3. Establezca como URL del servidor la dirección con la que su servidor es accesible desde internet. ChatGPT llama a la
   acción desde sus propios servidores, así que `localhost` no sirve: use un túnel o un servidor desplegado donde
   ChatGPT pueda llegar.
4. Ponga **Authentication** en **None**, o en lo que exija su servidor cuando la
   [autenticación del plano de control](../../../guide/control-plane-auth.md) esté activada.
5. Guarde. El GPT ya puede crear expectativas, verificar solicitudes y restablecer el servidor cuando se lo pida.

> [!WARNING]
> Una acción necesita que el plano de control sea accesible desde internet, y cualquiera que llegue a él puede cambiar
> sus mocks. Active la autenticación del plano de control antes de exponerlo, o use en su lugar el
> [endpoint MCP](../../../guide/mcp-setup.md) en localhost.

## MCP u OpenAPI

| | MCP | Documento OpenAPI |
| --- | --- | --- |
| Quién hace las llamadas | el asistente, mediante las herramientas del servidor | usted, o una acción de ChatGPT |
| Estado en vivo | el asistente lee expectativas, solicitudes y registros como recursos | solo llamando a los endpoints de recuperación |
| Resultados | vuelven al asistente, que actúa sobre ellos | usted ejecuta la llamada y se lo cuenta |
| Ayuda de más alto nivel | explicaciones de discrepancias, sugerencias de corrección, pruebas de contrato, fixtures de LLM | la API REST sin más |
| Configuración | una vez, en la configuración del asistente | por conversación, o una acción |
| Funciona con | Claude Code, Cursor, Windsurf, Cline, Continue, OpenCode, bibliotecas cliente de MCP | cualquier asistente que lea un archivo |

Use [MCP](../../../guide/mcp-setup.md) donde su asistente lo admita; el documento es la vía de entrada para los que no.
