// Model selector: one compact field opens a menu with the Fusion placeholder,
// the thinking-effort stepper and the provider's models. The trigger keeps a
// fixed width, so switching models never resizes the composer.
//
// Fusion has no runtime capability yet (the Lead-Sidekick design is still in
// docs only); the switch is a deliberate UI placeholder and does not persist
// or affect a run.

import { Show, createSignal } from "solid-js";
import { IconButton, Select, Switch, type SelectEntry, type SelectItem } from "@rya-ui/solid";
import { t } from "../i18n";
import type { ModelSelection, ModelSpec, ProviderView, ThinkingLevel } from "../types";
import { IconChevron, IconChevronLeft } from "./Icons";

/** Selectable effort range: low → max. `off` is legacy state, shown as high. */
const EFFORTS: ThinkingLevel[] = ["low", "medium", "high", "xhigh", "max"];

function normalizeEffort(value: ThinkingLevel | undefined): ThinkingLevel {
  return value && value !== "off" ? value : "high";
}

function effortLabel(value: ThinkingLevel): string {
  switch (value) {
    case "low":
      return t("low");
    case "medium":
      return t("medium");
    case "high":
      return t("high");
    case "xhigh":
      return t("xhigh");
    default:
      return t("max");
  }
}

export function ModelPicker(props: {
  provider: ProviderView | null;
  fallbackModel: string;
  value: ModelSelection | null;
  disabled: boolean;
  disabledHint?: string;
  onChange: (selection: ModelSelection) => void;
}) {
  // UI placeholder only; see the file header.
  const [fusion, setFusion] = createSignal(false);

  const models = (): ModelSpec[] => {
    const provider = props.provider;
    if (!provider) return [];
    const enabled = provider.models.filter((model) => model.enabled);
    if (enabled.length > 0) return enabled;
    const fallback = props.fallbackModel || provider.model;
    return fallback ? [{ id: fallback, name: fallback, enabled: true }] : [];
  };

  const currentModelId = () => props.value?.modelId ?? models()[0]?.id ?? props.fallbackModel ?? "";
  const currentThinking = (): ThinkingLevel => normalizeEffort(props.value?.thinking);
  const hasModel = () => Boolean(currentModelId());

  function emit(modelId: string, thinking: ThinkingLevel) {
    const provider = props.provider;
    if (!provider || !modelId) return;
    props.onChange({ providerId: provider.id, modelId, thinking });
  }

  function stepEffort(delta: number) {
    const index = EFFORTS.indexOf(currentThinking());
    const next = EFFORTS[Math.min(EFFORTS.length - 1, Math.max(0, index + delta))];
    if (next) emit(currentModelId(), next);
  }

  const hint = () => {
    if (!props.provider) {
      return t("No model provider is configured. Add one in Settings.");
    }
    if (props.disabled) {
      return props.disabledHint ?? t("The model cannot be changed while a run is active.");
    }
    return t("Choose the model and thinking effort");
  };

  const items = (): SelectEntry[] => {
    const modelItems: SelectItem[] = models().map((model) => ({
      value: model.id,
      label: model.name && model.name !== model.id ? model.name : model.id,
    }));
    return [
      {
        type: "content",
        content: () => (
          <label class="model-menu-row">
            <span class="model-menu-label">{t("Fusion")}</span>
            <Switch
              size="sm"
              checked={fusion()}
              aria-label={t("Fusion")}
              onChange={(event) => setFusion(event.currentTarget.checked)}
            />
          </label>
        ),
      },
      {
        type: "content",
        content: () => (
          <div class="model-menu-row">
            <span class="model-menu-label" id="model-effort-label">
              {t("Effort")}
            </span>
            <div class="model-effort" role="group" aria-labelledby="model-effort-label">
              <IconButton
                variant="ghost"
                icon={<IconChevronLeft size={14} />}
                label={t("Lower effort")}
                title={t("Lower effort")}
                disabled={currentThinking() === "low"}
                onClick={() => stepEffort(-1)}
              />
              <span class="model-effort-value" aria-live="polite">
                {effortLabel(currentThinking())}
              </span>
              <IconButton
                variant="ghost"
                icon={<IconChevron size={14} />}
                label={t("Higher effort")}
                title={t("Higher effort")}
                disabled={currentThinking() === "max"}
                onClick={() => stepEffort(1)}
              />
            </div>
          </div>
        ),
      },
      { type: "separator" },
      ...modelItems,
    ];
  };

  return (
    <div class="model-picker" classList={{ disabled: props.disabled || !props.provider }}>
      <Show
        when={hasModel()}
        fallback={
          <span class="model-picker-empty" title={hint()}>
            {t("No model")}
          </span>
        }
      >
        <span class="model-picker-field" title={hint()}>
          <Select
            class="model-select"
            contentClass="model-menu"
            aria-label={t("Model")}
            value={currentModelId()}
            items={items()}
            disabled={props.disabled || !props.provider}
            onValueChange={(modelId) => {
              if (modelId) emit(modelId, currentThinking());
            }}
          />
        </span>
      </Show>
    </div>
  );
}
