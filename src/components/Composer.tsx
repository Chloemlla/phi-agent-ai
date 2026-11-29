// Composer: the primary surface. The run bar above it shows live usage; the
// composer itself stays focused on the task input and the model choice. The
// input is rya's autosizing Textarea; the dock chrome around it is app layout.

import { For, Show } from "solid-js";
import { Button, IconButton, Textarea } from "@rya-ui/solid";
import { t, tArgs } from "../i18n";
import { isSendKey, type SendKeyPreference } from "../core/settings/preferences";
import { coarsePointer, isMacPlatform } from "../layout/environment";
import type { ContextUsageView, ImageAsset, ModelSelection, ProviderView } from "../types";
import { ContextMeter } from "./ContextMeter";
import { IconArrowUp, IconClose, IconPlus, IconStop } from "./Icons";
import { MessageImage } from "./MessageImage";
import { ModelPicker } from "./ModelPicker";

export function Composer(props: {
  value: string;
  disabled: boolean;
  disabledHint?: string;
  running: boolean;
  provider: ProviderView | null;
  fallbackModel: string;
  selection: ModelSelection | null;
  usage: ContextUsageView | null;
  attachments: ImageAsset[];
  attaching: boolean;
  sendKey: SendKeyPreference;
  onAttach: () => void;
  onRemoveAttachment: (assetId: string) => void;
  onModelChange: (selection: ModelSelection) => void;
  onInput: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
}) {
  function handleKeyDown(event: KeyboardEvent) {
    // Enter confirms an IME candidate; never send while composing.
    if (event.isComposing || event.keyCode === 229) return;
    if (!coarsePointer() && isSendKey(event, props.sendKey)) {
      event.preventDefault();
      if (!props.attaching) props.onSend();
    }
  }

  return (
    <div class="composer">
      <Textarea
        class="composer-input"
        size="sm"
        maxRows={7}
        value={props.value}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        onKeyDown={handleKeyDown}
        placeholder={
          props.running
            ? t("The agent is working…")
            : coarsePointer()
              ? t("Describe a task…")
              : props.sendKey === "mod_enter"
                ? tArgs("Describe a task… ({shortcut} to send)", {
                    shortcut: isMacPlatform() ? "⌘+Enter" : "Ctrl+Enter",
                  })
                : t("Describe a task… (Enter to send, Shift+Enter for a newline)")
        }
        enterkeyhint={coarsePointer() ? "enter" : "send"}
        disabled={props.disabled}
        aria-label={t("Message")}
      />
      <Show when={props.attachments.length > 0}>
        <div class="composer-attachments" role="list" aria-label={t("Attached images")}>
          <For each={props.attachments}>
            {(asset) => (
              <div class="composer-attachment" role="listitem">
                <MessageImage
                  assetId={asset.assetId}
                  alt={asset.promptPreview || t("Attached image")}
                  variant="thumbnail"
                />
                <button
                  type="button"
                  class="composer-attachment-remove"
                  aria-label={t("Remove image")}
                  title={t("Remove image")}
                  onClick={() => props.onRemoveAttachment(asset.assetId)}
                >
                  <IconClose size={11} />
                </button>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show when={props.disabled && !props.running && props.disabledHint}>
        <p class="composer-hint">{props.disabledHint}</p>
      </Show>
      <div class="composer-actions">
        <div class="composer-actions-left">
          <IconButton
            variant="ghost"
            icon={<IconPlus size={16} />}
            label={props.attaching ? t("Uploading image…") : t("Attach images")}
            title={props.attaching ? t("Uploading image…") : t("Attach images")}
            loading={props.attaching}
            loadingLabel={t("Uploading image…")}
            onClick={() => props.onAttach()}
            disabled={props.disabled || props.attaching}
          />
          <ModelPicker
            provider={props.provider}
            fallbackModel={props.fallbackModel}
            value={props.selection}
            disabled={props.disabled}
            disabledHint={props.disabledHint}
            onChange={props.onModelChange}
          />
        </div>
        <div class="composer-actions-right">
          <ContextMeter usage={props.usage} />
          <Show
            when={props.running}
            fallback={
              <Button
                variant="primary"
                class="send"
                onClick={props.onSend}
                disabled={
                  props.disabled ||
                  props.attaching ||
                  (!props.value.trim() && props.attachments.length === 0)
                }
              >
                {t("Send")}
                <IconArrowUp size={15} />
              </Button>
            }
          >
            <Button
              variant="secondary"
              class="send stop"
              title={t("Stop")}
              aria-label={t("Stop")}
              onClick={props.onStop}
            >
              <IconStop size={13} />
              {t("Stop")}
            </Button>
          </Show>
        </div>
      </div>
    </div>
  );
}
