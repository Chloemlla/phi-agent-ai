use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;

use phi_contracts::SLOT_TOOL_PROVIDER;
use phi_contracts::artifacts::ArtifactSummary;
use phi_contracts::ports::{
    SandboxPort, SideEffect, ToolCall, ToolCapability, ToolContext, ToolDefinition, ToolOutput,
    ToolPort,
};
use phi_contracts::util::truncate_chars;
use phi_domain::agent::AgentRole;
use phi_i18n as i18n;
use phi_kernel::lifecycle::{Plugin, PluginContext};
use phi_kernel::registry::Contribution;

pub(crate) mod tool_definition;

use crate::artifact;
use tool_definition::tool;

/// Card metadata is decorative: cut at a character boundary without the
/// truncation marker that tool-output text uses.
fn clip_chars(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

pub struct BuiltinToolsPlugin {
    sandbox: Arc<dyn SandboxPort>,
    backup_dir: PathBuf,
}

impl BuiltinToolsPlugin {
    pub fn new(sandbox: Arc<dyn SandboxPort>, backup_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&backup_dir);
        Self {
            sandbox,
            backup_dir,
        }
    }
}

impl Plugin for BuiltinToolsPlugin {
    fn id(&self) -> &'static str {
        "plugin-tools"
    }

    fn activate(&self, _ctx: &PluginContext) -> Result<Vec<Contribution>, String> {
        Ok(vec![Contribution {
            plugin_id: self.id().to_string(),
            slot: SLOT_TOOL_PROVIDER.to_string(),
            id: "builtin".to_string(),
        }])
    }
}

#[async_trait]
impl ToolPort for BuiltinToolsPlugin {
    fn definitions(&self) -> Vec<ToolDefinition> {
        vec![
            tool(
                "fs_list",
                "List files and directories inside the workspace. Path is relative to the workspace root.",
                json!({ "path": { "type": "string", "description": "Directory to list, default \".\"" } }),
                vec![],
                SideEffect::None,
                vec![ToolCapability::WorkspaceRead],
            ),
            tool(
                "fs_read",
                "Read a UTF-8 text file inside the workspace. Returns numbered lines.",
                json!({
                    "path": { "type": "string", "description": "File path relative to the workspace root" },
                    "offset": { "type": "integer", "description": "1-based first line, default 1" },
                    "limit": { "type": "integer", "description": "Max lines to return, default 400" }
                }),
                vec!["path"],
                SideEffect::None,
                vec![ToolCapability::WorkspaceRead],
            ),
            tool(
                "fs_write",
                "Create or overwrite a text file inside the workspace. Workspace writes run without approval in normal mode; the previous content is backed up.",
                json!({
                    "path": { "type": "string", "description": "File path relative to the workspace root" },
                    "content": { "type": "string", "description": "Full new file content" },
                    "create_dirs": { "type": "boolean", "description": "Create parent directories, default false" }
                }),
                vec!["path", "content"],
                SideEffect::Reversible,
                vec![ToolCapability::WorkspaceWrite],
            ),
            tool(
                "artifact_publish",
                "Publish an existing file from the workspace into the conversation so the user can open it. Use it after creating a deliverable with fs_write (a report, document, page, table or data file), or for a project file the user should see. Text, Markdown and HTML artifacts open in a side panel; other files open in their folder. Mention the artifact in one short sentence instead of pasting its content.",
                json!({
                    "path": { "type": "string", "description": "File path relative to the workspace root" },
                    "title": { "type": "string", "description": "Optional display title; defaults to the file name" },
                    "description": { "type": "string", "description": "Optional one-line summary shown under the title" }
                }),
                vec!["path"],
                SideEffect::None,
                vec![ToolCapability::WorkspaceRead],
            ),
            tool(
                "shell_exec",
                "Run a shell command with the workspace as cwd. Read-only and project verification commands run without approval; other commands require human approval. Returns stdout/stderr and exit code.",
                json!({
                    "command": { "type": "string", "description": "Command line to execute" },
                    "timeout_secs": { "type": "integer", "description": "Timeout in seconds, default 120, max 300" }
                }),
                vec!["command"],
                SideEffect::Irreversible,
                vec![ToolCapability::Shell],
            ),
        ]
    }

    async fn invoke(
        &self,
        call: &ToolCall,
        ctx: &ToolContext,
        cancel: CancellationToken,
    ) -> Result<ToolOutput, String> {
        let result = match call.tool_id.as_str() {
            "fs_list" => self.fs_list(&call.input, &ctx.workspace),
            "fs_read" => self.fs_read(&call.input, &ctx.workspace),
            "fs_write" => self.fs_write(&call.input, &ctx.workspace),
            "artifact_publish" => self.artifact_publish(call, ctx),
            "shell_exec" => {
                let command = call
                    .input
                    .get("command")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if command.trim().is_empty() {
                    return Ok(ToolOutput {
                        content: i18n::t("Command is empty"),
                        is_error: true,
                    });
                }
                let timeout_secs = call
                    .input
                    .get("timeout_secs")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(120)
                    .clamp(1, 300);
                return match self
                    .sandbox
                    .exec(
                        &ctx.workspace,
                        &command,
                        Duration::from_secs(timeout_secs),
                        cancel,
                    )
                    .await
                {
                    Ok(out) => {
                        let mut text = String::new();
                        if out.timed_out {
                            text.push_str(&i18n::t_args(
                                "(command timed out after {secs}s; terminated)\n",
                                &[("secs", timeout_secs.to_string())],
                            ));
                        }
                        if out.stdout_truncated {
                            text.push_str(&i18n::t(
                                "(stdout truncated at 1 MB; the rest was discarded)",
                            ));
                            text.push('\n');
                        }
                        if out.stderr_truncated {
                            text.push_str(&i18n::t(
                                "(stderr truncated at 1 MB; the rest was discarded)",
                            ));
                            text.push('\n');
                        }
                        text.push_str(&format!("exit code: {:?}\n", out.exit_code));
                        text.push_str("--- stdout ---\n");
                        text.push_str(out.stdout.trim_end());
                        text.push_str("\n--- stderr ---\n");
                        text.push_str(out.stderr.trim_end());
                        Ok(ToolOutput {
                            content: truncate_chars(&text, 20_000),
                            is_error: out.exit_code != Some(0),
                        })
                    }
                    Err(err) if err == "cancelled" => Err(err),
                    Err(err) => Ok(ToolOutput {
                        content: i18n::t_args(
                            "Command execution failed: {error}",
                            &[("error", err)],
                        ),
                        is_error: true,
                    }),
                };
            }
            other => {
                return Ok(ToolOutput {
                    content: i18n::t_args("Unknown tool: {tool}", &[("tool", other.to_string())]),
                    is_error: true,
                });
            }
        };

        Ok(match result {
            Ok(content) => ToolOutput {
                content: truncate_chars(&content, 20_000),
                is_error: false,
            },
            Err(message) => ToolOutput {
                content: message,
                is_error: true,
            },
        })
    }
}

impl BuiltinToolsPlugin {
    fn fs_list(&self, args: &Value, workspace: &Path) -> Result<String, String> {
        let requested = args.get("path").and_then(|v| v.as_str()).unwrap_or(".");
        let dir = self.sandbox.resolve_path(workspace, requested)?;
        if !dir.is_dir() {
            return Err(i18n::t_args(
                "Not a directory: {path}",
                &[("path", requested.to_string())],
            ));
        }
        let mut entries: Vec<String> = Vec::new();
        for entry in fs::read_dir(&dir).map_err(|e| {
            i18n::t_args(
                "Failed to read directory: {error}",
                &[("error", e.to_string())],
            )
        })? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().to_string();
            let meta = entry.metadata().map_err(|e| e.to_string())?;
            if meta.is_dir() {
                entries.push(format!("{name}/"));
            } else {
                entries.push(format!("{name} ({} bytes)", meta.len()));
            }
        }
        entries.sort();
        let mut text = i18n::t_args(
            "Directory: {path}\n",
            &[("path", dir.display().to_string())],
        );
        for entry in entries.iter().take(300) {
            text.push_str(entry);
            text.push('\n');
        }
        if entries.len() > 300 {
            text.push_str(&i18n::t_args(
                "… ({total} entries total; showing first 300)\n",
                &[("total", entries.len().to_string())],
            ));
        }
        if entries.is_empty() {
            text.push_str(&i18n::t("(empty directory)\n"));
        }
        Ok(text)
    }

    fn fs_read(&self, args: &Value, workspace: &Path) -> Result<String, String> {
        let requested = args
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| i18n::t("Missing path argument"))?;
        let path = self.sandbox.resolve_path(workspace, requested)?;
        let meta = fs::metadata(&path).map_err(|e| {
            i18n::t_args("Failed to read file: {error}", &[("error", e.to_string())])
        })?;
        if !meta.is_file() {
            return Err(i18n::t_args(
                "Not a file: {path}",
                &[("path", requested.to_string())],
            ));
        }
        if meta.len() > 1_500_000 {
            return Err(i18n::t(
                "File is too large (>1.5 MB); use shell_exec to read it in chunks",
            ));
        }
        let bytes = fs::read(&path).map_err(|e| {
            i18n::t_args("Failed to read file: {error}", &[("error", e.to_string())])
        })?;
        if bytes.iter().take(4096).any(|b| *b == 0) {
            return Err(i18n::t("Binary file detected; refusing to read it as text"));
        }
        let content = String::from_utf8_lossy(&bytes);
        let offset = args
            .get("offset")
            .and_then(|v| v.as_u64())
            .unwrap_or(1)
            .max(1) as usize;
        let limit = args
            .get("limit")
            .and_then(|v| v.as_u64())
            .unwrap_or(400)
            .clamp(1, 2000) as usize;
        let lines: Vec<&str> = content.lines().collect();
        let total = lines.len();
        let start = (offset - 1).min(total);
        let end = (start + limit).min(total);

        let mut text = i18n::t_args(
            "File: {path} ({total} lines)\n",
            &[
                ("path", requested.to_string()),
                ("total", total.to_string()),
            ],
        );
        for (idx, line) in lines[start..end].iter().enumerate() {
            text.push_str(&format!("{}\t{}\n", start + idx + 1, line));
        }
        if end < total {
            text.push_str(&i18n::t_args(
                "… (showing lines {start}-{end} of {total}; use offset/limit to continue)\n",
                &[
                    ("start", (start + 1).to_string()),
                    ("end", end.to_string()),
                    ("total", total.to_string()),
                ],
            ));
        }
        Ok(text)
    }

    fn artifact_publish(&self, call: &ToolCall, ctx: &ToolContext) -> Result<String, String> {
        // Subagent threads are not rendered in the transcript, so a
        // subagent-published artifact would be invisible to the user. The
        // lead publishes on their behalf after collecting the reports.
        if ctx.role != AgentRole::Lead {
            return Err(i18n::t("Only the lead agent can publish artifacts"));
        }
        let requested = call
            .input
            .get("path")
            .and_then(Value::as_str)
            .ok_or_else(|| i18n::t("Missing path argument"))?;
        let resolved = artifact::resolve(self.sandbox.as_ref(), &ctx.workspace, requested)?;
        let title = call
            .input
            .get("title")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| clip_chars(value, 120))
            .unwrap_or_else(|| resolved.name.clone());
        let description = call
            .input
            .get("description")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| clip_chars(value, 300));
        let summary = ArtifactSummary {
            title,
            path: requested.trim().to_string(),
            name: resolved.name,
            mime: resolved.mime,
            kind: resolved.kind,
            bytes: resolved.bytes,
            description,
        };
        serde_json::to_string(&summary).map_err(|error| {
            i18n::t_args(
                "Failed to encode artifact metadata: {error}",
                &[("error", error.to_string())],
            )
        })
    }

    fn fs_write(&self, args: &Value, workspace: &Path) -> Result<String, String> {
        let requested = args
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| i18n::t("Missing path argument"))?;
        let content = args
            .get("content")
            .and_then(|v| v.as_str())
            .ok_or_else(|| i18n::t("Missing content argument"))?;
        if content.len() > 2_000_000 {
            return Err(i18n::t("Content is too large (>2 MB)"));
        }
        let path = self.sandbox.resolve_path(workspace, requested)?;

        if args
            .get("create_dirs")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|e| {
                    i18n::t_args(
                        "Failed to create directory: {error}",
                        &[("error", e.to_string())],
                    )
                })?;
            }
        } else if path.parent().map(|p| !p.exists()).unwrap_or(false) {
            return Err(i18n::t(
                "Parent directory does not exist; pass create_dirs=true to create it",
            ));
        }

        let mut backup_note = String::new();
        if path.exists() {
            let old = fs::read(&path).map_err(|e| {
                i18n::t_args(
                    "Failed to read previous content: {error}",
                    &[("error", e.to_string())],
                )
            })?;
            let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S%3f");
            let safe_name = requested.replace(['/', '\\', ':'], "_");
            let backup_path = self.backup_dir.join(format!("{stamp}-{safe_name}.bak"));
            fs::write(&backup_path, &old)
                .map_err(|e| i18n::t_args("Backup failed: {error}", &[("error", e.to_string())]))?;
            backup_note = i18n::t_args(
                "Previous content backed up to {path}",
                &[("path", backup_path.display().to_string())],
            );
        }

        fs::write(&path, content.as_bytes())
            .map_err(|e| i18n::t_args("Write failed: {error}", &[("error", e.to_string())]))?;
        Ok(i18n::t_args(
            "Wrote {path} ({bytes} bytes). {note}",
            &[
                ("path", path.display().to_string()),
                ("bytes", content.len().to_string()),
                ("note", backup_note),
            ],
        ))
    }
}
