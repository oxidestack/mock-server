# Dashboard privacy

The dashboard at `/mockserver/dashboard` has an analytics module that can send anonymous usage events to a PostHog
instance. As shipped, it sends nothing: the binary, the image and the Helm chart set no analytics endpoint and no key,
and the project has no analytics account. This page says what the module would send if you gave it an endpoint and key
of your own, when it would send, and every way to keep it off.

## When anything is sent

```mermaid
flowchart TD
    accTitle: The checks the dashboard makes before it sends any usage event
    A["Dashboard page loads"] --> B{"dashboardAnalyticsEnabled true?"}
    B -- no --> X["Module never loads: nothing sent, no note"]
    B -- yes --> C{"Endpoint and key both set?"}
    C -- no --> X
    C -- yes --> D{"Do Not Track, Global Privacy Control, or opted out in this browser?"}
    D -- yes --> X
    D -- no --> E{"Offline, automated browser, or IDE suppressing telemetry?"}
    E -- yes --> X
    E -- no --> S["Note shown once; events sent"]
```

Events go out only when all of these hold:

- [`dashboardAnalyticsEnabled`](configuration.md#dashboard-analytics-enabled) is `true`, its default;
- [`dashboardAnalyticsEndpoint`](configuration.md#dashboard-analytics-endpoint) and
  [`dashboardAnalyticsKey`](configuration.md#dashboard-analytics-key) are both set, which nothing shipped does;
- the browser sends neither Do Not Track nor Global Privacy Control, and has not opted out;
- the browser is online, is not driven by automation (`navigator.webdriver`), and is not in an IDE that has turned
  telemetry off.

Otherwise the module sends nothing and shows nothing. When it does run, it measures only how the dashboard itself is
used in your browser, never the traffic the server mocks or proxies, and the first time it is active it shows a
one-line note with an **Opt out** button.

The label [`dashboardAnalyticsDistribution`](configuration.md#dashboard-analytics-distribution) says which build sent an
event: the image sets `docker-standard` (`docker-clustered` for its clustered build), the chart `helm`, and the plain
binary leaves it empty. The label alone never turns analytics on.

## What would be sent

Four kinds of event, each carrying only values from a fixed list:

| Event | Sent | Carries |
| --- | --- | --- |
| `app_open` | once per page load, after every check above passes | the dashboard version; the surface (`browser` or `ide-embedded`); the theme (`light`, `dark`, `system`); the distribution label (`docker-standard`, `docker-graaljs`, `docker-clustered`, `docker-http3`, `helm`, `binary` or `unknown`) |
| `view_change` | each time you change tab | the tab's name, such as `traffic`, `composer` or `chaos` |
| `feature_used` | when you use a feature | its name from a fixed list (`expectation_created`, `chaos_started`, `load_run_started`, …), and sometimes a mode, `quick` or `advanced` |
| `error_shown` | when the dashboard shows you an error | a category: `load_failed`, `save_failed`, `connection_failed`, `validation_failed` or `unknown`, never the message |

## What is never sent

The module's functions take only values from those fixed lists; none takes free text, so none of this can reach the
analytics backend:

- URLs, paths, query strings or host names of requests;
- request or response headers, credentials such as `Authorization` and `Cookie` among them;
- request or response bodies;
- expectations, mock configuration or scenario state;
- ports, IP addresses or file paths;
- error messages or stack traces;
- anything from the traffic passing through the server.

## No cookies, no identifier

The module starts PostHog with `persistence: 'memory'`:

- it sets no cookie;
- it writes no tracking identifier to `localStorage` or `sessionStorage`;
- each page load stands alone, with nothing to tie visits together;
- autocapture and session recording are off.

## Turn it off

With the shipped defaults there is nothing to turn off. If you have set an endpoint and key, three switches stop it,
each on its own.

### For everyone, at the server

Set [`dashboardAnalyticsEnabled`](configuration.md#dashboard-analytics-enabled) to `false`: the module never loads and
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
