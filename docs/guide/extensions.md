# Extending the server

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/extensions.md) · [中文](../i18n/zh/guide/extensions.md) · [Español](../i18n/es/guide/extensions.md)
<!-- languages:end -->

Some test set-ups need behaviour that no expectation describes: code that computes a response, rules applied to all
traffic, operations of your own. This page lists what mock-server loads to extend it, and what to use for each kind of
extension a JVM-based server would take as a Java class on its class path. mock-server runs no Java, so it loads no
Java class.

```mermaid
flowchart TD
    accTitle: What mock-server loads to extend it
    S[mock-server starts] --> P[callbackPlugins: .wasm, .so, .dylib, .dll files]
    S --> I[initializationJsonPath, initializationClass from a plugin]
    S --> X{extensions names a class?}
    X -->|yes| F[start-up fails: the class is not found]
    X -->|no| R[server runs]
    R --> W[WASM rules, uploaded at runtime]
```

## What the server loads

| To | Load | Page |
| --- | --- | --- |
| compute a response, or the request to forward, in code | a **callback plugin**: a WASM module or a native library that exports callback classes, named in `callbackPlugins` | [Callback plugins](../callback-plugins.md) |
| decide in code whether a request matches, or change a matched response | a **WASM rule**, uploaded over the REST API | [WASM rules](wasm-rules.md) |
| create expectations when the server starts | a JSON file, an OpenAPI specification, or an initializer class exported by a callback plugin | [Initializing expectations](initializing-expectations.md) |

Plugins are read once, when the server starts: `callbackPlugins` (`MOCKSERVER_CALLBACK_PLUGINS`) lists files and
directories, separated by `:`. The image sets it to `/libs:/extensions`, so a plugin mounted into either directory is
loaded. The image is static and cannot load native plugins (`.so`, `.dylib`, `.dll`); WASM plugins work in it, and the
binary loads both.

## What happens to Java extensions

A configuration that names Java extensions is treated this way:

- **`extensions`** lists extension classes. A name is looked up among the extensions callback plugins export; no plugin
  exports one, so the first name stops the start-up, and the process exits with status `1`:

  ```text
  org.mockserver.extension.ExtensionException: extension class com.example.AuditExtension could not be loaded, check it is on the classpath: java.lang.ClassNotFoundException: com.example.AuditExtension
  ```

  Remove the property, and replace the extension as the sections below say.
- **`extensionScanning`** looks for extensions among those the plugins export, finds none, and the server starts as it
  would without it.
- **A JAR** in a plugin directory, `/extensions` among them, is named on stderr and skipped:

  ```text
  ignoring Java archive /extensions/audit.jar: mock-server does not load Java classes; callback plugins are .wasm, .so, .dylib or .dll files (docs/callback-plugins.md)
  ```

- The properties that tune extensions (`extensionStartTimeoutMillis`, `extensionAdminMaxInFlight`,
  `extensionAdminTimeoutMillis`, `extensionHelperMaxInFlight`, `extensionHelperTimeoutMillis`,
  `extensionDataPlaneMaxInFlight`, `extensionDataPlaneTimeoutMillis`, `extensionListenerQueueSize`,
  `extensionListenerMaxBytes`) are accepted and change nothing.

[Divergences](../divergences.md) has the row "Where extension classes come from".

## Replacing an extension

Each kind of Java extension, and what does its job on this server.

### Seeding expectations

An extension that creates expectations at start-up becomes an initializer: a JSON file of expectations
(`initializationJsonPath`, which also takes glob patterns and can be watched for changes), an OpenAPI specification
(`initializationOpenAPIPath`), or an initializer class that a callback plugin exports, named in `initializationClass`.
[Initializing expectations](initializing-expectations.md) has each one.

### Serving your own control-plane routes

There are no routes of your own under `/mockserver/extensions/`. A request to such a path is an ordinary request,
matched against expectations like any other. For an operation your tests call, such as reloading test data, create an
expectation on a path of your own that answers with a [callback](../callback-plugins.md), or keep the data in the
[CRUD data store](crud-data-store.md), which has its own REST endpoints.

### Listening to what the server does

To follow the requests the server answers and the expectations it adds and removes:

- retrieve the recorded requests, the request-and-response pairs or the log while a test runs
  ([Verification](verification.md), [API reference](api.md));
- export metrics to Prometheus and traces to an OpenTelemetry collector ([Observability](observability.md));
- send a webhook from the expectation itself, after it answers
  ([Before and after actions](before-and-after-actions.md));
- watch the [dashboard](dashboard.md).

### Template helpers

Response and forward templates have no `ext.<name>` helpers. Use the helpers built into the template engines
([Response templates](response-templates.md)), or, for logic they cannot express, a callback class from a
[callback plugin](../callback-plugins.md) in place of the template.

### Filtering every request and transforming every response

There is no hook that every request or response passes through. For the usual jobs of one:

| Job | On this server |
| --- | --- |
| refuse requests without credentials on every mocked endpoint | `dataPlaneAuthenticationRequired` ([Configuration](configuration.md)) |
| add a header to every response | `defaultResponseHeaders` ([Configuration](configuration.md)) |
| decide in code which requests an expectation answers | a [WASM rule](wasm-rules.md) in the expectation's matcher |
| change a response | `shape_response` in a [WASM rule](wasm-rules.md#change-the-response), a [response template](response-templates.md), or a forward callback for forwarded responses |
