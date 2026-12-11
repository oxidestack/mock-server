# Dashboard privacy

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/dashboard-privacy.md) · [中文](../i18n/zh/guide/dashboard-privacy.md) · [Español](../i18n/es/guide/dashboard-privacy.md)
<!-- languages:end -->

The dashboard at `/mockserver/dashboard` has an analytics module that can send anonymous usage events to a
PostHog-compatible capture endpoint. As shipped, it sends nothing: the binary, the image and the Helm chart set no
analytics endpoint and no key, and the project has no analytics account. This page says what the module would send if you gave it an endpoint and key
of your own, when it would send, and every way to keep it off.

## When anything is sent

```mermaid
flowchart TD
    accTitle: The checks the dashboard makes before it sends any usage event
    A["Dashboard page loads"] --> B{"dashboardAnalyticsEnabled true?"}
    B -- no --> X["Nothing sent, no note"]
    B -- yes --> C{"Endpoint and key both set?"}
    C -- no --> X
    C -- yes --> D{"Do Not Track, Global Privacy Control, or opted out in this browser?"}
    D -- yes --> X
    D -- no --> E{"Offline, or an automated browser?"}
    E -- yes --> X
    E -- no --> S["Note shown once; events sent"]
```

Events go out only when all of these hold:

- [`dashboardAnalyticsEnabled`](configuration.md#dashboard-analytics-enabled) is `true`, its default;
- [`dashboardAnalyticsEndpoint`](configuration.md#dashboard-analytics-endpoint) and
  [`dashboardAnalyticsKey`](configuration.md#dashboard-analytics-key) are both set, which nothing shipped does;
- the browser sends neither Do Not Track nor Global Privacy Control, and has not opted out;
- the browser is online and is not driven by automation (`navigator.webdriver`).

Otherwise the dashboard sends nothing and shows nothing. When it does send, it measures only which views of the dashboard
are opened in your browser, never the traffic the server mocks or proxies, and the first time it is active it shows a
note with an **Opt out** button and a **Got it** button.

## What would be sent

One kind of event, `view`, sent once when the page loads and again each time you open another view. It carries one
value, the view's name, such as `traffic`, `composer` or `chaos`, and a random identifier that lasts for that page
load, and nothing else.

## What is never sent

The event carries only the name of a view from a fixed list, never free text, so none of this can reach the
analytics backend:

- URLs, paths, query strings or host names of requests;
- request or response headers, credentials such as `Authorization` and `Cookie` among them;
- request or response bodies;
- expectations, mock configuration or scenario state;
- ports, IP addresses or file paths;
- error messages or stack traces;
- anything from the traffic passing through the server.

## No cookies, no identifier

The module posts each event to the endpoint's capture path with the browser's `fetch`, without credentials:

- it sets no cookie;
- it writes no tracking identifier to `localStorage` or `sessionStorage`: the random identifier lives in the page's
  memory, and each page load stands alone, with nothing to tie visits together;
- it records no clicks, no text typed and no session.

## Turn it off

With the shipped defaults there is nothing to turn off. If you have set an endpoint and key, three switches stop it,
each on its own.

### For everyone, at the server

Set [`dashboardAnalyticsEnabled`](configuration.md#dashboard-analytics-enabled) to `false`: nothing is sent and
the note never shows, whatever else is set.

```bash nocheck
MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED=false mock-server run -p 1080
```

Leaving the endpoint or the key empty has the same effect. The endpoint can only be set before the server starts:
`PUT /mockserver/configuration` cannot change it, so a caller of the control plane cannot make every viewer's browser
send events somewhere else.

### For yourself, from the note

**Opt out** on the dashboard's note stores your choice in the browser's `localStorage` under
`mockserver.analytics.optOut`, stops anything being sent at once, and keeps the module off on every later page load in
that browser.

### For yourself, in the browser

With **Do Not Track** (`navigator.doNotTrack === '1'`) or **Global Privacy Control**
(`navigator.globalPrivacyControl === true`) on, the module does nothing for that page load: no event, no note.
