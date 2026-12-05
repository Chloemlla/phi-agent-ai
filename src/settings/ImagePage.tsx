// Image generation settings: the user binds the image tool to one model served
// by a model-gateway provider. The provider owns the endpoint and credential,
// exactly like auxiliary roles; the agent can only decide when to generate and
// with which prompt. The page writes the full `image.json` through the node,
// which validates it.

import { For, Show, createEffect, createMemo, createSignal, on, onMount } from "solid-js";
import { Button, Field, IconButton, Input, Select, Switch } from "@rya-ui/solid";
import { configureImage, getImageStatus, listProviders } from "../bridge";
import { errorText } from "../errors";
import { t, tArgs } from "../i18n";
import { IconCheck, IconStar } from "../components/Icons";
import { notify } from "../ui/notifications";
import {
  normalizeModelId,
  type ImageConfigInput,
  type ImageStatus,
  type ModelSpec,
  type ProviderView,
} from "./types";
import { SurfaceStatus } from "./SurfaceStatus";

const FORMATS = ["png", "jpeg", "webp", "gif", "svg"] as const;
const MODEL_SUGGESTIONS = [
  "gpt-image-2.6",
  "gpt-image-2.5-flare",
  "gpt-image-2.5-sunburst",
  "nano-banana-2.1",
];
const DEFAULT_MAX_MB = 20;

function megabytes(bytes: number | undefined): string {
  const value = bytes && bytes > 0 ? bytes / (1024 * 1024) : DEFAULT_MAX_MB;
  return String(Math.round(value * 10) / 10);
}

function statusLabel(status: ImageStatus | null): string {
  if (!status) return t("Unavailable");
  if (status.ready) return t("Ready");
  return status.enabled ? t("Needs setup") : t("Disabled");
}

export function ImagePage(props: { active: boolean }) {
  const [status, setStatus] = createSignal<ImageStatus | null>(null);
  const [providers, setProviders] = createSignal<ProviderView[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [saved, setSaved] = createSignal(false);

  const [enabled, setEnabled] = createSignal(false);
  // "" binds to the active provider; the backend resolves it at call time.
  const [providerId, setProviderId] = createSignal("");
  const [model, setModel] = createSignal("");
  const [size, setSize] = createSignal("");
  const [quality, setQuality] = createSignal("");
  const [format, setFormat] = createSignal("png");
  const [maxPerTurn, setMaxPerTurn] = createSignal("4");
  const [maxMb, setMaxMb] = createSignal(String(DEFAULT_MAX_MB));
  const [egressGranted, setEgressGranted] = createSignal(false);

  const selectedProvider = createMemo<ProviderView | null>(() => {
    const list = providers();
    const bound = providerId();
    if (bound) return list.find((provider) => provider.id === bound) ?? null;
    return list.find((provider) => provider.active) ?? null;
  });

  const providerOptions = createMemo(() => {
    const items = [{ value: "", label: t("Active provider") }];
    const known = new Set<string>();
    for (const provider of providers()) {
      known.add(provider.id);
      items.push({ value: provider.id, label: provider.name });
    }
    const bound = providerId();
    if (bound && !known.has(bound)) items.push({ value: bound, label: bound });
    return items;
  });

  /// Enabled models of the bound provider; the provider primary model is a
  /// sensible default but the user can still type any wire id below.
  const modelChoices = createMemo<ModelSpec[]>(() => {
    const provider = selectedProvider();
    if (!provider) return [];
    return provider.models.filter((spec) => spec.enabled);
  });

  const isPrimary = (spec: ModelSpec) => normalizeModelId(spec.id) === normalizeModelId(model());

  const modelSuggestions = createMemo(() => {
    const seen = new Set<string>();
    const ids: string[] = [];
    const current = model().trim();
    const candidates = [
      ...modelChoices().map((spec) => spec.id),
      ...MODEL_SUGGESTIONS,
      ...(current ? [current] : []),
    ];
    for (const id of candidates) {
      const key = normalizeModelId(id);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      ids.push(id);
    }
    return ids;
  });

  function applyStatus(next: ImageStatus | null) {
    setStatus(next);
    if (!next) return;
    setEnabled(next.enabled);
    setProviderId(next.providerId ?? "");
    setModel(next.model);
    setSize(next.size ?? "");
    setQuality(next.quality ?? "");
    setFormat(next.format || "png");
    setMaxPerTurn(String(next.maxPerTurn || 4));
    setMaxMb(megabytes(next.maxBytes));
    setEgressGranted(next.egressGranted);
  }

  async function loadProviders() {
    try {
      setProviders(await listProviders("image"));
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    }
  }

  onMount(async () => {
    void loadProviders();
    try {
      applyStatus(await getImageStatus());
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setLoading(false);
    }
  });

  // Image providers are edited in their own section; refresh the list when
  // this pane becomes active so newly added providers appear here.
  createEffect(
    on(
      () => props.active,
      (active) => {
        if (active) void loadProviders();
      },
      { defer: true },
    ),
  );

  async function save() {
    setBusy(true);
    setSaved(false);
    const parsedPerTurn = Number.parseInt(maxPerTurn(), 10);
    const parsedMb = Number.parseFloat(maxMb());
    const input: ImageConfigInput = {
      enabled: enabled(),
      providerId: providerId() || null,
      model: model().trim(),
      size: size().trim() || null,
      quality: quality().trim() || null,
      format: format(),
      maxPerTurn: Number.isFinite(parsedPerTurn) ? parsedPerTurn : 4,
      maxBytes: Number.isFinite(parsedMb)
        ? Math.round(Math.max(1, Math.min(50, parsedMb)) * 1024 * 1024)
        : DEFAULT_MAX_MB * 1024 * 1024,
      egressGranted: egressGranted(),
    };
    try {
      applyStatus(await configureImage(input));
      await loadProviders();
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  const ready = () => status()?.ready === true;

  return (
    <div class="settings-section surface-page">
      <div class="settings-page-head">
        <div>
          <h1>{t("Image generation")}</h1>
          <p class="settings-subtitle">
            {t(
              "The agent can create images when you allow it. You choose the provider and the model; the agent only decides when to generate and which prompt to use.",
            )}
          </p>
        </div>
        <Show when={!loading()}>
          <SurfaceStatus ready={status()?.ready === true} label={statusLabel(status())} />
        </Show>
      </div>

      <Show when={loading()}>
        <p class="hint">{t("Loading…")}</p>
      </Show>

      <Show when={!loading() && !status()}>
        <p class="hint">{t("Image generation is not available on this node.")}</p>
      </Show>

      <Show when={!loading() && status()}>
        <div class="settings-card">
          <div class="switch-row">
            <div class="switch-row-copy">
              <span class="switch-row-title">{t("Enable image generation")}</span>
              <span class="hint">{t("Exposes the image tool to the agent when configured.")}</span>
            </div>
            <Switch
              checked={enabled()}
              onChange={(event) => setEnabled(event.currentTarget.checked)}
            />
          </div>

          <div class="surface-form">
            <Field
              label={t("Provider")}
              description={t("Endpoint and credential come from the selected provider.")}
            >
              <Select
                aria-label={t("Provider")}
                value={providerId()}
                items={providerOptions()}
                onValueChange={(value) => {
                  if (value !== null) setProviderId(value);
                }}
              />
            </Field>
            <Show when={providers().length === 0}>
              <p class="hint">{t("No providers yet. Add one in Image gateway.")}</p>
            </Show>

            <Field
              label={t("Primary model")}
              description={t("The agent cannot choose or switch this model.")}
            >
              <Show when={modelChoices().length > 0}>
                <ul class="provider-model-list image-model-list">
                  <For each={modelChoices()}>
                    {(spec) => (
                      <li class="provider-model-row">
                        <span class="provider-model-main">
                          <span class="provider-model-id mono" title={spec.id}>
                            {spec.id}
                          </span>
                          <Show when={spec.name && spec.name !== spec.id}>
                            <span class="provider-model-name" title={spec.name}>
                              {spec.name}
                            </span>
                          </Show>
                        </span>
                        <Show
                          when={isPrimary(spec)}
                          fallback={
                            <IconButton
                              variant="ghost"
                              icon={<IconStar size={14} />}
                              label={tArgs("Set {model} as primary", { model: spec.id })}
                              title={tArgs("Set {model} as primary", { model: spec.id })}
                              disabled={busy()}
                              onClick={() => setModel(spec.id)}
                            />
                          }
                        >
                          <span class="model-tag primary">{t("Primary")}</span>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
              <Input
                value={model()}
                onInput={(event) => setModel(event.currentTarget.value)}
                placeholder="gpt-image-2.6"
                list="image-model-suggestions"
                autocomplete="off"
                spellcheck={false}
              />
              <datalist id="image-model-suggestions">
                <For each={modelSuggestions()}>{(id) => <option value={id} />}</For>
              </datalist>
            </Field>

            <div class="surface-form-row">
              <Field label={t("Default size")}>
                <Input
                  value={size()}
                  onInput={(event) => setSize(event.currentTarget.value)}
                  placeholder="1024x1024"
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
              <Field label={t("Default quality")}>
                <Input
                  value={quality()}
                  onInput={(event) => setQuality(event.currentTarget.value)}
                  placeholder="high"
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
              <Field label={t("Format")}>
                <Select
                  aria-label={t("Format")}
                  value={format()}
                  items={FORMATS.map((value) => ({ value, label: value.toUpperCase() }))}
                  onValueChange={(value) => {
                    if (value) setFormat(value);
                  }}
                />
              </Field>
            </div>

            <div class="surface-form-row">
              <Field label={t("Images per turn")}>
                <Input
                  type="number"
                  min={1}
                  max={8}
                  value={maxPerTurn()}
                  onInput={(event) => setMaxPerTurn(event.currentTarget.value)}
                />
              </Field>
              <Field label={t("Max file size (MB)")}>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  value={maxMb()}
                  onInput={(event) => setMaxMb(event.currentTarget.value)}
                />
              </Field>
            </div>

            <div class="switch-row">
              <div class="switch-row-copy">
                <span class="switch-row-title">
                  {t("Allow image prompts to leave this device")}
                </span>
                <span class="hint">
                  {t("Prompts and any reference images are sent to the provider above.")}
                </span>
              </div>
              <Switch
                checked={egressGranted()}
                onChange={(event) => setEgressGranted(event.currentTarget.checked)}
              />
            </div>
          </div>

          <Show when={status()?.reason && !ready()}>
            <p class="hint danger-text">{status()?.reason}</p>
          </Show>

          <div class="settings-actions">
            <Button variant="primary" disabled={busy()} onClick={() => void save()}>
              {t("Save")}
            </Button>
            <Show when={saved()}>
              <span class="saved-note" role="status">
                <IconCheck size={14} />
                {t("Saved")}
              </span>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  );
}
