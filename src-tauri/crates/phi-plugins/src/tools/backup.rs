//! Backups for workspace writes and edits.
//!
//! Every overwrite keeps the previous contents in the backup directory so a
//! write is reversible even though it runs without approval.

use std::fs;
use std::path::{Path, PathBuf};

const MAX_BACKUPS: usize = 200;

pub(crate) fn save(backup_dir: &Path, requested: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S%3f");
    let safe_name = requested.replace(['/', '\\', ':'], "_");
    let path = backup_dir.join(format!("{stamp}-{safe_name}.bak"));
    fs::write(&path, bytes).map_err(|error| format!("Backup failed: {error}"))?;
    prune(backup_dir);
    Ok(path)
}

/// Keep only the newest `MAX_BACKUPS` backups. File names start with a
/// timestamp (`%Y%m%d-%H%M%S%3f`), so lexicographic order is age order.
/// Pruning is best effort: a failed cleanup must not fail the backup that was
/// just written.
fn prune(backup_dir: &Path) {
    let Ok(entries) = fs::read_dir(backup_dir) else {
        return;
    };
    let mut backups: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            name.ends_with(".bak").then(|| (name, entry.path()))
        })
        .collect();
    if backups.len() <= MAX_BACKUPS {
        return;
    }
    backups.sort_by(|left, right| left.0.cmp(&right.0));
    let remove = backups.len() - MAX_BACKUPS;
    for (_, path) in backups.into_iter().take(remove) {
        let _ = fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_the_newest_backups() {
        let dir = std::env::temp_dir().join(format!("phi-backup-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        // Synthetic names start in 2000 so every existing backup sorts before
        // the one `save` writes at the current time. Zero padding keeps the
        // index order lexicographic.
        for index in 0..205 {
            let name = format!("20000101-000000{index:03}.bak");
            fs::write(dir.join(name), b"old").unwrap();
        }
        save(&dir, "new.txt", b"new").unwrap();
        let mut names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        assert_eq!(names.len(), MAX_BACKUPS);
        assert!(!names.contains(&"20000101-000000000.bak".to_string()));
        assert!(!names.contains(&"20000101-000000005.bak".to_string()));
        assert!(names.contains(&"20000101-000000006.bak".to_string()));
        assert!(names.iter().any(|name| name.ends_with("-new.txt.bak")));
        fs::remove_dir_all(dir).unwrap();
    }
}
