// Shared chat page. Both shells mount this same component; the shell owns the
// rail and window chrome, the page owns the transcript, composer and the
// artifact side panel.

import { Show, createEffect, createSignal, on } from "solid-js";
import { artifactAbsolutePath } from "../../bridge";
import { ArtifactPanel } from "../../components/ArtifactPanel";
import { Conversation } from "../../components/Conversation";
import { Composer } from "../../components/Composer";
import { useChat } from "../../core/chat/ChatProvider";
import { t } from "../../i18n";
import { isMobileShell, isNarrowViewport } from "../../layout/environment";
import { platform } from "../../platform";
import type { ArtifactSummary } from "../../types";

export function ChatPage() {
  const chat = useChat();
  const [artifact, setArtifact] = createSignal<ArtifactSummary | null>(null);
  // On drawer widths the panel covers the conversation; the covered column
  // must not stay reachable by keyboard or screen readers.
  const panelModal = () => artifact() !== null && isNarrowViewport();

  // The viewer belongs to the session it was opened from.
  createEffect(
    on(
      () => chat.currentId(),
      () => setArtifact(null),
      { defer: true },
    ),
  );

  function handleOpenUrl(url: string) {
    void platform.openExternal(url).catch(chat.notifyError);
  }

  async function handleRevealArtifact(path: string) {
    if (isMobileShell()) {
      chat.notifyError(t("Opening the file folder is not supported on this device."));
      return;
    }
    try {
      const absolute = await artifactAbsolutePath(path);
      await platform.revealInFolder(absolute);
    } catch (error) {
      chat.notifyError(error);
    }
  }

  return (
    <section class="conversation">
      <div class="conversation-main" inert={panelModal() ? true : undefined}>
        <Conversation
          detail={chat.detail()}
          run={chat.currentRun()}
          streamText={chat.streamText()}
          streamEnded={chat.streamEnded()}
          modeOk={chat.modeOk()}
          modeReason={chat.boot()?.modeReason ?? ""}
          modelConfigured={chat.boot()?.model.configured ?? false}
          now={chat.now()}
          onResolve={chat.resolveApproval}
          onOpenUrl={handleOpenUrl}
          onSend={chat.handleInlineSend}
          onOpenArtifact={(summary) => setArtifact(summary)}
          onRevealArtifact={(path) => void handleRevealArtifact(path)}
        />
        <div class="dock-wrap">
          <div class="dock">
            <Composer
              value={chat.input()}
              disabled={chat.composerDisabled()}
              disabledHint={chat.composerDisabledHint()}
              running={chat.isRunning()}
              provider={chat.provider()}
              fallbackModel={chat.boot()?.model.model ?? chat.provider()?.model ?? ""}
              selection={chat.selection()}
              usage={chat.detail()?.session.contextUsage ?? null}
              attachments={chat.attachments()}
              attaching={chat.attaching()}
              sendKey={chat.preferences()?.sendKey === "mod_enter" ? "mod_enter" : "enter"}
              onAttach={() => void chat.attachImages()}
              onRemoveAttachment={chat.removeAttachment}
              onModelChange={chat.updateSelection}
              onInput={chat.setInput}
              onSend={chat.send}
              onStop={chat.stopCurrentRun}
            />
          </div>
        </div>
      </div>
      {/* keyed: a different card remounts the panel, so same-path republishes
          refetch instead of showing stale content */}
      <Show when={artifact()} keyed>
        {(value) => (
          <ArtifactPanel
            artifact={value}
            onClose={() => setArtifact(null)}
            onReveal={(path) => void handleRevealArtifact(path)}
            onOpenUrl={handleOpenUrl}
          />
        )}
      </Show>
    </section>
  );
}
