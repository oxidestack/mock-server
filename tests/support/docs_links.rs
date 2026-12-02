//! The oracle's answers link to upstream's site (`mock-server.com`, upstream's OpenAPI document on SwaggerHub) in
//! validation errors, the SCIM `documentationUri`, the OIDC `error_uri`, the agent optimisation report's `docsUrl` and
//! the TLS handshake failure's log entry; ours link to the same topic on this project's documentation site instead
//! (`docs/divergences.md`, row [`ROW`]). Wherever a golden holds one of those texts, the harness reads it as ours, so
//! the rest of the answer still has to match. Goldens keep what the oracle said.

#![allow(dead_code)]

use std::borrow::Cow;

/// The `docs/divergences.md` row that records the difference.
pub const ROW: &str = "Links to documentation in the server's output";

const SITE: &str = "https://oxidestack.github.io/mock-server/";

/// Each upstream text and the text ours sends in its place, longest first where one contains another.
pub fn pairs() -> &'static [(String, String)] {
    static PAIRS: std::sync::OnceLock<Vec<(String, String)>> = std::sync::OnceLock::new();
    PAIRS.get_or_init(|| {
        let findings = format!("{SITE}ai-optimisation/#the-findings");
        let mut pairs: Vec<(String, String)> = [
            ("https://mock-server.com/mock_server/HTTPS_TLS.html", format!("{SITE}tls/")),
            ("https://app.swaggerhub.com/apis/jamesdbloom/mock-server-openapi/9.2.x", format!("{SITE}api/")),
            ("https://mock-server.com/mock_server/creating_expectations.html", format!("{SITE}creating-expectations/")),
            ("https://www.mock-server.com/mock_server/mocking_scim.html", format!("{SITE}scim/")),
            ("https://www.mock-server.com/mock_server/mock_openid_connect_provider.html", format!("{SITE}oidc-provider/")),
            // the legacy usage text's example
            ("-proxyRemoteHost www.mock-server.com -logLevel", "-proxyRemoteHost www.example.com -logLevel".to_string()),
        ]
        .into_iter()
        .map(|(upstream, ours)| (upstream.to_string(), ours))
        .collect();
        for anchor in [
            "prompt-caching",
            "repeated-context",
            "deterministic-tools",
            "oversized-tool-results",
            "output-bloat",
            "duplicate-calls",
            "model-overspend",
            "unused-tools",
        ] {
            pairs.push((format!("https://www.mock-server.com/mock_server/ai_optimisation.html#{anchor}"), findings.clone()));
        }
        pairs
    })
}

/// The text with every upstream link of [`pairs`] read as ours.
pub fn as_ours(text: &str) -> Cow<'_, str> {
    if !text.contains("mock-server.com") && !text.contains("swaggerhub.com") {
        return Cow::Borrowed(text);
    }
    let mut out = text.to_string();
    for (upstream, ours) in pairs() {
        if out.contains(upstream.as_str()) {
            out = out.replace(upstream.as_str(), ours);
        }
    }
    Cow::Owned(out)
}

/// Panics unless `docs/divergences.md` has [`ROW`]: the harness reads these links as ours only while the difference
/// is recorded there.
pub fn assert_row_recorded() {
    let divergences = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("docs/divergences.md")).unwrap_or_default();
    assert!(divergences.lines().any(|l| l.starts_with(&format!("| {ROW} |"))), "docs/divergences.md lacks the row {ROW:?}");
}
