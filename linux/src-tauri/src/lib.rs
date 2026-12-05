//! Frameloft Digital Albums shell. All album logic lives in the web app (../../app).
//! This shell registers no custom commands: the web view can only ask for a native
//! Save dialog and write to the single file the person picked in that dialog.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("Frameloft Digital Albums could not start: {e}");
        std::process::exit(1);
    }
}
