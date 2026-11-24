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
    tauri_build::build()
}
