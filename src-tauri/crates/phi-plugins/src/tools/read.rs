//! `Read`: Claude Code's line-numbered file reader.

use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use phi_contracts::ports::{SandboxPort, SideEffect, ToolCapability, ToolDefinition};
use phi_contracts::util::workspace_relative;

use super::tool_definition::tool;

const MAX_FILE_BYTES: u64 = 1_500_000;
const DEFAULT_LIMIT: usize = 2_000;
const MAX_LIMIT: usize = 2_000;
const MAX_LINE_CHARS: usize = 2_000;

pub(crate) fn definition() -> ToolDefinition {
    tool(
        "Read",
        "Read a UTF-8 text file inside the workspace. The result contains the file with line numbers. By default it reads up to 2000 lines from the start; use offset (1-based first line) and limit to page through long files. Binary files and files larger than 1.5 MB are rejected.",
        json!({
            "file_path": { "type": "string", "description": "Path to the file, relative to the workspace root (an absolute path inside the workspace is also accepted)" },
            "offset": { "type": "integer", "description": "1-based line number to start reading from" },
            "limit": { "type": "integer", "description": "Maximum number of lines to read, default 2000" }
        }),
        vec!["file_path"],
        SideEffect::None,
        vec![ToolCapability::WorkspaceRead],
    )
}

pub(crate) fn run(
    args: &Value,
    workspace: &Path,
    sandbox: &dyn SandboxPort,
) -> Result<String, String> {
    let requested = args
        .get("file_path")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing file_path argument".to_string())?;
    let requested = workspace_relative(workspace, requested);
    let path = sandbox.resolve_path(workspace, &requested)?;
    let bytes = load(&path)?;
    let content = String::from_utf8_lossy(&bytes);

    let offset = args
        .get("offset")
        .and_then(Value::as_u64)
        .unwrap_or(1)
        .max(1) as usize;
    let limit = args
        .get("limit")
        .and_then(Value::as_u64)
        .unwrap_or(DEFAULT_LIMIT as u64)
        .clamp(1, MAX_LIMIT as u64) as usize;
    let lines: Vec<&str> = content.lines().collect();
    let total = lines.len();
    let start = (offset - 1).min(total);
    let end = (start + limit).min(total);

    let mut text = format!("File: {requested} ({total} lines)\n");
    for (index, line) in lines[start..end].iter().enumerate() {
        text.push_str(&format!("{:>6}\t{}\n", start + index + 1, clip_line(line)));
    }
    if end < total {
        text.push_str(&format!(
            "… (showing lines {}-{end} of {total}; use offset/limit to continue)\n",
            start + 1
        ));
    }
    Ok(text)
}

/// Read a workspace file after the size and binary checks. Shared with Edit so
/// both tools accept exactly the same files.
pub(crate) fn load(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|error| format!("Failed to read file: {error}"))?;
    if !meta.is_file() {
        return Err(format!("Not a file: {}", path.display()));
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(
            "File is too large (>1.5 MB); read it in chunks with offset and limit".to_string(),
        );
    }
    let bytes = fs::read(path).map_err(|error| format!("Failed to read file: {error}"))?;
    if bytes.iter().take(4096).any(|byte| *byte == 0) {
        return Err("Binary file detected; refusing to read it as text".to_string());
    }
    Ok(bytes)
}

fn clip_line(line: &str) -> String {
    if line.chars().count() <= MAX_LINE_CHARS {
        return line.to_string();
    }
    let mut clipped: String = line.chars().take(MAX_LINE_CHARS).collect();
    clipped.push('…');
    clipped
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sandbox::FsSandboxPlugin;
    use std::path::PathBuf;

    fn workspace(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("phi-read-{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_numbered_lines_with_offset_and_limit() {
        let ws = workspace("lines");
        fs::write(ws.join("notes.txt"), "one\ntwo\nthree\nfour\n").unwrap();
        let out = run(
            &json!({ "file_path": "notes.txt", "offset": 2, "limit": 2 }),
            &ws,
            &FsSandboxPlugin,
        )
        .unwrap();
        assert!(out.contains("File: notes.txt (4 lines)"));
        assert!(out.contains("     2\ttwo"));
        assert!(out.contains("     3\tthree"));
        assert!(!out.contains("one"));
        assert!(!out.contains("four"));
        assert!(out.contains("showing lines 2-3 of 4"));
        fs::remove_dir_all(ws).unwrap();
    }

    #[test]
    fn accepts_absolute_paths_inside_the_workspace() {
        let ws = workspace("absolute");
        fs::write(ws.join("a.txt"), "hello\n").unwrap();
        let absolute = ws.canonicalize().unwrap().join("a.txt");
        let out = run(
            &json!({ "file_path": absolute.to_string_lossy() }),
            &ws,
            &FsSandboxPlugin,
        )
        .unwrap();
        assert!(out.contains("hello"));
        fs::remove_dir_all(ws).unwrap();
    }

    #[test]
    fn rejects_paths_outside_the_workspace() {
        let ws = workspace("escape");
        let error = run(
            &json!({ "file_path": "../secret.txt" }),
            &ws,
            &FsSandboxPlugin,
        )
        .unwrap_err();
        assert!(error.contains("Access outside the workspace is denied"));
        fs::remove_dir_all(ws).unwrap();
    }

    #[test]
    fn rejects_binary_files() {
        let ws = workspace("binary");
        fs::write(ws.join("blob.bin"), [0u8, 1, 2, 3]).unwrap();
        let error = run(&json!({ "file_path": "blob.bin" }), &ws, &FsSandboxPlugin).unwrap_err();
        assert!(error.contains("Binary file detected"));
        fs::remove_dir_all(ws).unwrap();
    }
}
