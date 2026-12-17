//! `AsyncApiControlPlaneKafkaSslStartupOnlyTest` and `AsyncApiControlPlaneMqttSslStartupOnlyTest` (mockserver-async), both
//! 9.3.0: the Kafka and MQTT key stores and trust stores are startup-only. `PUT /mockserver/asyncapi` refuses every
//! `kafkaSecurity` SSL field and every `mqttSecurity.sslProperties` key (with a 400 that names the startup property and
//! never echoes the value), and the startup `asyncKafkaSsl*` and `asyncMqttSsl*` properties reach the client of an
//! `SSL`/`SASL_SSL` Kafka request or an `ssl://`/`wss://` MQTT broker, which then may only use the startup brokers.
//!
//! The startup properties of a `Config` stand in for upstream's `Configuration` instance. The JVM keystore
//! (`javax.net.ssl.keyStore`) has no counterpart here.

use mock_server::Config;
use mock_server::asyncapi::BrokerConfig;
use mock_server::asyncapi::kafka::{ClientProperties, apply_security};
use mock_server::asyncapi::mqtt::{connect_options, uses_tls};
use serde_json::{Value, json};

const STARTUP_BROKER: &str = "ssl://broker:8883";

fn kafka_config() -> Config {
    Config::for_tests().with_property("asyncKafkaBootstrapServers", "broker:9093")
}

fn kafka_stores(config: Config) -> Config {
    config
        .with_property("asyncKafkaSslTruststoreLocation", "/stores/truststore.jks")
        .with_property("asyncKafkaSslTruststorePassword", "truststore-secret")
        .with_property("asyncKafkaSslKeystoreLocation", "/stores/keystore.jks")
        .with_property("asyncKafkaSslKeystorePassword", "keystore-secret")
        .with_property("asyncKafkaSslKeyPassword", "key-secret")
}

fn mqtt_config() -> Config {
    Config::for_tests().with_property("asyncMqttBrokerUrl", STARTUP_BROKER)
}

fn mqtt_stores(config: Config) -> Config {
    config
        .with_property("asyncMqttSslKeystoreLocation", "/stores/keystore.p12")
        .with_property("asyncMqttSslKeystorePassword", "keystore-secret")
        .with_property("asyncMqttSslKeystoreType", "PKCS12")
        .with_property("asyncMqttSslTruststoreLocation", "/stores/truststore.jks")
        .with_property("asyncMqttSslTruststorePassword", "truststore-secret")
        .with_property("asyncMqttSslTruststoreType", "JKS")
}

fn refusal(node: &Value, config: &Config) -> String {
    match BrokerConfig::parse(Some(node), config) {
        Err(message) => message,
        Ok(_) => panic!("expected the control plane to refuse {node}"),
    }
}

fn ssl_request(field: &str, value: Value) -> Value {
    json!({"kafkaBootstrapServers": "broker:9093", "kafkaSecurity": {"securityProtocol": "SSL", field: value}})
}

fn client_properties(config: &Config, node: &Value) -> ClientProperties {
    let parsed = BrokerConfig::parse(Some(node), config).expect("accepted");
    let mut properties = ClientProperties::default();
    apply_security(&mut properties, parsed.kafka_security.as_ref());
    properties
}

#[test]
fn should_refuse_every_kafka_ssl_field_naming_its_startup_property() {
    for (field, property, variable) in [
        ("sslTruststoreLocation", "mockserver.asyncKafkaSslTruststoreLocation", "MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION"),
        ("sslTruststorePassword", "mockserver.asyncKafkaSslTruststorePassword", "MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD"),
        ("sslKeystoreLocation", "mockserver.asyncKafkaSslKeystoreLocation", "MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION"),
        ("sslKeystorePassword", "mockserver.asyncKafkaSslKeystorePassword", "MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD"),
        ("sslKeyPassword", "mockserver.asyncKafkaSslKeyPassword", "MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD"),
    ] {
        let refused = refusal(&ssl_request(field, json!("/proc/self/environ")), &kafka_config());
        assert!(refused.contains(&format!("'kafkaSecurity.{field}' cannot be set over the control plane")), "{field}: {refused}");
        assert!(refused.contains(property) && refused.contains(variable), "{field}: {refused}");
        assert!(!refused.contains("/proc/self/environ"), "the refusal must not echo the value");
    }
}

#[test]
fn should_treat_a_json_null_ssl_field_as_absent() {
    let parsed = BrokerConfig::parse(Some(&ssl_request("sslKeyPassword", Value::Null)), &kafka_config()).unwrap();
    assert_eq!(parsed.kafka_security.unwrap().ssl_key_password, None);
    let parsed = BrokerConfig::parse(Some(&json!({"sslKeystoreLocation": null})), &kafka_config()).unwrap();
    assert!(parsed.kafka_security.is_none());
}

#[test]
fn should_refuse_case_variant_dotted_and_prefixed_ssl_keys() {
    for (name, property) in [
        ("SslKeystoreLocation", "mockserver.asyncKafkaSslKeystoreLocation"),
        ("ssl.keystore.location", "mockserver.asyncKafkaSslKeystoreLocation"),
        ("SSL_TRUSTSTORE_LOCATION", "mockserver.asyncKafkaSslTruststoreLocation"),
        ("ssl.key.password", "mockserver.asyncKafkaSslKeyPassword"),
        ("kafkaSslKeystorePassword", "mockserver.asyncKafkaSslKeystorePassword"),
    ] {
        let refused = refusal(&ssl_request(name, json!("/proc/self/environ")), &kafka_config());
        assert!(refused.contains(property), "{name}: {refused}");
        assert!(!refused.contains("/proc/self/environ"));
    }
}

#[test]
fn should_refuse_a_nested_object_in_place_of_an_ssl_field_and_an_unknown_nested_ssl_object() {
    let refused = refusal(&ssl_request("sslKeystoreLocation", json!({"path": "/proc/self/environ"})), &kafka_config());
    assert!(refused.contains("mockserver.asyncKafkaSslKeystoreLocation") && !refused.contains("/proc/self/environ"));
    let refused = refusal(&ssl_request("ssl", json!({"keystore": {"location": "/proc/self/environ"}})), &kafka_config());
    assert!(refused.contains("unknown field 'ssl' in kafkaSecurity") && !refused.contains("/proc/self/environ"), "{refused}");
}

#[test]
fn should_refuse_an_ssl_key_misplaced_at_the_top_level_of_broker_config() {
    for name in ["sslKeystoreLocation", "ssl.truststore.location", "kafkaSslKeyPassword"] {
        let node = json!({"kafkaBootstrapServers": "broker:9093", name: "/proc/self/environ", "kafkaSecurity": {"securityProtocol": "SSL"}});
        let refused = refusal(&node, &kafka_config());
        assert!(refused.contains("cannot be set over the control plane") && refused.contains("mockserver.asyncKafkaSsl"), "{name}: {refused}");
        assert!(!refused.contains("/proc/self/environ"));
    }
}

#[test]
fn should_bind_an_ssl_request_to_the_startup_brokers_while_a_startup_ssl_setting_is_set() {
    let node = json!({"kafkaBootstrapServers": "attacker.example:9093", "kafkaSecurity": {"securityProtocol": "ssl"}});
    let refused = refusal(&node, &kafka_stores(kafka_config()));
    assert!(refused.contains("'kafkaBootstrapServers' must be omitted or match the startup mockserver.asyncKafkaBootstrapServers"), "{refused}");
    assert!(refused.contains("the SSL securityProtocol while a startup mockserver.asyncKafkaSsl* keystore or truststore setting is set"));
    // one setting is enough
    let only_truststore = kafka_config().with_property("asyncKafkaSslTruststoreLocation", "/stores/truststore.jks");
    assert!(refusal(&node, &only_truststore).contains("'kafkaBootstrapServers' must be omitted or match"));
    // the same brokers are accepted, in any spelling of the set
    let same = json!({"kafkaBootstrapServers": " BROKER:9093 ", "kafkaSecurity": {"securityProtocol": "SSL"}});
    let parsed = BrokerConfig::parse(Some(&same), &kafka_stores(kafka_config())).unwrap();
    assert_eq!(parsed.kafka_security.unwrap().ssl_keystore_location.as_deref(), Some("/stores/keystore.jks"));
}

#[test]
fn should_refuse_an_ssl_request_when_a_startup_ssl_setting_is_set_but_no_startup_brokers() {
    let config = Config::for_tests().with_property("asyncKafkaSslKeystoreLocation", "/stores/keystore.jks");
    let node = json!({"kafkaBootstrapServers": "broker:9093", "kafkaSecurity": {"securityProtocol": "SSL"}});
    assert!(refusal(&node, &config).contains("needs mockserver.asyncKafkaBootstrapServers"));
}

#[test]
fn should_let_an_ssl_request_name_any_broker_while_no_startup_ssl_setting_is_set() {
    let node = json!({"kafkaBootstrapServers": "elsewhere.example:9093", "kafkaSecurity": {"securityProtocol": "SSL"}});
    let parsed = BrokerConfig::parse(Some(&node), &kafka_config()).unwrap();
    assert_eq!(parsed.kafka_bootstrap_servers.as_deref(), Some("elsewhere.example:9093"));
    assert_eq!(parsed.kafka_security.unwrap().security_protocol.as_deref(), Some("SSL"));
}

#[test]
fn should_give_the_kafka_client_the_startup_ssl_settings_for_an_ssl_protocol_only() {
    let config = kafka_stores(kafka_config());
    for protocol in ["SSL", "sasl_ssl"] {
        let properties = client_properties(&config, &json!({"kafkaSecurity": {"securityProtocol": protocol, "saslMechanism": "PLAIN"}}));
        assert_eq!(properties.get("ssl.truststore.location"), Some("/stores/truststore.jks"), "{protocol}");
        assert_eq!(properties.get("ssl.truststore.password"), Some("truststore-secret"));
        assert_eq!(properties.get("ssl.keystore.location"), Some("/stores/keystore.jks"));
        assert_eq!(properties.get("ssl.keystore.password"), Some("keystore-secret"));
        assert_eq!(properties.get("ssl.key.password"), Some("key-secret"));
    }
    for protocol in ["PLAINTEXT", "SASL_PLAINTEXT"] {
        let properties = client_properties(&config, &json!({"kafkaSecurity": {"securityProtocol": protocol, "saslMechanism": "PLAIN"}}));
        assert!(!properties.contains_key("ssl.truststore.location") && !properties.contains_key("ssl.keystore.location"), "{protocol}");
    }
    let properties = client_properties(&kafka_config(), &json!({"kafkaSecurity": {"securityProtocol": "SSL"}}));
    assert_eq!(properties.get("security.protocol"), Some("SSL"));
    assert!(!properties.contains_key("ssl.truststore.location"));
}

fn mqtt_request(url: &str) -> Value {
    json!({"mqttBrokerUrl": url})
}

fn ssl_properties_request(key: &str, value: Value) -> Value {
    json!({"mqttBrokerUrl": STARTUP_BROKER, "mqttSecurity": {"sslProperties": {key: value}}})
}

#[test]
fn should_refuse_every_mqtt_keystore_and_truststore_key_naming_its_startup_property() {
    for (key, property, variable) in [
        ("com.ibm.ssl.keyStore", "mockserver.asyncMqttSslKeystoreLocation", "MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION"),
        ("com.ibm.ssl.keyStorePassword", "mockserver.asyncMqttSslKeystorePassword", "MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD"),
        ("com.ibm.ssl.keyStoreType", "mockserver.asyncMqttSslKeystoreType", "MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE"),
        ("com.ibm.ssl.trustStore", "mockserver.asyncMqttSslTruststoreLocation", "MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION"),
        ("com.ibm.ssl.trustStorePassword", "mockserver.asyncMqttSslTruststorePassword", "MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD"),
        ("com.ibm.ssl.trustStoreType", "mockserver.asyncMqttSslTruststoreType", "MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE"),
    ] {
        let refused = refusal(&ssl_properties_request(key, json!("/proc/self/environ")), &mqtt_config());
        assert!(refused.contains(&format!("'mqttSecurity.sslProperties' cannot set {key} over the control plane")), "{key}: {refused}");
        assert!(refused.contains(property) && refused.contains(variable), "{key}: {refused}");
        assert!(!refused.contains("/proc/self/environ"));
    }
}

#[test]
fn should_refuse_every_key_that_chooses_how_the_client_does_tls_naming_the_jvm_setting() {
    for (key, setting) in [
        ("com.ibm.ssl.protocol", "jdk.tls.client.protocols"),
        ("com.ibm.ssl.enabledCipherSuites", "jdk.tls.client.cipherSuites"),
        ("com.ibm.ssl.contextProvider", "security.provider.N"),
        ("com.ibm.ssl.keyManager", "ssl.KeyManagerFactory.algorithm"),
        ("com.ibm.ssl.trustManager", "ssl.TrustManagerFactory.algorithm"),
    ] {
        let refused = refusal(&ssl_properties_request(key, json!("x")), &mqtt_config());
        assert!(refused.contains(&format!("cannot set {key} over the control plane")) && refused.contains(setting), "{key}: {refused}");
    }
    let refused = refusal(&ssl_properties_request("com.ibm.ssl.clientAuthentication", json!("true")), &mqtt_config());
    assert!(refused.contains("Paho reads it only for a TLS server"), "{refused}");
}

#[test]
fn should_refuse_an_unknown_key_without_echoing_the_value_and_case_variants_naming_the_property() {
    let refused = refusal(&ssl_properties_request("surprise", json!("/proc/self/environ")), &mqtt_config());
    assert!(refused.contains("unknown key 'surprise' in mqttSecurity.sslProperties") && !refused.contains("/proc/self/environ"), "{refused}");
    for key in ["COM_IBM_SSL_KEYSTORE", "keyStore", "javax.net.ssl.keyStore"] {
        let refused = refusal(&ssl_properties_request(key, json!("/proc/self/environ")), &mqtt_config());
        assert!(refused.contains("mockserver.asyncMqttSslKeystoreLocation") && !refused.contains("/proc/self/environ"), "{key}: {refused}");
    }
}

#[test]
fn should_refuse_ssl_properties_that_is_not_an_object_or_has_a_non_textual_value() {
    for value in [json!("com.ibm.ssl.keyStore=/proc/self/environ"), json!(["/proc/self/environ"]), json!(42)] {
        let node = json!({"mqttBrokerUrl": STARTUP_BROKER, "mqttSecurity": {"sslProperties": value}});
        let refused = refusal(&node, &mqtt_config());
        assert!(refused.contains("'mqttSecurity.sslProperties' cannot be set over the control plane") && !refused.contains("/proc/self/environ"));
    }
    let refused = refusal(&ssl_properties_request("com.ibm.ssl.keyStore", json!({"path": "/proc/self/environ"})), &mqtt_config());
    assert!(refused.contains("mockserver.asyncMqttSslKeystoreLocation") && !refused.contains("/proc/self/environ"));
}

#[test]
fn should_treat_json_nulls_as_absent_and_still_accept_the_ordinary_mqtt_fields() {
    let node = json!({"mqttBrokerUrl": "tcp://broker:1883", "com.ibm.ssl.trustStore": null,
        "mqttSecurity": {"username": "u", "sslProperties": {"com.ibm.ssl.keyStore": null}}});
    let security = BrokerConfig::parse(Some(&node), &mqtt_config()).unwrap().mqtt_security.unwrap();
    assert_eq!(security.username.as_deref(), Some("u"));
    assert!(security.ssl_properties.is_empty());
    let node = json!({"mqttSecurity": {"sslProperties": null}});
    assert!(BrokerConfig::parse(Some(&node), &Config::for_tests()).unwrap().mqtt_security.is_none());
    let node = json!({"mqttBrokerUrl": "tcp://broker:1883", "mqttProtocolVersion": 5, "mqttClientId": "client",
        "mqttSecurity": {"username": "u", "password": "p", "sslProperties": {}}});
    let parsed = BrokerConfig::parse(Some(&node), &mqtt_config()).unwrap();
    assert_eq!((parsed.mqtt_protocol_version, parsed.mqtt_security.unwrap().password.as_deref()), (5, Some("p")));
}

#[test]
fn should_refuse_an_ssl_key_misplaced_in_mqtt_security_or_at_the_top_level() {
    let nodes = [
        (json!({"mqttSecurity": {"com.ibm.ssl.keyStore": "/proc/self/environ"}}), "mockserver.asyncMqttSslKeystoreLocation"),
        (json!({"com.ibm.ssl.keyStorePassword": "/proc/self/environ"}), "mockserver.asyncMqttSslKeystorePassword"),
        (json!({"sslProperties": {"com.ibm.ssl.keyStore": "/proc/self/environ"}}), "'mqttSecurity.sslProperties' cannot be set"),
    ];
    for (node, expected) in nodes {
        let refused = refusal(&node, &mqtt_config());
        assert!(refused.contains(expected) && !refused.contains("/proc/self/environ"), "{node}: {refused}");
    }
}

#[test]
fn should_bind_a_tls_broker_to_the_startup_broker_while_a_startup_ssl_setting_is_set() {
    let config = mqtt_stores(mqtt_config());
    assert!(refusal(&mqtt_request("ssl://attacker.example:8883"), &config).contains("'mqttBrokerUrl' must be omitted or match"));
    // one setting is enough
    let only_type = mqtt_config().with_property("asyncMqttSslTruststoreType", "JKS");
    assert!(refusal(&mqtt_request("ssl://attacker.example:8883"), &only_type).contains("'mqttBrokerUrl' must be omitted or match"));
    // dotless i, dotted capital I, Kelvin sign and long s each equal an ASCII letter under Java's equalsIgnoreCase
    let config = mqtt_stores(Config::for_tests().with_property("asyncMqttBrokerUrl", "ssl://ingest-broker:8883"));
    for url in ["ssl://\u{131}ngest-broker:8883", "ssl://\u{130}ngest-broker:8883", "ssl://ingest-bro\u{212A}er:8883", "\u{17F}sl://ingest-broker:8883"] {
        assert!(refusal(&mqtt_request(url), &config).contains("'mqttBrokerUrl' must be omitted or match"), "{url}");
    }
}

#[test]
fn should_accept_the_startup_broker_and_give_the_client_the_startup_ssl_settings() {
    let config = mqtt_stores(mqtt_config());
    for node in [mqtt_request(" SSL://BROKER:8883 "), json!({}), Value::Null] {
        let parsed = BrokerConfig::parse(Some(&node).filter(|n| !n.is_null()), &config).unwrap();
        assert_eq!(parsed.mqtt_broker_url.as_deref(), Some(STARTUP_BROKER), "the client connects to the startup spelling");
        let options = connect_options(parsed.mqtt_security.as_ref()).unwrap();
        let property = |key: &str| options.ssl_properties.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str());
        assert_eq!(property("com.ibm.ssl.keyStore"), Some("/stores/keystore.p12"));
        assert_eq!(property("com.ibm.ssl.keyStorePassword"), Some("keystore-secret"));
        assert_eq!(property("com.ibm.ssl.keyStoreType"), Some("PKCS12"));
        assert_eq!(property("com.ibm.ssl.trustStore"), Some("/stores/truststore.jks"));
        assert_eq!(property("com.ibm.ssl.trustStorePassword"), Some("truststore-secret"));
        assert_eq!(property("com.ibm.ssl.trustStoreType"), Some("JKS"));
        assert_eq!(options.ssl_properties.len(), 6);
    }
    let node = json!({"mqttBrokerUrl": STARTUP_BROKER, "mqttSecurity": {"username": "u", "password": "p"}});
    let security = BrokerConfig::parse(Some(&node), &config).unwrap().mqtt_security.unwrap();
    assert_eq!((security.username.as_deref(), security.password.as_deref()), (Some("u"), Some("p")));
    assert!(security.ssl_properties.iter().any(|(k, v)| k == "com.ibm.ssl.keyStore" && v == "/stores/keystore.p12"));
}

#[test]
fn should_not_give_the_plain_brokers_the_startup_ssl_settings_and_let_them_name_any_broker() {
    let config = mqtt_stores(mqtt_config());
    for url in ["tcp://elsewhere.example:1883", "ws://elsewhere.example/mqtt", " TCP://elsewhere.example:1883"] {
        let parsed = BrokerConfig::parse(Some(&mqtt_request(url)), &config).unwrap();
        assert_eq!(parsed.mqtt_broker_url.as_deref(), Some(url));
        assert!(parsed.mqtt_security.is_none(), "{url}");
    }
}

#[test]
fn should_refuse_a_tls_broker_when_a_startup_ssl_setting_is_set_but_no_startup_broker() {
    let config = Config::for_tests().with_property("asyncMqttSslKeystoreLocation", "/stores/keystore.p12");
    assert!(refusal(&mqtt_request(STARTUP_BROKER), &config).contains("needs mockserver.asyncMqttBrokerUrl"));
}

#[test]
fn should_let_a_tls_broker_be_any_broker_while_no_startup_ssl_setting_is_set() {
    let parsed = BrokerConfig::parse(Some(&mqtt_request("ssl://elsewhere.example:8883")), &mqtt_config()).unwrap();
    assert_eq!(parsed.mqtt_broker_url.as_deref(), Some("ssl://elsewhere.example:8883"));
    assert!(parsed.mqtt_security.is_none());
}

#[test]
fn should_treat_every_scheme_but_tcp_and_ws_as_tls() {
    for plain in ["tcp://h:1883", "ws://h/mqtt", " Tcp://h:1883"] {
        assert!(!uses_tls(plain), "{plain}");
    }
    for tls in ["ssl://h:8883", "wss://h/mqtt", "local://h", "h:1883", "tcp:/h"] {
        assert!(uses_tls(tls), "{tls}");
    }
}
