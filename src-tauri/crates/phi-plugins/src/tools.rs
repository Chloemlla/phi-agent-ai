use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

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

pub(crate) mod backup;
pub(crate) mod bash;
pub(crate) mod edit;
pub(crate) mod glob_files;
pub(crate) mod grep_files;
pub(crate) mod pattern;
pub(crate) mod read;
pub(crate) mod tool_definition;
pub(crate) mod walk;
pub(crate) mod write;

use crate::artifact;
use tool_definition::tool;

const MAX_TOOL_OUTPUT_CHARS: usize = 20_000;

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
            read::definition(),
            write::definition(),
            edit::definition(),
            glob_files::definition(),
            grep_files::definition(),
            bash::definition(),
            tool(
                "artifact_publish",
                "Publish an existing file from the workspace into the conversation so the user can open it. Use it after creating a deliverable with Write (a report, document, page, table or data file), or for a project file the user should see. Text, Markdown and HTML artifacts open in a side panel; other files open in their folder. Mention the artifact in one short sentence instead of pasting its content.",
                json!({
                    "path": { "type": "string", "description": "File path relative to the workspace root" },
                    "title": { "type": "string", "description": "Optional display title; defaults to the file name" },
                    "description": { "type": "string", "description": "Optional one-line summary shown under the title" }
                }),
                vec!["path"],
                SideEffect::None,
                vec![ToolCapability::WorkspaceRead],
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
            "Read" => read::run(&call.input, &ctx.workspace, self.sandbox.as_ref()),
            "Write" => write::run(
                &call.input,
                &ctx.workspace,
                self.sandbox.as_ref(),
                &self.backup_dir,
            ),
            "Edit" => edit::run(
                &call.input,
                &ctx.workspace,
                self.sandbox.as_ref(),
                &self.backup_dir,
            ),
            "Glob" => glob_files::run(&call.input, &ctx.workspace, self.sandbox.as_ref(), &cancel),
            "Grep" => grep_files::run(&call.input, &ctx.workspace, self.sandbox.as_ref(), &cancel),
            "Bash" => {
                return bash::run(self.sandbox.as_ref(), &call.input, &ctx.workspace, cancel).await;
            }
            "artifact_publish" => self.artifact_publish(call, ctx),
            other => {
                return Ok(ToolOutput {
                    content: i18n::t_args("Unknown tool: {tool}", &[("tool", other.to_string())]),
                    is_error: true,
                });
            }
        };

        Ok(match result {
            Ok(content) => ToolOutput {
                content: truncate_chars(&content, MAX_TOOL_OUTPUT_CHARS),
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
}
