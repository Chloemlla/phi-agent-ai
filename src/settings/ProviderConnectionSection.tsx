// Connection section of the provider editor: identity, credentials and the
// request format. Validation state is owned by the editor and passed in; the
// fields are rya Field/Input/Select so labels, ids and errors wire themselves.

import { Show } from "solid-js";
import { Field, IconButton, Input, Select } from "@rya-ui/solid";
import { t, tArgs } from "../i18n";
import { IconEye, IconEyeOff } from "../components/Icons";
import { PROTOCOLS, type Protocol, type ProviderInput, type ProviderView } from "./types";
import { protocolLabel, type FieldErrors } from "./providerForm";

export function ProviderConnectionSection(props: {
  draft: ProviderInput;
  view: ProviderView | null;
  isNew: boolean;
  attempted: boolean;
  errors: FieldErrors;
  keyInput: string;
  showKey: boolean;
  onUpdate: (patch: Partial<ProviderInput>) => void;
  onKeyInput: (value: string) => void;
  onToggleKey: () => void;
  onClearKey: () => void;
}) {
  return (
    <section class="editor-section">
      <h3>{t("Connection")}</h3>
      <div class="connection-fields">
        <Field label={t("Name")} required error={props.attempted ? props.errors.name : undefined}>
          <Input
            value={props.draft.name ?? ""}
            onInput={(event) => props.onUpdate({ name: event.currentTarget.value })}
            placeholder={t("My provider")}
            autocomplete="off"
          />
        </Field>

        <Field label={t("Notes")}>
          <Input
            value={props.draft.notes ?? ""}
            onInput={(event) => props.onUpdate({ notes: event.currentTarget.value })}
            placeholder={t("Optional note, one line")}
            autocomplete="off"
          />
        </Field>

        <Field label={t("Website")} error={props.attempted ? props.errors.website : undefined}>
          <Input
            value={props.draft.websiteUrl ?? ""}
            onInput={(event) => props.onUpdate({ websiteUrl: event.currentTarget.value })}
            placeholder="https://example.com"
            autocomplete="off"
            inputmode="url"
            autocapitalize="off"
            autocorrect="off"
          />
        </Field>

        <Field label={t("API key")}>
          <div class="field-row">
            <Input
              type={props.showKey ? "text" : "password"}
              value={props.keyInput}
              onInput={(event) => props.onKeyInput(event.currentTarget.value)}
              placeholder={props.view?.keyHint ? "••••••••" : t("API key (optional)")}
              autocomplete="off"
              autocapitalize="off"
              autocorrect="off"
              spellcheck={false}
            />
            <IconButton
              variant="ghost"
              icon={
                <Show when={props.showKey} fallback={<IconEye size={16} />}>
                  <IconEyeOff size={16} />
                </Show>
              }
              label={props.showKey ? t("Hide key") : t("Show key")}
              title={props.showKey ? t("Hide key") : t("Show key")}
              onClick={props.onToggleKey}
            />
          </div>
          <Show when={props.view?.keyHint}>
            <span class="field-hint mono">
              {tArgs("Current key: {hint}", { hint: props.view?.keyHint ?? "" })}
            </span>
            <span class="field-hint">{t("Leave empty to keep the current key.")}</span>
          </Show>
          <Show when={!props.view?.keyHint}>
            <span class="field-hint">
              {t("Optional. Leave empty for endpoints that do not require authentication.")}
            </span>
          </Show>
          <Show when={props.isNew && props.view?.keyHint}>
            <button type="button" class="link-button" onClick={() => props.onClearKey()}>
              {t("Clear key")}
            </button>
          </Show>
          <Show when={props.view?.keyHint && props.draft.apiKey === ""}>
            <span class="field-hint danger-text">
              {t("The key will be cleared when you save.")}
            </span>
            <button
              type="button"
              class="link-button"
              onClick={() => props.onUpdate({ apiKey: undefined })}
            >
              {t("Keep current key")}
            </button>
          </Show>
        </Field>

        <Field
          label={t("Base URL")}
          required
          error={props.attempted ? props.errors.baseUrl : undefined}
        >
          <Input
            value={props.draft.baseUrl ?? ""}
            onInput={(event) => props.onUpdate({ baseUrl: event.currentTarget.value })}
            placeholder="https://api.example.com/v1"
            autocomplete="off"
            inputmode="url"
            autocapitalize="off"
            autocorrect="off"
            spellcheck={false}
          />
        </Field>

        <Field label={t("Request format")}>
          <Select
            aria-label={t("Request format")}
            value={props.draft.protocol ?? "openai_chat"}
            items={PROTOCOLS.map((protocol) => ({
              value: protocol,
              label: protocolLabel(protocol),
            }))}
            onValueChange={(value) => {
              if (value) props.onUpdate({ protocol: value as Protocol });
            }}
          />
        </Field>
      </div>
    </section>
  );
}
