# Privacidad del panel

<!-- languages:begin -->
[English](../../../guide/dashboard-privacy.md) · [Русский](../../ru/guide/dashboard-privacy.md) · [中文](../../zh/guide/dashboard-privacy.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/dashboard-privacy.md: 0681a6507852 -->

El panel en `/mockserver/dashboard` tiene un módulo de analítica que puede enviar eventos de uso anónimos a un punto de
captura compatible con PostHog. Tal como se distribuye, no envía nada: el binario, la imagen y el chart de Helm no fijan
ningún punto de analítica ni ninguna clave, y el proyecto no tiene cuenta de analítica. Esta página explica qué enviaría
el módulo si le dieras un punto y una clave propios, cuándo lo haría y todas las formas de mantenerlo apagado.

## Cuándo se envía algo

```mermaid
flowchart TD
    accTitle: Las comprobaciones que hace el panel antes de enviar cualquier evento de uso
    A["Se carga la página del panel"] --> B{"¿dashboardAnalyticsEnabled es true?"}
    B -- no --> X["No se envía nada, ni aviso"]
    B -- sí --> C{"¿Están fijados el punto y la clave?"}
    C -- no --> X
    C -- sí --> D{"¿Do Not Track, Global Privacy Control o rechazo en este navegador?"}
    D -- sí --> X
    D -- no --> E{"¿Sin conexión, o navegador automatizado?"}
    E -- sí --> X
    E -- no --> S["Aviso mostrado una vez; se envían eventos"]
```

Los eventos salen solo cuando se cumple todo lo siguiente:

- [`dashboardAnalyticsEnabled`](configuration.md) es `true`, su valor por defecto;
- [`dashboardAnalyticsEndpoint`](configuration.md) y
  [`dashboardAnalyticsKey`](configuration.md) están fijados los dos, algo que nada de lo distribuido hace;
- el navegador no envía ni Do Not Track ni Global Privacy Control, y no se ha optado por salir;
- el navegador está en línea y no lo maneja una automatización (`navigator.webdriver`).

En cualquier otro caso el panel no envía nada y no muestra nada. Cuando sí envía, mide solo qué vistas del panel se abren
en tu navegador, nunca el tráfico que el servidor simula o proxea, y la primera vez que está activo muestra un aviso con
un botón **Opt out** y un botón **Got it**.

## Qué se enviaría

Un solo tipo de evento, `view`, enviado una vez al cargar la página y otra vez cada vez que abres otra vista. Lleva un
único valor, el nombre de la vista, como `traffic`, `composer` o `chaos`, y un identificador aleatorio que dura lo que
esa carga de página, y nada más.

## Qué no se envía nunca

El evento lleva solo el nombre de una vista de una lista fija, nunca texto libre, así que nada de esto puede llegar al
backend de analítica:

- URL, rutas, cadenas de consulta o nombres de host de las peticiones;
- cabeceras de petición o respuesta, con credenciales como `Authorization` y `Cookie` entre ellas;
- cuerpos de petición o respuesta;
- expectativas, configuración de simulaciones o estado de escenarios;
- puertos, direcciones IP o rutas de archivos;
- mensajes de error o trazas de pila;
- cualquier cosa del tráfico que pasa por el servidor.

## Sin cookies, sin identificador

El módulo envía cada evento a la ruta de captura del punto con el `fetch` del navegador, sin credenciales:

- no establece ninguna cookie;
- no escribe ningún identificador de seguimiento en `localStorage` ni en `sessionStorage`: el identificador aleatorio
  vive en la memoria de la página, y cada carga de página es independiente, sin nada que enlace unas visitas con otras;
- no registra clics, ni texto escrito, ni sesiones.

## Cómo apagarlo

Con los valores por defecto distribuidos no hay nada que apagar. Si has fijado un punto y una clave, tres interruptores
lo detienen, cada uno por sí solo.

### Para todos, en el servidor

Pon [`dashboardAnalyticsEnabled`](configuration.md) en `false`: no se envía nada y el aviso nunca se muestra, sea lo que
sea lo demás que esté fijado.

```bash nocheck
MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED=false mock-server run -p 1080
```

Dejar vacío el punto o la clave tiene el mismo efecto. El punto solo se puede fijar antes de que arranque el servidor:
`PUT /mockserver/configuration` no puede cambiarlo, de modo que quien llame al plano de control no puede hacer que el
navegador de cada espectador envíe eventos a otro sitio.

### Para ti, desde el aviso

**Opt out** en el aviso del panel guarda tu elección en el `localStorage` del navegador bajo
`mockserver.analytics.optOut`, detiene al instante cualquier envío y mantiene el módulo apagado en cada carga de página
posterior en ese navegador.

### Para ti, en el navegador

Con **Do Not Track** (`navigator.doNotTrack === '1'`) o **Global Privacy Control**
(`navigator.globalPrivacyControl === true`) activados, el módulo no hace nada en esa carga de página: ni evento ni aviso.
