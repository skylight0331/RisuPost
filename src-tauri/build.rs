fn main() {
    // Two builds (Cargo.toml [features], src/server_host.rs): the default runs
    // the Rust server inside the app; `node-sidecar` runs the 0.3 layout, the
    // bundled node.exe. scripts/prepare-bundle.mjs lays out the bundle for the
    // one RISUPOST_BUNDLE_NODE names, so both must agree, or the app would ship
    // without the server it starts.
    println!("cargo:rerun-if-env-changed=RISUPOST_BUNDLE_NODE");
    let node_env = std::env::var("RISUPOST_BUNDLE_NODE").as_deref() == Ok("1");
    let node_feature = std::env::var_os("CARGO_FEATURE_NODE_SIDECAR").is_some();
    let rust_feature = std::env::var_os("CARGO_FEATURE_RUST_SERVER").is_some();
    if node_env && !node_feature {
        panic!("RISUPOST_BUNDLE_NODE=1 is set: build with `--features node-sidecar -- --no-default-features`");
    }
    if node_feature && !node_env {
        panic!("The node-sidecar feature needs RISUPOST_BUNDLE_NODE=1 (and prepare-bundle.mjs run with it)");
    }
    if !node_feature && !rust_feature {
        panic!("Enable one server: the default `rust-server` feature, or `node-sidecar`");
    }
    update_source();
    tauri_build::build()
}

/// The in-app updater's source (src/updater.rs), fixed at compile time:
///  - RISUPOST_RELEASE_REPO: the GitHub "owner/name" from ../release-repo.txt
///    (the one place it is set; android/app/build.gradle.kts and
///    scripts/release/ read the same file).
///  - RISUPOST_UPDATE_TEST_ENDPOINT: only with the `update-test` feature, and
///    only for the test identifier app.risupost.verify; a loopback http URL.
fn update_source() {
    let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("release-repo.txt");
    println!("cargo:rerun-if-changed={}", file.display());
    let repo = std::fs::read_to_string(&file).unwrap_or_else(|e| panic!("Cannot read {}: {e}", file.display()));
    let repo = repo.trim();
    let valid_part = |p: &str| !p.is_empty() && p.len() <= 100 && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) && p != "." && p != "..";
    match repo.split_once('/') {
        Some((owner, name)) if valid_part(owner) && valid_part(name) && !name.contains('/') => {}
        _ => panic!("release-repo.txt must hold one GitHub \"owner/name\", not {repo:?}"),
    }
    println!("cargo:rustc-env=RISUPOST_RELEASE_REPO={repo}");

    println!("cargo:rerun-if-env-changed=RISUPOST_UPDATE_TEST_ENDPOINT");
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    if std::env::var_os("CARGO_FEATURE_UPDATE_TEST").is_none() {
        return;
    }
    // The CLI passes --config overrides to the build in TAURI_CONFIG.
    let config = std::env::var("TAURI_CONFIG").unwrap_or_default();
    let compact: String = config.chars().filter(|c| !c.is_whitespace()).collect();
    if !compact.contains("\"identifier\":\"app.risupost.verify\"") {
        panic!("The update-test feature is for the test identifier only: build with --config '{{\"identifier\":\"app.risupost.verify\",...}}'");
    }
    let endpoint = std::env::var("RISUPOST_UPDATE_TEST_ENDPOINT").unwrap_or_default();
    if !endpoint.starts_with("http://127.0.0.1:") {
        panic!("update-test needs RISUPOST_UPDATE_TEST_ENDPOINT=http://127.0.0.1:<port>/<path>, not {endpoint:?}");
    }
    println!("cargo:rustc-env=RISUPOST_UPDATE_TEST_ENDPOINT={endpoint}");
}
