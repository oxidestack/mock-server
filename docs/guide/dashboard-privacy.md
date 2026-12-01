# Dashboard privacy

What the dashboard at `/mockserver/dashboard` can send as anonymous usage analytics, when it does, and how to turn it
off. The dashboard is MockServer's, served unchanged by this server, analytics module included; what differs is the
configuration this project's image and chart give it.

> [!WARNING]
> **Differs from MockServer.** MockServer's images, chart and binary bundles set an analytics endpoint and key in
> their environment, so their dashboard sends usage analytics to MockServer's account. This server's image and chart
> set both empty, so the dashboard sends nothing; the project never sends to MockServer's account and has no account
> of its own. You can set both, through the same two variables or properties, to send to an account of your own. See
> [`docs/divergences.md`](../divergences.md) ("Dashboard analytics endpoint and key in the image's environment").

## Why we collect this

MockServer collects a little anonymous usage data from its own distributions to learn which dashboard features people
use, which they never reach and where they hit errors, so its maintainers can spend their time where it helps most.
It is meant as a minimal measurement: anonymous, cookieless, carrying none of your mock or request data (see below).

This project collects nothing. Its image and chart set no endpoint and no key, so the dashboard's analytics module
stays inactive; the rest of this page describes what the module would do if you gave it an endpoint and key of your
own, and how to keep it off.

## When it's collected

The dashboard sends events only when every one of these holds; otherwise the analytics module does nothing, sends no
event and shows no note:

- `dashboardAnalyticsEnabled` is `true` (the default),
- `dashboardAnalyticsEndpoint` and `dashboardAnalyticsKey` are both set and not blank (both are empty by default, in
  the binary, the image and the chart alike),
- the browser sends neither Do Not Track nor Global Privacy Control, and you have not opted out in that browser,
- the browser is online and not driven by automation (`navigator.webdriver`), and an IDE embedding the dashboard has
  not suppressed telemetry.

The artefact sets only the label the `app_open` event carries (`dashboardAnalyticsDistribution`): this server's image
sets `docker-standard` (its `clustered` tags `docker-clustered`), the chart sets `helm`, and the plain binary leaves it
empty. The label never turns analytics on.

Even when it is active, it is measured purely from the **dashboard UI in your browser**: it has nothing to do with
the mock or proxy traffic flowing through the server, and it still respects every [opt-out signal](#how-to-disable)
(Do Not Track, Global Privacy Control, the dashboard **Opt out** button, or the operator master switch). A one-line
note appears in the dashboard the first time analytics becomes active, so you are always told it is on and can opt
out at any time.

## What is collected

When an operator enables analytics (by supplying a PostHog endpoint and key), the dashboard may send a small set of
coarse, anonymous usage events. No free-text values from your mocks, requests or environment are ever included.

The four event types are:

| Event | When sent | Properties carried |
| --- | --- | --- |
| `app_open` | Once per page load, after all activation gates pass | App version, surface (`browser` or `ide-embedded`), colour theme (`light` / `dark` / `system`), artefact distribution label (`docker-standard` / `docker-graaljs` / `docker-clustered` / `docker-http3` / `helm` / `binary` / `unknown`), set by the artefact, never by user input |
| `view_change` | Each time you switch dashboard tab | The tab name (for example `traffic`, `composer`, `chaos`) |
| `feature_used` | When you trigger a specific feature action | Feature name from a closed enumeration (for example `expectation_created`, `chaos_started`, `load_run_started`) and optionally a mode (`quick` or `advanced`) |
| `error_shown` | When the dashboard displays an error to you | A coarse category from a closed enumeration (`load_failed`, `save_failed`, `connection_failed`, `validation_failed`, `unknown`), never an error message or stack trace |

## What is never collected

The analytics module is **structurally** incapable of sending the following data. Every public function accepts only
values from a closed, whitelisted set: there is no code path that accepts a free-text string and forwards it to the
analytics backend.

- Request URLs, paths, query strings, or hostnames
- Request or response headers (including `Authorization`, `Cookie`, or any other credential)
- Request or response bodies
- Expectation JSON, mock configurations, or scenario state
- Server ports, IP addresses, or file paths
- Error messages or stack traces
- Any data from the mocked or proxied traffic passing through the server

## Cookieless and cross-site identifier free

Analytics is initialised with PostHog's `persistence: 'memory'` option. This means:

- No cookies are set.
- No persistent identifier is written to `localStorage` or `sessionStorage` for tracking purposes.
- Each page load is independent: there is no mechanism to correlate sessions or track an individual across visits.
- PostHog autocapture and session recording are both disabled.

## How to disable

There are three independent ways to disable analytics. With this server's defaults there is nothing to disable: no
endpoint and key are set, so the module never starts.

### 1. Operator: disable for the whole deployment

Set the `dashboardAnalyticsEnabled` configuration property to `false`. This is the authoritative master switch: when
it is off, the analytics module never loads and the consent note is never shown, regardless of any other setting.

```text
-Dmockserver.dashboardAnalyticsEnabled="false"
```

```text
MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED=false
```

Leaving `dashboardAnalyticsEndpoint` or `dashboardAnalyticsKey` empty, as this server's binary, image and chart do,
keeps analytics inactive too. The endpoint is a startup-only setting: a `PUT /mockserver/configuration` cannot set it,
so a caller of the control plane cannot make every viewer's browser send events elsewhere. The properties are listed
in [Configuration](configuration.md#dashboard-analytics-configuration).

### 2. Individual: opt out via the dashboard note

When analytics is active, a one-line disclosure note appears in the dashboard on first use. Clicking **Opt out**
records your choice in the browser's `localStorage` under the key `mockserver.analytics.optOut`, stops any in-flight
PostHog capture immediately, and prevents analytics from running on any subsequent page load in that browser.

### 3. Individual: browser Do Not Track or Global Privacy Control

If your browser has **Do Not Track** (`navigator.doNotTrack === '1'`) or **Global Privacy Control**
(`navigator.globalPrivacyControl === true`) enabled, the analytics module detects this during its activation check and
becomes a permanent no-op for that page load: no events are sent and no note is shown.

---

*Derived from MockServer's documentation, [Dashboard Privacy](https://www.mock-server.com/mock_server/dashboard_privacy.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
