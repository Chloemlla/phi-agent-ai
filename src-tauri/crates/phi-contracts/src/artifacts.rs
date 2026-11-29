//! Artifacts: workspace files the agent surfaces into the conversation.
//!
//! The `artifact_publish` tool returns an [`ArtifactSummary`] as its tool
//! result; the transcript renders that JSON as an artifact card. Preview
//! content is fetched by the shell on demand through [`ArtifactPreview`], so
//! file bodies never enter the model context or the journal.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// How the shell presents an artifact. Text-like kinds open in the side
/// panel; everything else is revealed in the OS file manager, because the
/// host cannot meaningfully render arbitrary binary formats.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactKind {
    Text,
    Markdown,
    Html,
    Other,
}

impl ArtifactKind {
    /// Whether the side panel can show this kind's content.
    pub fn is_previewable(self) -> bool {
        !matches!(self, ArtifactKind::Other)
    }
}

/// Tool result payload for `artifact_publish` and the card model in the
/// transcript. `path` is workspace-relative.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactSummary {
    pub title: String,
    pub path: String,
    pub name: String,
    pub mime: String,
    pub kind: ArtifactKind,
    pub bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// Preview content for the side panel. `content` is filled only for
/// previewable kinds; `truncated` marks a file larger than the preview cap.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactPreview {
    pub path: String,
    pub absolute_path: String,
    pub name: String,
    pub mime: String,
    pub kind: ArtifactKind,
    pub bytes: u64,
    pub content: String,
    pub truncated: bool,
}
