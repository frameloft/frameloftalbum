//! Automatic album backups (desktop only).
//!
//! The person picks ONE folder in a native dialog that this Rust code opens itself; its
//! path is remembered in the app's own settings folder. The web view can then only:
//!
//!   * ask whether a folder is set (and see its path), pick another, or turn backups off;
//!   * write a file called `<plain name>.flalbum` directly inside that folder.
//!
//! It can never name a folder or path, use another extension, follow a link, or read
//! anything back. Files are written to a temporary file first and then renamed, so a
//! crash never leaves a half-written backup in place of a good one.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

const SETTING: &str = "backup-folder.txt";
const EXT: &str = ".flalbum";
const MAX_NAME_CHARS: usize = 120;
const MAX_BYTES: u64 = 4 * 1024 * 1024 * 1024;

fn setting_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|_| "No settings folder.".to_string())?;
    fs::create_dir_all(&dir).map_err(|_| "Could not create the settings folder.".to_string())?;
    Ok(dir.join(SETTING))
}

/// A real folder (not a link) at an absolute path.
fn usable_folder(p: &Path) -> bool {
    p.is_absolute() && fs::symlink_metadata(p).map(|m| m.is_dir()).unwrap_or(false)
}

fn saved_folder<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let text = fs::read_to_string(setting_path(app).ok()?).ok()?;
    let p = PathBuf::from(text.trim());
    usable_folder(&p).then_some(p)
}

/// Accept only a plain file name ending in `.flalbum`: letters, digits, spaces and - _ . ( ).
/// No separators, no leading dot, nothing Windows treats specially.
pub(crate) fn clean_name(raw: &str) -> Option<String> {
    let stem = raw.strip_suffix(EXT)?;
    if stem.is_empty() || raw.chars().count() > MAX_NAME_CHARS {
        return None;
    }
    if stem.starts_with(['.', ' ']) || stem.ends_with(['.', ' ']) {
        return None;
    }
    if !stem
        .chars()
        .all(|c| c.is_alphanumeric() || " -_.()".contains(c))
    {
        return None;
    }
    let base = stem
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&base.as_str())
        || ((base.starts_with("COM") || base.starts_with("LPT"))
            && base.len() == 4
            && base.as_bytes()[3].is_ascii_digit());
    (!reserved).then(|| raw.to_string())
}

/// Decode the %XX escapes of encodeURIComponent (header values must be plain ASCII).
pub(crate) fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' => {
                let hex = s.get(i + 1..i + 3)?;
                out.push(u8::from_str_radix(hex, 16).ok()?);
                i += 3;
            }
            c if c.is_ascii_graphic() => {
                out.push(c);
                i += 1;
            }
            _ => return None,
        }
    }
    String::from_utf8(out).ok()
}

/// Write `bytes` to `dir/name` by way of a temporary file. Never follows a link.
pub(crate) fn write_atomic(dir: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let target = dir.join(name);
    if target.parent() != Some(dir) {
        return Err("Not a plain file name.".into());
    }
    if let Ok(m) = fs::symlink_metadata(&target) {
        if !m.is_file() {
            return Err("Something other than a backup file is in the way.".into());
        }
    }
    let tmp = dir.join(format!(".{name}.partial"));
    if fs::symlink_metadata(&tmp).is_ok() {
        fs::remove_file(&tmp).map_err(|_| "Could not clear an old partial backup.".to_string())?;
    }
    let result = (|| {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|e| format!("Could not write the backup: {e}"))
}

/// The backup folder, if one is set and still exists.
#[tauri::command]
pub async fn backup_folder<R: Runtime>(app: AppHandle<R>) -> Option<String> {
    saved_folder(&app).map(|p| p.display().to_string())
}

/// Ask the person for a backup folder. Returns its path, or None if they cancelled.
#[tauri::command]
pub async fn backup_choose_folder<R: Runtime>(app: AppHandle<R>) -> Result<Option<String>, String> {
    let a = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        a.dialog()
            .file()
            .set_title("Choose a folder for album backups")
            .blocking_pick_folder()
    })
    .await
    .map_err(|_| "The folder window could not open.".to_string())?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|_| "That folder can't be used.".to_string())?;
    let path = fs::canonicalize(path).map_err(|_| "That folder can't be used.".to_string())?;
    let text = path.to_str().ok_or("That folder's name can't be used.")?;
    if !usable_folder(&path) {
        return Err("That folder can't be used.".into());
    }
    fs::write(setting_path(&app)?, text).map_err(|_| "Could not save the setting.".to_string())?;
    Ok(Some(path.display().to_string()))
}

/// Stop backing up (the folder and the backups in it are left as they are).
#[tauri::command]
pub async fn backup_turn_off<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let p = setting_path(&app)?;
    if p.exists() {
        fs::remove_file(p).map_err(|_| "Could not change the setting.".to_string())?;
    }
    Ok(())
}

/// Write one album backup. Body: the .flalbum bytes. Header `x-backup-name`: the file
/// name, percent-encoded.
#[tauri::command]
pub async fn backup_write<R: Runtime>(
    app: AppHandle<R>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("No backup data.".into());
    };
    if bytes.is_empty() || bytes.len() as u64 > MAX_BYTES {
        return Err("The backup is empty or too large.".into());
    }
    let name = request
        .headers()
        .get("x-backup-name")
        .and_then(|v| v.to_str().ok())
        .and_then(percent_decode)
        .and_then(|n| clean_name(&n))
        .ok_or("Not a valid backup file name.")?;
    let dir = saved_folder(&app).ok_or("No backup folder is set, or it was moved.")?;
    write_atomic(&dir, &name, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_plain_flalbum_files() {
        assert_eq!(
            clean_name("Family favs (a1b2c3).flalbum").as_deref(),
            Some("Family favs (a1b2c3).flalbum")
        );
        assert!(clean_name("زفاف 2026 (a1b2c3).flalbum").is_some());
        for bad in [
            "x.zip",
            ".flalbum",
            ".hidden.flalbum",
            "../x.flalbum",
            "a/b.flalbum",
            "a\\b.flalbum",
            "C:x.flalbum",
            "x .flalbum",
            "con.flalbum",
            "LPT1.flalbum",
            "a\0b.flalbum",
            "a\nb.flalbum",
        ] {
            assert!(clean_name(bad).is_none(), "{bad:?} should be refused");
        }
        assert!(clean_name(&format!("{}.flalbum", "a".repeat(200))).is_none());
    }

    #[test]
    fn percent_decoding() {
        assert_eq!(
            percent_decode("Family%20favs.flalbum").as_deref(),
            Some("Family favs.flalbum")
        );
        assert_eq!(percent_decode("%D8%B2").as_deref(), Some("ز"));
        assert!(percent_decode("%ZZ").is_none());
        assert!(percent_decode("%2").is_none());
        assert!(percent_decode("a b").is_none());
        assert!(percent_decode("%FF").is_none());
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("fl-backup-test-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn writes_and_replaces_without_leftovers() {
        let d = temp_dir("write");
        write_atomic(&d, "A.flalbum", b"one").unwrap();
        write_atomic(&d, "A.flalbum", b"two").unwrap();
        assert_eq!(fs::read(d.join("A.flalbum")).unwrap(), b"two");
        assert_eq!(
            fs::read_dir(&d).unwrap().count(),
            1,
            "no partial files left"
        );
        fs::remove_dir_all(&d).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn never_writes_through_a_link() {
        let d = temp_dir("link");
        let outside = d.join("outside.txt");
        fs::write(&outside, b"keep").unwrap();
        let inner = d.join("inner");
        fs::create_dir(&inner).unwrap();
        std::os::unix::fs::symlink(&outside, inner.join("B.flalbum")).unwrap();
        assert!(write_atomic(&inner, "B.flalbum", b"x").is_err());
        std::os::unix::fs::symlink(&outside, inner.join(".C.flalbum.partial")).unwrap();
        write_atomic(&inner, "C.flalbum", b"x").unwrap();
        assert_eq!(
            fs::read(&outside).unwrap(),
            b"keep",
            "the linked file is untouched"
        );
        assert!(!usable_folder(&d.join("missing")));
        fs::remove_dir_all(&d).unwrap();
    }
}
