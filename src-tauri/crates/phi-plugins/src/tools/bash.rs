//! `Bash`: Claude Code's shell execution tool.
//!
//! On Windows the sandbox launches commands through Git Bash so the model can
//! use the POSIX syntax it was trained on (see `sandbox::build_command`).

use std::path::Path;
use std::time::Duration;

use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;

use phi_contracts::ports::{SandboxPort, SideEffect, ToolCapability, ToolDefinition, ToolOutput};
use phi_contracts::util::truncate_chars;

use super::tool_definition::tool;

const DEFAULT_TIMEOUT_MS: u64 = 120_000;
const MAX_TIMEOUT_MS: u64 = 600_000;

pub(crate) fn definition() -> ToolDefinition {
    tool(
        "Bash",
        "Run a shell command with the workspace as the working directory. On Windows commands run through Git Bash. Read-only and project verification commands run without approval; other commands require human approval, so state why you need them. Returns stdout, stderr and the exit code.",
        json!({
            "command": { "type": "string", "description": "The command to execute" },
            "description": { "type": "string", "description": "Clear, short description of what the command does" },
            "timeout": { "type": "integer", "description": "Timeout in milliseconds; default 120000, max 600000" }
        }),
        vec!["command"],
        SideEffect::Irreversible,
        vec![ToolCapability::Shell],
    )
}

pub(crate) async fn run(
    sandbox: &dyn SandboxPort,
    args: &Value,
    workspace: &Path,
    cancel: CancellationToken,
) -> Result<ToolOutput, String> {
    let command = args
        .get("command")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    if command.trim().is_empty() {
        return Ok(ToolOutput {
            content: "Command is empty".to_string(),
            is_error: true,
        });
    }
    if args
        .get("run_in_background")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        return Ok(ToolOutput {
            content: "Background execution is not supported; run the command in the foreground with a timeout.".to_string(),
            is_error: true,
        });
    }
    let timeout_ms = args
        .get("timeout")
        .and_then(Value::as_u64)
        .unwrap_or(DEFAULT_TIMEOUT_MS)
        .clamp(1_000, MAX_TIMEOUT_MS);
    let timeout_secs = timeout_ms.div_ceil(1_000);

    match sandbox
        .exec(
            workspace,
            &command,
            Duration::from_millis(timeout_ms),
            cancel,
        )
        .await
    {
        Ok(output) => {
            let mut text = String::new();
            if output.timed_out {
                text.push_str(&format!(
                    "(command timed out after {timeout_secs}s; terminated)\n"
                ));
            }
            if output.stdout_truncated {
                text.push_str("(stdout truncated at 1 MB; the rest was discarded)\n");
            }
            if output.stderr_truncated {
                text.push_str("(stderr truncated at 1 MB; the rest was discarded)\n");
            }
            text.push_str(&match output.exit_code {
                Some(code) => format!("exit code: {code}\n"),
                None => "exit code: unknown (terminated by signal)\n".to_string(),
            });
            text.push_str("--- stdout ---\n");
            text.push_str(output.stdout.trim_end());
            text.push_str("\n--- stderr ---\n");
            text.push_str(output.stderr.trim_end());
            Ok(ToolOutput {
                content: truncate_chars(&text, 20_000),
                is_error: output.exit_code != Some(0),
            })
        }
        Err(error) if error == "cancelled" => Err(error),
        Err(error) => Ok(ToolOutput {
            content: format!("Command execution failed: {error}"),
            is_error: true,
        }),
    }
}
