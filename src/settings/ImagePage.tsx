// Image generation settings: the user picks the provider, endpoint, credential
// and model; the agent can only decide when to generate and with which prompt.
// The page writes the full `image.json` through the node, which validates it.

import { For, Show, createSignal, onMount } from "solid-js";
import { Button, Field, Input, Select, Switch } from "@rya-ui/solid";
import { configureImage, getImageStatus } from "../bridge";
import { errorText } from "../errors";
import { t } from "../i18n";
import { IconCheck } from "../components/Icons";
import { notify } from "../ui/notifications";
import { SecretKeyField } from "./SecretKeyField";
import { SurfaceStatus } from "./SurfaceStatus";
import type { ImageConfigInput, ImageStatus } from "./types";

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

export function ImagePage() {
  const [status, setStatus] = createSignal<ImageStatus | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [saved, setSaved] = createSignal(false);

  const [enabled, setEnabled] = createSignal(false);
  const [provider, setProvider] = createSignal("openai_images");
  const [baseUrl, setBaseUrl] = createSignal("");
  const [model, setModel] = createSignal("");
  const [size, setSize] = createSignal("");
  const [quality, setQuality] = createSignal("");
  const [format, setFormat] = createSignal("png");
  const [maxPerTurn, setMaxPerTurn] = createSignal("4");
  const [maxMb, setMaxMb] = createSignal(String(DEFAULT_MAX_MB));
  const [egressGranted, setEgressGranted] = createSignal(false);
  const [keyInput, setKeyInput] = createSignal("");
  const [clearKey, setClearKey] = createSignal(false);

  function applyStatus(next: ImageStatus | null) {
    setStatus(next);
    if (!next) return;
    setEnabled(next.enabled);
    setProvider(next.provider || "openai_images");
    setBaseUrl(next.baseUrl);
    setModel(next.model);
    setSize(next.size ?? "");
    setQuality(next.quality ?? "");
    setFormat(next.format || "png");
    setMaxPerTurn(String(next.maxPerTurn || 4));
    setMaxMb(megabytes(next.maxBytes));
    setEgressGranted(next.egressGranted);
    setKeyInput("");
    setClearKey(false);
  }

  onMount(async () => {
    try {
      applyStatus(await getImageStatus());
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setLoading(false);
    }
  });

  async function save() {
    setBusy(true);
    setSaved(false);
    const parsedPerTurn = Number.parseInt(maxPerTurn(), 10);
    const parsedMb = Number.parseFloat(maxMb());
    const input: ImageConfigInput = {
      enabled: enabled(),
      provider: provider(),
      baseUrl: baseUrl().trim(),
      apiKey: clearKey() ? "" : keyInput().trim() || null,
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
            <Field label={t("Provider")}>
              <Select
                aria-label={t("Provider")}
                value={provider()}
                items={[
                  { value: "openai_images", label: t("OpenAI Images") },
                  { value: "gemini_images", label: t("Gemini Images") },
                ]}
                onValueChange={(value) => {
                  if (value) setProvider(value);
                }}
              />
            </Field>

            <Field label={t("Base URL")} description={t("Used only for image generation.")}>
              <Input
                value={baseUrl()}
                onInput={(event) => setBaseUrl(event.currentTarget.value)}
                placeholder="https://api.example.com/v1"
                inputmode="url"
                autocomplete="off"
                spellcheck={false}
              />
            </Field>

            <SecretKeyField
              keyHint={status()?.keyHint}
              value={keyInput()}
              onChange={setKeyInput}
              clearKey={clearKey()}
              onClear={() => setClearKey(true)}
              onKeep={() => setClearKey(false)}
            />

            <Field
              label={t("Model")}
              description={t("The agent cannot choose or switch this model.")}
            >
              <Input
                value={model()}
                onInput={(event) => setModel(event.currentTarget.value)}
                placeholder="gpt-image-2.6"
                list="image-model-suggestions"
                autocomplete="off"
                spellcheck={false}
              />
              <datalist id="image-model-suggestions">
                <For each={MODEL_SUGGESTIONS}>{(id) => <option value={id} />}</For>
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
