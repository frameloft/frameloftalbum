//! Frameloft Digital Albums shell. All album logic lives in the web app (../../app).
//! The web view can ask for native Open/Save dialogs and use only the files picked in
//! them. On desktop it can also write album backups, but only as plain `.flalbum` files
//! inside the one folder the person chose (see backup.rs). Nothing else.

#[cfg(desktop)]
mod backup;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        backup::backup_folder,
        backup::backup_choose_folder,
        backup::backup_turn_off,
        backup::backup_write
    ]);
    let result = builder.run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("Frameloft Digital Albums could not start: {e}");
        std::process::exit(1);
    }
}
