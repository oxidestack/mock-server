//! `DashboardRealBundleServedIntegrationTest`: the binary serves the real dashboard bundle, not a fixture. Upstream's
//! test reads MockServer's own bundle (its mount point, its title, an absolute `/mockserver/dashboard/assets/index-*.js`
//! in index.html); ours references its assets relative to the page, so it also works behind a proxy that mounts the
//! server under a path prefix, and this port checks the same behaviour on it: index.html served as HTML with the app
//! shell, and the hashed entry script it loads served with a JavaScript content type.
//!
//! As upstream's, the test skips when the build embedded no bundle (cargo builds it only with node on PATH), unless
//! `MOCK_SERVER_DASHBOARD_EXPECTED=1` says one must be there.

use super::common;

fn header<'a>(head: &'a str, name: &str) -> Option<&'a str> {
    head.lines().find_map(|line| line.split_once(':').filter(|(n, _)| n.trim().eq_ignore_ascii_case(name)).map(|(_, v)| v.trim()))
}

/// The entry script index.html loads: `./assets/index-<hash>.js` (its stylesheet, `./assets/index-<hash>.css`, comes
/// first).
fn entry_script(index: &str) -> Option<&str> {
    index.match_indices("./assets/index-").find_map(|(at, _)| {
        let rest = &index[at + 2..];
        let hash = rest.strip_prefix("assets/index-")?;
        let len = hash.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))?;
        (len > 0 && hash[len..].starts_with(".js")).then(|| &rest[.."assets/index-".len() + len + 3])
    })
}

#[tokio::test]
async fn serves_real_app_shell_and_hashed_js_asset_from_built_bundle() {
    let server = common::start(&[]).await;
    let index = common::send(server.port, "GET", "/mockserver/dashboard/", "").await;
    if index.status == 404 {
        assert_ne!(std::env::var("MOCK_SERVER_DASHBOARD_EXPECTED").as_deref(), Ok("1"), "no dashboard bundle embedded although one is expected");
        eprintln!("skipped: the build embedded no dashboard bundle (node not on PATH when it ran)");
        return;
    }
    assert_eq!(index.status, 200);
    assert!(header(&index.head, "content-type").is_some_and(|t| t.contains("text/html")), "index.html served as HTML: {}", index.head);
    assert!(index.body.contains("<div id=\"app\">"), "the app shell's mount point");
    let script = entry_script(&index.body).expect("index.html loads a hashed entry script");
    let asset = common::send(server.port, "GET", &format!("/mockserver/dashboard/{script}"), "").await;
    assert_eq!(asset.status, 200, "{script}");
    assert!(header(&asset.head, "content-type").is_some_and(|t| t.contains("javascript")), "a JavaScript content type: {}", asset.head);
    assert!(!asset.body.is_empty());
}

#[test]
fn entry_script_reads_the_hashed_name() {
    assert_eq!(entry_script(r#"["./assets/index-CcWRNY6-.js"].forEach"#), Some("assets/index-CcWRNY6-.js"));
    assert_eq!(entry_script(r#"["./assets/index-D8Hh1JoN.css"] ["./assets/index-CcWRNY6-.js"]"#), Some("assets/index-CcWRNY6-.js"));
    assert_eq!(entry_script(r#"["./assets/index-.js"]"#), None);
    assert_eq!(entry_script("<html></html>"), None);
}
