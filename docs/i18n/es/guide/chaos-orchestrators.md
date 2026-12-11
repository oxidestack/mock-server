# Orquestadores de caos

<!-- languages:begin -->
[English](../../../guide/chaos-orchestrators.md) · [Русский](../../ru/guide/chaos-orchestrators.md) · [中文](../../zh/guide/chaos-orchestrators.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/chaos-orchestrators.md: 4271090cccb0 -->

Un experimento de caos rompe una dependencia a propósito y comprueba que tu aplicación lo soporta. Cuando mock-server
está en el camino hacia esa dependencia ([Proxy de caos en Kubernetes](../../../guide/chaos-kubernetes.md)), una llamada HTTP la rompe
y otra la repara, así que cualquier herramienta capaz de enviar una petición HTTP o ejecutar un paso de shell puede
llevar el experimento: Chaos Toolkit, AWS Fault Injection Service, Azure Chaos Studio, LitmusChaos, un pipeline de CI o
un trabajo de cron. La herramienta es dueña de la cronología; mock-server aplica el fallo.

Los ejemplos de esta página rompen `payments.svc`, el servicio de pagos al que una aplicación de checkout llama a través
de mock-server, y comprueban que el checkout sigue sano.

El perfil de caos de un host se aplica a las peticiones que una expectativa de reenvío envía a ese host, reconocidas por
su cabecera `Host`, cuando la expectativa no tiene `chaos` propio. Las peticiones que ninguna expectativa reconoce y que
pasan directamente no se ven afectadas. Por eso mock-server tiene una expectativa que reenvía las llamadas de pago al
servicio real:

```json expectation
{
  "httpRequest": { "headers": { "Host": ["payments.svc"] } },
  "httpForward": { "host": "payments.svc", "port": 80, "scheme": "HTTP" }
}
```

```mermaid
sequenceDiagram
    accTitle: Un orquestador inyecta un fallo, sondea la aplicación y revierte el fallo
    participant O as Orquestador
    participant M as mock-server
    participant A as Aplicación de checkout
    O->>M: PUT /mockserver/serviceChaos (payments.svc, ttlMillis)
    M-->>O: 200 registered
    O->>A: sonda de estado estable
    A->>M: POST payments.svc/charges
    M-->>A: 503 en el 30 % de las peticiones, con 500 ms de retraso
    A-->>O: sigue en 200
    O->>M: PUT /mockserver/serviceChaos (remove)
    M-->>O: 200 removed
```

## Inyectar, comprobar, revertir

Todo experimento son los mismos tres pasos contra `PUT /mockserver/serviceChaos`.

**Inyectar.** Registra un perfil de caos para el host de la dependencia, con un tiempo de vida. Este responde con `503`
al 30 % de las peticiones a `payments.svc` y las retrasa 500 ms, durante cinco minutos como máximo:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "payments.svc",
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  },
  "ttlMillis": 300000
}'
```

```text
{
  "status" : "registered",
  "host" : "payments.svc",
  "ttlMillis" : 300000
}
```

**Comprobar.** El orquestador ejecuta sus sondas de estado estable contra la aplicación: ¿sigue respondiendo el
checkout, mediante reintentos, una alternativa o un cortacircuitos (circuit breaker), mientras los pagos fallan?

**Revertir.** Elimina el perfil:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "host": "payments.svc", "remove": true }'
```

`{ "clear": true }` en lugar de `host` y `remove` elimina los perfiles de todos los hosts.

### Fija siempre un tiempo de vida

Los orquestadores se caen, agotan su tiempo, se cancelan y se saltan su reversión. Con `ttlMillis`, mock-server elimina
el perfil por sí solo cuando han pasado esos milisegundos desde que se registró, de modo que un experimento fallido no
puede dejar la dependencia rota. Fíjalo en la duración prevista del experimento, o un poco más. Todas las recetas de
abajo lo fijan.

### Una llamada para todo un clúster

Cuando mock-server se ejecuta como clúster con estado replicado ([Despliegue centralizado](../../../guide/centralised-deployment.md)),
un perfil registrado en cualquier nodo se aplica en todos, y eliminarlo, o que expire su tiempo de vida, lo elimina en
todas partes. El orquestador llama a un solo nodo.

### Con autenticación del plano de control

Cuando el plano de control exige credenciales ([Autenticación del plano de control](../../../guide/control-plane-auth.md)),
`/mockserver/serviceChaos` también las exige. Envía lo mismo que en tus otras llamadas al plano de control: un
certificado de cliente o `Authorization: Bearer <token>`.

## Chaos Toolkit

Un experimento de [Chaos Toolkit](https://chaostoolkit.org) trae los tres pasos incorporados: `method` inyecta,
`steady-state-hypothesis` comprueba y `rollbacks` revierten. Su proveedor `http` integrado hace las llamadas, y la
cabecera `Content-Type: application/json` hace que envíe `arguments` como cuerpo JSON:

```json
{
  "title": "Checkout survives a flaky payment service",
  "description": "30% of payment calls fail with 503 and all are 500 ms late; checkout must stay healthy",
  "steady-state-hypothesis": {
    "title": "Checkout answers 200",
    "probes": [
      {
        "type": "probe",
        "name": "checkout-health",
        "tolerance": 200,
        "provider": { "type": "http", "url": "http://checkout:8080/health", "method": "GET" }
      }
    ]
  },
  "method": [
    {
      "type": "action",
      "name": "break-payments",
      "provider": {
        "type": "http",
        "url": "http://mock-server:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": {
          "host": "payments.svc",
          "chaos": {
            "errorStatus": 503,
            "errorProbability": 0.3,
            "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
          },
          "ttlMillis": 300000
        }
      },
      "pauses": { "after": 60 }
    }
  ],
  "rollbacks": [
    {
      "type": "action",
      "name": "heal-payments",
      "provider": {
        "type": "http",
        "url": "http://mock-server:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": { "host": "payments.svc", "remove": true }
      }
    }
  ]
}
```

## AWS Fault Injection Service

[AWS FIS](https://docs.aws.amazon.com/fis/) no tiene ninguna acción que envíe una petición HTTP, así que ejecuta la
llamada como un comando SSM `AWS-RunShellScript` en una instancia que alcance mock-server. Una condición de parada o el
fin de la `duration` de la acción no deshacen un comando que ya se ha ejecutado: lo deshace el tiempo de vida. Haz que
ambos duren lo mismo, aquí cinco minutos (`PT5M`, `300000`):

```json
{
  "description": "Break payments.svc through mock-server for 5 minutes",
  "actions": {
    "break-payments": {
      "actionId": "aws:ssm:send-command",
      "parameters": {
        "documentArn": "arn:aws:ssm:us-east-2::document/AWS-RunShellScript",
        "duration": "PT5M",
        "documentParameters": "{\"commands\":[\"curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\\\"host\\\":\\\"payments.svc\\\",\\\"chaos\\\":{\\\"errorStatus\\\":503,\\\"errorProbability\\\":0.3},\\\"ttlMillis\\\":300000}'\"]}"
      },
      "targets": { "Instances": "chaos-runner" }
    }
  },
  "targets": {
    "chaos-runner": {
      "resourceType": "aws:ec2:instance",
      "resourceTags": { "Role": "chaos-runner" },
      "selectionMode": "ALL"
    }
  },
  "stopConditions": [
    { "source": "aws:cloudwatch:alarm", "value": "arn:aws:cloudwatch:us-east-2:111122223333:alarm:checkout-errors" }
  ],
  "roleArn": "arn:aws:iam::111122223333:role/fis-chaos-runner"
}
```

## Azure Chaos Studio

[Azure Chaos Studio](https://learn.microsoft.com/azure/chaos-studio/) tampoco tiene un fallo que envíe una petición
HTTP. Haz la llamada desde un paso alrededor del experimento: un runbook de Azure Automation, una Logic App o una tarea
de pipeline. El tiempo de vida cubre un runbook o un pipeline que nunca llega a su limpieza.

Un runbook de PowerShell de Azure Automation:

```powershell
Invoke-RestMethod -Method Put `
  -Uri "http://mock-server:1080/mockserver/serviceChaos" `
  -ContentType "application/json" `
  -Body '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
```

Un paso de pipeline, en Azure Pipelines o GitHub Actions:

```yaml
- script: |
    curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos \
      -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
  displayName: Break payments.svc for 5 minutes
```

## LitmusChaos

En [LitmusChaos](https://litmuschaos.io), las sondas pueden ejecutar todo el experimento: un `cmdProbe` en modo `SOT`
(inicio de la prueba) inyecta, un `httpProbe` en modo `Continuous` comprueba y un `cmdProbe` en modo `EOT` (fin de la
prueba) revierte. El tiempo de vida cubre un pod del experimento desalojado antes de su sonda `EOT`:

```yaml
probe:
  - name: break-payments
    type: cmdProbe
    mode: SOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\"host\":\"payments.svc\",\"chaos\":{\"errorStatus\":503,\"errorProbability\":0.3},\"ttlMillis\":300000}'"
      source:
        image: "curlimages/curl:8.11.1"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
  - name: checkout-health
    type: httpProbe
    mode: Continuous
    httpProbe/inputs:
      url: "http://checkout:8080/health"
      method:
        get:
          criteria: "=="
          responseCode: "200"
    runProperties:
      probeTimeout: 5s
      interval: 5s
  - name: heal-payments
    type: cmdProbe
    mode: EOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\"host\":\"payments.svc\",\"remove\":true}'"
      source:
        image: "curlimages/curl:8.11.1"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
```

## Desde un pipeline, cron o una prueba de carga

Como una sola llamada inyecta un fallo que se cura solo, no hace falta ninguna plataforma de caos: un trabajo de cron,
un pipeline de CI, el `setup()` de k6, un estado de AWS Step Functions o un arnés de pruebas de carga pueden llevar un
game day. Este hace fallar la mitad de los pagos durante diez minutos, cada uno con un segundo de retraso:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "payments.svc",
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.5,
    "latency": { "timeUnit": "MILLISECONDS", "value": 1000 }
  },
  "ttlMillis": 600000
}'
```

## Ver qué está activo

`GET /mockserver/serviceChaos` lista cada host con un perfil y cuánto tiempo le queda a cada uno:

```bash
curl -s http://localhost:1080/mockserver/serviceChaos
```

```text
{
  "services" : {
    "payments.svc" : {
      "errorProbability" : 0.5,
      "errorStatus" : 503,
      "latency" : {
        "timeUnit" : "MILLISECONDS",
        "value" : 1000
      }
    }
  },
  "ttlRemainingMillis" : {
    "payments.svc" : 599955
  }
}
```

Con `metricsEnabled=true`, el indicador (gauge) `mock_server_active_service_chaos` cuenta los perfiles activos según el
fallo que inyectan; su etiqueta `fault_type` es una de `error`, `latency`, `drop`, `slow`, `truncate`, `malformed`,
`quota` y `graphql`. Un perfil con un error y una latencia cuenta en dos series. Cada serie vuelve a 0 cuando los
perfiles se eliminan o expiran, así que `sum(mock_server_active_service_chaos) > 0` sirve de alerta para un experimento
que sigue en marcha. La pestaña Chaos del [panel](../../../guide/dashboard.md) muestra los mismos perfiles y permite registrarlos y
eliminarlos a mano.

Limpia después del último ejemplo:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## Referencia

`PUT /mockserver/serviceChaos` acepta uno de estos cuerpos:

| Cuerpo | Efecto | Respuesta |
| --- | --- | --- |
| `{ "host": "…", "chaos": { … }, "ttlMillis": n }` | registra el perfil del host, sustituyendo el que tuviera; `ttlMillis` es opcional | `{ "status": "registered", "host": "…", "ttlMillis": n }` |
| `{ "host": "…", "remove": true }` | elimina el perfil del host | `{ "status": "removed", "host": "…" }` |
| `{ "clear": true }` | elimina todos los perfiles | `{ "status": "cleared" }` |

`GET /mockserver/serviceChaos` responde `services`, el perfil de cada host, y `ttlRemainingMillis`, el tiempo de vida que
le queda a cada host. Un reinicio del servidor (`PUT /mockserver/reset`) elimina todos los perfiles. Los campos de un
perfil, y cómo se aplica el caos de ámbito de servicio a las peticiones, están en [Pruebas de caos](chaos-testing.md).
