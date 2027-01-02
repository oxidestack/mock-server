//! mock-server: a MockServer-compatible mock server.

// The Send/Sync proof of the connection future walks swagger-parser's recursive model types deeper than the default 128.
#![recursion_limit = "256"]

mod action;
pub mod blob;
mod blocking;
pub mod binary;
mod binary_framing;
mod boxed;
pub mod cli;
pub mod breakpoint;
mod callback;
mod canonical;
mod client;
pub mod cluster_fanin;
mod codegen;
mod config;
mod config_objects;
mod contract_test;
mod control;
mod expectation_filter;
mod cors_origin;
mod credential_redaction;
pub mod dashboard;
mod crud;
mod curl;
mod dataplane;
mod dns;
mod drift;
mod explain;
mod fix_suggest;
mod export;
mod extensions;
mod fdlibm;
pub mod foreign;
mod files;
mod file_path_guard;
mod forward;
mod forward_breaker;
mod forward_loop;
mod forward_credentials;
mod forward_target_policy;
pub mod proxy_protocol_sources;
mod generate_expectation;
mod grpc;
mod h2;
mod handler;
mod hpack;
mod http1;
mod http3;
mod huffman;
mod import;
mod inet_address;
#[doc(hidden)]
pub use inet_address::set_test_host;
mod init;
mod java_text;
mod java_uri;
mod jwks;
mod lint;
mod jnode;
mod jvm_properties;
pub mod json;
mod keys;
mod llm;
mod load;
mod log;
mod log_entry;
mod log_redaction;
/// `LoopbackShadowProbe` and `LifeCycle.BindVerifier`, public for the ports of their tests
/// (`tests/upstream/loopback_shadow_probe.rs`, `tests/upstream/lifecycle_bind_retry.rs`).
pub mod loopback_probe;
mod mcp;
pub mod matcher;
mod media_type;
mod memory_csv;
mod metrics;
pub mod migrate;
mod model;
mod namespace;
mod networknt;
mod oidc;
mod openapi;
mod shared_spec;
mod openapi_load_problems;
mod openapi_examples;
mod openapi_validation;
mod openapi_expectations;
mod overload;
mod grpc_plane;
mod graphql_schema;
mod pact;
pub mod protobuf;
mod persistence;
mod open_streams;
mod jackson_syntax;
mod property_file;
mod capture;
mod cassettes;
pub mod changes;
pub mod chaos;
pub mod class_callback;
mod class_path;
pub mod clock;
mod audit;
mod auth;
mod auth_basic;
mod random;
mod recorded;
mod remediation;
mod replay;
mod reply;
mod rewind;
mod rate_limit;
pub mod asyncapi;
mod saml;
pub mod scenario;
mod schema;
mod scim;
mod schema_files;
pub mod headers;
pub mod request;
mod proxied;
mod proxy_resolvers;
mod proxy_target;
mod tunnel_first_bytes;
mod inbound;
mod server;
mod side_actions;
mod ws_mock;
mod wsdl;
mod slo;
mod socks;
mod state;
mod static_files;
pub mod state_backend;
mod status;
mod store;
mod templates;
mod telemetry;
mod tls;
mod transport_headers;
mod udp_probe;
mod udp_start;
mod verify;
mod verify_summary;
mod wasm;
mod watched;
mod write_stall;
mod ws_relay;
mod xsd;

pub use config::{Config, ConfigError, ACTIVE_PROCESSOR_COUNT_ENV, CONTAINER_MEMORY_ENV, ORACLE_ACTIVE_PROCESSORS, ORACLE_CONTAINER_MEMORY_BYTES};
pub use config::jvm_policy;
/// `GrpcChaosProfile`, `GrpcChaosDecision` and `GrpcToHttpRequestHandler`'s chaos branch, for the ports of their
/// unit tests.
pub use chaos::grpc::{Fault as GrpcChaosFault, GrpcChaos, GrpcChaosProfile, GrpcFault};
/// `HttpForwardWithFallbackActionHandler.shouldFallback`, for the port of its unit test.
pub use forward::should_fallback;
/// `McpToolRegistry.isMutatingTool`, for the port of its unit test.
pub use mcp::tools::is_mutating as mcp_tool_is_mutating;
/// `AwsSigV4Signer`, for the port of its unit test.
pub use llm::sigv4 as aws_sigv4;
/// `SensitiveValueMatcher`, for the ports of its unit tests (`tests/upstream/log_redaction.rs`).
pub use log_redaction::SensitiveValues;
pub use control::{UPSTREAM_GIT_HASH, VERSION as MOCKSERVER_VERSION};
pub use server::{BindFailure, Server};
pub use udp_start::{UdpListener, UdpStartFailure};
/// `Ipv4UdpPortProbe.heldOnIpv4`, for the ports of `Http3ServerIpv4PortConflictTest` (`tests/upstream/udp_start_failure.rs`).
pub use udp_probe::held_on_ipv4 as udp_port_held_on_ipv4;
#[doc(hidden)]
pub use tls::ring_provider;
pub use telemetry::{Attribute as SpanAttribute, Kind as SpanKind, Span, SpanCapture};
