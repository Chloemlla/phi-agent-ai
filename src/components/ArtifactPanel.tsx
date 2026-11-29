// Artifact side panel. Text, Markdown and HTML files open here with their
// content read from the workspace on demand; HTML renders in the same
// script-disabled sandbox as rich inline blocks. Other kinds never reach this
// panel — their card reveals the folder instead.

import { Match, Show, Switch, createMemo, createResource, onCleanup, onMount } from "solid-js";
import { Button, IconButton, Spinner } from "@rya-ui/solid";
import { readArtifact } from "../bridge";
import { errorText } from "../errors";
import { t } from "../i18n";
import type { ArtifactSummary } from "../types";
import { artifactKindLabel, formatFileSize } from "./artifact";
import { IconClose, IconFolderOpen } from "./Icons";
import { Markdown } from "./Markdown";
import { buildSandboxDocument, sanitizeRichHtml } from "./RichSandbox";

/** The preview cap is 1 MB; allow the sanitizer to see the whole preview. */
const MAX_ARTIFACT_HTML_CHARS = 4_000_000;

function ArtifactHtml(props: {
  html: string;
  title: string;
  onOpenUrl?: (url: string) => void;
  onEscape: () => void;
}) {
  const source = createMemo(() =>
    buildSandboxDocument(sanitizeRichHtml(props.html, MAX_ARTIFACT_HTML_CHARS), props.title),
  );
  let frame: HTMLIFrameElement | undefined;
  let frameDocument: Document | null = null;

  function onClick(event: MouseEvent) {
    const target = event.target as Element | null;
    const anchor = target?.closest?.("a");
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    event.preventDefault();
    if (/^(https?:\/\/|mailto:)/i.test(href)) props.onOpenUrl?.(href);
  }

  // Keys pressed inside the frame do not bubble to the host document, so the
  // panel's own Escape handler never sees them.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onEscape();
    }
  }

  function detach() {
    frameDocument?.removeEventListener("click", onClick, true);
    frameDocument?.removeEventListener("keydown", onKeyDown, true);
    frameDocument = null;
  }

  function attach() {
    detach();
    frameDocument = frame?.contentDocument ?? null;
    frameDocument?.addEventListener("click", onClick, true);
    frameDocument?.addEventListener("keydown", onKeyDown, true);
  }

  onCleanup(detach);

  return (
    <iframe
      ref={(element) => {
        frame = element;
      }}
      class="artifact-html"
      sandbox="allow-same-origin"
      referrerpolicy="no-referrer"
      title={props.title}
      srcdoc={source()}
      onLoad={attach}
    />
  );
}

export function ArtifactPanel(props: {
  artifact: ArtifactSummary;
  onClose: () => void;
  onReveal: (path: string) => void;
  onOpenUrl?: (url: string) => void;
}) {
  const [preview] = createResource(() => props.artifact.path, readArtifact);
  let closeRef: HTMLButtonElement | undefined;

  onMount(() => {
    const previous = document.activeElement;
    closeRef?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        props.onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      document.removeEventListener("keydown", onKeyDown);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    });
  });

  return (
    <aside class="artifact-panel" aria-label={t("Artifact viewer")}>
      <header class="artifact-panel-head">
        <div class="artifact-panel-heading">
          <span class="artifact-panel-title" title={props.artifact.title}>
            {props.artifact.title}
          </span>
          <span class="artifact-panel-meta" title={props.artifact.path}>
            {artifactKindLabel(props.artifact.kind)} · {formatFileSize(props.artifact.bytes)} ·{" "}
            <span class="mono">{props.artifact.path}</span>
          </span>
        </div>
        <div class="artifact-panel-actions">
          <IconButton
            variant="ghost"
            icon={<IconFolderOpen size={16} />}
            label={t("Show in folder")}
            title={t("Show in folder")}
            onClick={() => props.onReveal(props.artifact.path)}
          />
          <IconButton
            variant="ghost"
            icon={<IconClose size={16} />}
            label={t("Close")}
            title={t("Close")}
            ref={(element) => {
              closeRef = element;
            }}
            onClick={() => props.onClose()}
          />
        </div>
      </header>
      <div class="artifact-panel-body">
        <Switch
          fallback={
            <div class="artifact-panel-status" role="status">
              <Spinner size="sm" />
              <span>{t("Loading…")}</span>
            </div>
          }
        >
          {/* A refetch keeps the previous value; never show it under a new
              artifact's title. */}
          <Match when={preview.loading}>
            <div class="artifact-panel-status" role="status">
              <Spinner size="sm" />
              <span>{t("Loading…")}</span>
            </div>
          </Match>
          <Match when={preview.error}>
            <div class="artifact-panel-status">
              <div class="banner danger" role="alert">
                {errorText(preview.error)}
              </div>
            </div>
          </Match>
          <Match when={preview()}>
            {(value) => (
              <>
                <Show when={value().truncated}>
                  <div class="artifact-panel-truncated" role="status">
                    <span>
                      {t("Preview truncated to 1 MB. Open the folder to view the whole file.")}
                    </span>
                    <Button
                      variant="secondary"
                      class="artifact-panel-open"
                      onClick={() => props.onReveal(props.artifact.path)}
                    >
                      {t("Open folder")}
                    </Button>
                  </div>
                </Show>
                <div
                  classList={{
                    "artifact-viewer": true,
                    "artifact-viewer--html": value().kind === "html",
                  }}
                >
                  <Switch>
                    <Match when={value().kind === "markdown"}>
                      <Markdown text={value().content} onOpenUrl={props.onOpenUrl} />
                    </Match>
                    <Match when={value().kind === "text"}>
                      <pre class="artifact-text">{value().content}</pre>
                    </Match>
                    <Match when={value().kind === "html"}>
                      <ArtifactHtml
                        html={value().content}
                        title={props.artifact.title}
                        onOpenUrl={props.onOpenUrl}
                        onEscape={props.onClose}
                      />
                    </Match>
                  </Switch>
                </div>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </aside>
  );
}
