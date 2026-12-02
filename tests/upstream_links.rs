//! The server's own output links to this project's documentation, never to upstream's website or its OpenAPI document
//! (`docs/divergences.md`, "Links to documentation in the server's output"): no file under `src/` carries such a link
//! outside a comment, where citing upstream's code is fine. A value a client or a system under test compares is not a
//! link and stays upstream's: the default JWT issuer and audience ([`CONTRACT`]).

use std::path::{Path, PathBuf};

/// Upstream's website and its OpenAPI document on SwaggerHub.
const UPSTREAM: &[&str] = &["mock-server.com", "swaggerhub.com/apis/jamesdbloom"];

/// Lines that carry upstream's host as a compared value, not a link: `src/templates/jwt.rs`'s default `iss` and `aud`.
const CONTRACT: &[(&str, &str)] = &[
    ("src/templates/jwt.rs", r#""aud": "https://www.mock-server.com","#),
    ("src/templates/jwt.rs", r#""iss": "https://www.mock-server.com","#),
];

fn files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap_or_else(|e| panic!("{}: {e}", dir.display())).flatten() {
        let path = entry.path();
        if path.is_dir() {
            files(&path, out);
        } else {
            out.push(path);
        }
    }
}

/// A line that is only a comment: Rust's `//`, `///` and `//!`, a block comment's `*` lines and HTML comments.
fn is_comment(line: &str) -> bool {
    let line = line.trim_start();
    line.starts_with("//") || line.starts_with("/*") || line.starts_with("* ") || line == "*" || line.starts_with("<!--")
}

#[test]
fn src_links_no_upstream_site() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut found = Vec::new();
    let mut paths = Vec::new();
    files(&root.join("src"), &mut paths);
    assert!(paths.len() > 100, "src/ read: {} files", paths.len());
    for path in paths {
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        for (n, line) in text.lines().enumerate() {
            let file = path.strip_prefix(root).unwrap().display().to_string();
            if !is_comment(line) && UPSTREAM.iter().any(|u| line.contains(u)) && !CONTRACT.contains(&(file.as_str(), line.trim())) {
                found.push(format!("{file}:{}: {}", n + 1, line.trim()));
            }
        }
    }
    assert!(found.is_empty(), "links to upstream's site in src/ (link this project's page, https://oxidestack.github.io/mock-server/<page>/, or example.com in an example):\n{}", found.join("\n"));
}

#[test]
fn comments_are_told_from_code() {
    assert!(is_comment("    /// see https://example.com"));
    assert!(is_comment("//! upstream"));
    assert!(is_comment(" * a block comment line"));
    assert!(!is_comment(r#"const URL: &str = "https://example.com"; // a trailing comment"#));
    assert!(!is_comment("Documentation: https://example.com"));
}
