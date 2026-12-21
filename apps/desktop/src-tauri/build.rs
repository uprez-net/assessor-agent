// The app's own commands, so the capability file can grant them by name and nothing else
// (decision 0010: the sidecar, file and folder dialogs, reveal in folder).
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "sidecar_start",
            "sidecar_send",
            "sidecar_stop",
        ]),
    ))
    .expect("the Tauri build step failed");
}
