//! Ports of upstream's validation-error tests (`AbstractControlPlaneIntegrationTest.shouldErrorForInvalidExpectation`,
//! `shouldErrorForInvalidRequest`; `AbstractProxyIntegrationTest.shouldReturnErrorForInvalidRequestToClear`,
//! `…ToVerify`, `…ToVerifySequence`). Upstream's compare the whole 400 body, whose last two lines link upstream's
//! OpenAPI document and website; ours link this project's documentation instead (`docs/divergences.md`, "Links to
//! documentation in the server's output"), so the ports expect the same body with those two links. Upstream's proxy
//! tests send the request to the proxy port with the proxy's own `Host`: on mock-server that is the same listener.

use crate::common;

/// The two link lines every schema validation error ends with, indented as the error's body is.
const LINKS: &str = "  \n  OpenAPI Specification: https://oxidestack.github.io/mock-server/api/\n  Documentation: https://oxidestack.github.io/mock-server/creating-expectations/";

async fn answer(path: &str, body: &str) -> common::Response {
    let server = common::start(&[]).await;
    let response = common::send(server.port, "PUT", path, body).await;
    server.server.shutdown().await;
    response
}

const INVALID_REQUEST: &str = "{\n    \"path\" : 500,\n    \"method\" : true,\n    \"keepAlive\" : \"false\"\n  }";

fn invalid_request_error() -> String {
    format!(
        "incorrect request matcher json format for:\n\
         \n  {{\n      \"path\" : 500,\n      \"method\" : true,\n      \"keepAlive\" : \"false\"\n    }}\n\
         \n schema validation errors:\n\
         \n  10 errors:\n\
         \x20  - $.anyOf: is missing but it is required\n\
         \x20  - $.binaryData: is missing but it is required\n\
         \x20  - $.dnsName: is missing but it is required\n\
         \x20  - $.if: is missing but it is required\n\
         \x20  - $.keepAlive: string found, boolean expected\n\
         \x20  - $.method: boolean found, string expected\n\
         \x20  - $.method: should be valid to one and only one schema, but 0 are valid\n\
         \x20  - $.path: integer found, string expected\n\
         \x20  - $.path: should be valid to one and only one schema, but 0 are valid\n\
         \x20  - $.specUrlOrPayload: is missing, but is required, if specifying OpenAPI request matcher\n\
         {LINKS}"
    )
}

const ACTION_ONE_OF: &str = "oneOf of the following must be specified [httpError, httpForward, httpForwardClassCallback, httpForwardObjectCallback, httpForwardTemplate, httpForwardValidateAction, httpForwardWithFallback, httpOverrideForwardedRequest, httpResponse, httpResponseClassCallback, httpResponseObjectCallback, httpResponseTemplate]";

#[tokio::test(flavor = "multi_thread")]
async fn should_error_for_invalid_expectation() {
    let body = "{\n  \"httpRequest\" : {\n    \"path\" : \"/path_one\"\n  },\n  \"incorrectField\" : {\n    \"body\" : \"some_body_one\"\n  },\n  \"times\" : {\n    \"remainingTimes\" : 1\n  },\n  \"timeToLive\" : {\n    \"unlimited\" : true\n  }\n}";
    let response = answer("/mockserver/expectation", body).await;
    assert_eq!(response.status, 400, "{}", response.body);
    let missing = |field: &str, kind: &str| format!("   - $.{field}: is missing, but is required, if specifying action of type {kind}\n");
    let mut want = String::from(
        "incorrect expectation json format for:\n\n  {\n    \"httpRequest\" : {\n      \"path\" : \"/path_one\"\n    },\n    \"incorrectField\" : {\n      \"body\" : \"some_body_one\"\n    },\n    \"times\" : {\n      \"remainingTimes\" : 1\n    },\n    \"timeToLive\" : {\n      \"unlimited\" : true\n    }\n  }\n\n schema validation errors:\n\n  23 errors:\n   - $.binaryResponse: is missing but it is required\n   - $.dnsResponse: is missing but it is required\n",
    );
    for (field, kind) in [
        ("grpcBidiResponse", "GrpcBidiResponse"),
        ("grpcStreamResponse", "GrpcStreamResponse"),
        ("httpError", "Error"),
        ("httpForward", "Forward"),
        ("httpForwardClassCallback", "ForwardClassCallback"),
        ("httpForwardObjectCallback", "ForwardObjectCallback"),
        ("httpForwardTemplate", "ForwardTemplate"),
        ("httpForwardValidateAction", "ForwardValidateAction"),
        ("httpForwardWithFallback", "ForwardWithFallback"),
        ("httpLlmResponse", "LlmResponse"),
        ("httpOverrideForwardedRequest", "OverrideForwardedRequest"),
        ("httpResponse", "Response"),
        ("httpResponseClassCallback", "ResponseClassCallback"),
        ("httpResponseObjectCallback", "ResponseObjectCallback"),
        ("httpResponseTemplate", "ResponseTemplate"),
        ("httpResponses", "Responses"),
        ("httpSseResponse", "SseResponse"),
        ("httpWebSocketResponse", "WebSocketResponse"),
    ] {
        want.push_str(&missing(field, kind));
    }
    want.push_str("   - $.incorrectField: is not defined in the schema and the schema does not allow additional properties\n");
    want.push_str("   - $.steps: is missing but it is required\n");
    want.push_str(&format!("   - {ACTION_ONE_OF}\n{LINKS}"));
    assert_eq!(response.body, want);
}

#[tokio::test(flavor = "multi_thread")]
async fn should_error_for_invalid_request() {
    let response = answer("/mockserver/clear", INVALID_REQUEST).await;
    assert_eq!(response.status, 400, "{}", response.body);
    assert_eq!(response.body, invalid_request_error());
}

#[tokio::test(flavor = "multi_thread")]
async fn should_return_error_for_invalid_request_to_clear() {
    let response = answer("/mockserver/clear", INVALID_REQUEST).await;
    assert_eq!(response.status, 400, "{}", response.body);
    assert_eq!(response.body, invalid_request_error());
}

#[tokio::test(flavor = "multi_thread")]
async fn should_return_error_for_invalid_request_to_verify() {
    let body = "{\n    \"httpRequest\": {\n        \"path\": \"/simple\"\n    }, \n    \"times\": 1\n}";
    let response = answer("/mockserver/verify", body).await;
    assert_eq!(response.status, 400, "{}", response.body);
    let want = format!(
        "incorrect verification json format for:\n\n  {{\n      \"httpRequest\": {{\n          \"path\": \"/simple\"\n      }}, \n      \"times\": 1\n  }}\n\n schema validation errors:\n\n  1 error:\n   - $.times: integer found, object expected\n{LINKS}"
    );
    assert_eq!(response.body, want);
}

#[tokio::test(flavor = "multi_thread")]
async fn should_return_error_for_invalid_request_to_verify_sequence() {
    let body = "{\n    \"httpRequest\": {\n        \"path\": false\n    },\n    \"httpRequest\": {\n        \"path\": 10\n    }\n}";
    let response = answer("/mockserver/verifySequence", body).await;
    assert_eq!(response.status, 400, "{}", response.body);
    let want = format!(
        "incorrect verification sequence json format for:\n\n  {{\n      \"httpRequest\": {{\n          \"path\": false\n      }},\n      \"httpRequest\": {{\n          \"path\": 10\n      }}\n  }}\n\n schema validation errors:\n\n  6 errors:\n   - $.expectationIds: is missing but it is required\n   - $.httpRequest: is not defined in the schema and the schema does not allow additional properties\n   - $.httpRequests: is missing, but is required, if specifying action of type Requests\n   - $.httpResponses: is missing, but is required, if specifying action of type Responses\n   - $: should be valid to one and only one schema, but 0 are valid\n   - {ACTION_ONE_OF}\n{LINKS}"
    );
    assert_eq!(response.body, want);
}
