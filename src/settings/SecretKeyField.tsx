// Write-only credential field used by the optional model settings pages.
// The node only ever exposes a redacted hint, so an empty input keeps the
// stored key and "Clear key" is the explicit way to remove it.

import { Show, createSignal } from "solid-js";
import { Field, IconButton, Input } from "@rya-ui/solid";
import { t, tArgs } from "../i18n";
import { IconEye, IconEyeOff } from "../components/Icons";

export function SecretKeyField(props: {
  keyHint: string | null | undefined;
  value: string;
  onChange: (value: string) => void;
  clearKey: boolean;
  onClear: () => void;
  onKeep: () => void;
}) {
  const [showKey, setShowKey] = createSignal(false);
  return (
    <Field label={t("API key")}>
      <div class="field-row">
        <Input
          type={showKey() ? "text" : "password"}
          value={props.value}
          onInput={(event) => {
            props.onChange(event.currentTarget.value);
            if (event.currentTarget.value && props.clearKey) props.onKeep();
          }}
          placeholder={props.keyHint ? "••••••••" : t("API key (optional)")}
          autocomplete="off"
          spellcheck={false}
        />
        <IconButton
          variant="ghost"
          icon={
            <Show when={showKey()} fallback={<IconEye size={16} />}>
              <IconEyeOff size={16} />
            </Show>
          }
          label={showKey() ? t("Hide key") : t("Show key")}
          title={showKey() ? t("Hide key") : t("Show key")}
          onClick={() => setShowKey((value) => !value)}
        />
      </div>
      <Show when={props.keyHint}>
        <span class="field-hint mono">
          {tArgs("Current key: {hint}", { hint: props.keyHint ?? "" })}
        </span>
        <span class="field-hint">{t("Leave empty to keep the current key.")}</span>
        <Show when={!props.clearKey}>
          <button type="button" class="link-button" onClick={() => props.onClear()}>
            {t("Clear key")}
          </button>
        </Show>
        <Show when={props.clearKey}>
          <span class="field-hint danger-text">{t("The key will be cleared when you save.")}</span>
          <button type="button" class="link-button" onClick={() => props.onKeep()}>
            {t("Keep current key")}
          </button>
        </Show>
      </Show>
    </Field>
  );
}
