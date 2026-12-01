//! `ExtensionLifecycleTest.shouldNotLetAConfigurationPutChangeTheExtensions`: upstream's test starts its server with
//! an extension that is a Java class of the test itself, which a server process outside the test's JVM cannot load
//! (mock-server resolves extension names through its callback providers, and they export none). What the server
//! itself must do is port here: a `PUT /mockserver/configuration` naming other extensions, or turning scanning on,
//! is answered 200, changes neither setting, and logs one WARN for each.

use crate::common;

#[tokio::test(flavor = "multi_thread")]
async fn should_not_let_a_configuration_put_change_the_extensions() {
    let server = common::start(&[]).await;
    let put = common::send(server.port, "PUT", "/mockserver/configuration", r#"{"extensions":"com.example.Injected","extensionScanning":true}"#).await;
    assert_eq!(put.status, 200, "{}", put.body);

    let get = common::send(server.port, "GET", "/mockserver/configuration", "").await;
    assert_eq!(get.status, 200, "{}", get.body);
    assert!(get.body.contains(r#""extensions" : """#), "{}", get.body);
    assert!(get.body.contains(r#""extensionScanning" : false"#), "{}", get.body);
    assert!(!get.body.contains("com.example.Injected"), "{}", get.body);

    let logs = common::logs(server.port).await;
    assert!(logs.contains("extensions is fixed at startup and cannot be changed on a running server"), "{logs}");
    assert!(logs.contains("extensionScanning is fixed at startup and cannot be changed on a running server"), "{logs}");
    server.server.shutdown().await;
}
