//! Backups for workspace writes and edits.
//!
//! Every overwrite keeps the previous contents in the backup directory so a
//! write is reversible even though it runs without approval.

use std::fs;
use std::path::{Path, PathBuf};

pub(crate) fn save(backup_dir: &Path, requested: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S%3f");
    let safe_name = requested.replace(['/', '\\', ':'], "_");
    let path = backup_dir.join(format!("{stamp}-{safe_name}.bak"));
    fs::write(&path, bytes).map_err(|error| format!("Backup failed: {error}"))?;
    Ok(path)
}
