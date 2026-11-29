// Artifact card in the transcript flow. Built from the tool result of
// `artifact_publish`: text, Markdown and HTML artifacts open in the side
// panel; every other file reveals its folder in the OS file manager.

import { Show, createMemo } from "solid-js";
import { Button, Spinner } from "@rya-ui/solid";
import { t } from "../i18n";
import type { ArtifactSummary } from "../types";
import type { ToolResultInfo } from "./activity";
import {
  artifactKindLabel,
  artifactNameFromPath,
  artifactState,
  formatFileSize,
  isPreviewable,
} from "./artifact";
import { IconFile, IconFileText, IconFolderOpen } from "./Icons";

type ArtifactRow = { toolUseId: string; input: unknown };

function inputPath(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const path = (input as Record<string, unknown>).path;
  return typeof path === "string" ? path.trim() : "";
}

export function ArtifactCard(props: {
  row: ArtifactRow;
  result: () => ToolResultInfo | undefined;
  runActive: () => boolean;
  onOpen?: (summary: ArtifactSummary) => void;
  onReveal?: (path: string) => void;
}) {
  const state = createMemo(() => artifactState(props.result(), props.runActive()));
  const summary = createMemo(() => {
    const value = state();
    return value.status === "ready" ? value.summary : null;
  });
  const pendingName = () => {
    const path = inputPath(props.row.input);
    return path ? artifactNameFromPath(path) : t("Artifact");
  };
  const previewable = () => {
    const value = summary();
    return value ? isPreviewable(value) : false;
  };
  const title = () => {
    const value = summary();
    if (value) return value.title;
    if (state().status === "error") return t("Artifact publishing failed");
    return pendingName();
  };
  const meta = () => {
    const value = summary();
    if (value) {
      return `${artifactKindLabel(value.kind)} · ${formatFileSize(value.bytes)} · ${value.path}`;
    }
    if (state().status === "pending") return t("Publishing…");
    const path = inputPath(props.row.input);
    return path || t("Artifact");
  };
  const errorMessage = () => {
    const value = state();
    return value.status === "error" ? value.message : "";
  };

  function act() {
    const value = summary();
    if (!value) return;
    if (isPreviewable(value)) {
      props.onOpen?.(value);
    } else {
      props.onReveal?.(value.path);
    }
  }

  return (
    <div class="message message--assistant">
      <span class="message-dot static" aria-hidden="true" />
      <div class="message-body">
        <div
          classList={{
            "artifact-card": true,
            "artifact-card--error": state().status === "error",
          }}
          role="group"
          aria-label={t("Artifact")}
        >
          <span class="artifact-card-icon" aria-hidden="true">
            <Show
              when={state().status === "pending"}
              fallback={
                <Show when={previewable()} fallback={<IconFile size={18} />}>
                  <IconFileText size={18} />
                </Show>
              }
            >
              <Spinner size="md" />
            </Show>
          </span>
          <div class="artifact-card-main">
            <div class="artifact-card-title" title={title()}>
              {title()}
            </div>
            <div class="artifact-card-meta" title={meta()}>
              {meta()}
            </div>
            <Show when={summary()?.description}>
              <p class="artifact-card-desc">{summary()?.description}</p>
            </Show>
            <Show when={state().status === "error"}>
              <p class="artifact-card-error">{errorMessage()}</p>
            </Show>
          </div>
          <Show when={summary()}>
            <Button variant="secondary" class="artifact-card-action" onClick={act}>
              <Show when={previewable()} fallback={<IconFolderOpen size={13} />}>
                <IconFileText size={13} />
              </Show>
              {previewable() ? t("Open") : t("Open folder")}
            </Button>
          </Show>
        </div>
      </div>
    </div>
  );
}
