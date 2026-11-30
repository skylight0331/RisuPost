// The new-version notice (src/update.rs) reads the latest GitHub release of
// the repository named in ../../../../release-repo.txt (the one place it is
// set; src-tauri/build.rs and android/app/build.gradle.kts read it too).
// Fixed at compile time: nothing at run time can point the check elsewhere.
fn main() {
    let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../release-repo.txt");
    println!("cargo:rerun-if-changed={}", file.display());
    let repo = std::fs::read_to_string(&file).unwrap_or_else(|e| panic!("Cannot read {}: {e}", file.display()));
    let repo = repo.trim();
    let valid_part = |p: &str| !p.is_empty() && p.len() <= 100 && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) && p != "." && p != "..";
    match repo.split_once('/') {
        Some((owner, name)) if valid_part(owner) && valid_part(name) && !name.contains('/') => {}
        _ => panic!("release-repo.txt must hold one GitHub \"owner/name\", not {repo:?}"),
    }
    println!("cargo:rustc-env=RISUPOST_RELEASE_REPO={repo}");
}
