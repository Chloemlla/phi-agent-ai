// Decision model settings: a Jev-compatible endpoint that answers closed
// questions with calibrated probabilities. It never writes prose or executes
// tools; the node uses it for approval triage and long tool-output compaction.

import { For, Show, createEffect, createMemo, createSignal, on, onMount } from "solid-js";
import { Button, Field, IconButton, Input, Select, Switch } from "@rya-ui/solid";
import { configureDecision, getDecisionStatus, listProviders, testDecision } from "../bridge";
import { errorText } from "../errors";
import { t, tArgs } from "../i18n";
import { IconCheck, IconStar } from "../components/Icons";
import { notify } from "../ui/notifications";
import { SurfaceStatus } from "./SurfaceStatus";
import {
  normalizeModelId,
  type DecisionConfigInput,
  type DecisionStatus,
  type ModelSpec,
  type ProviderView,
} from "./types";

const PROBE_STATE =
  "The agent asks to write a short file inside the workspace. The path is new and the change is easy to revert.";

function numberText(value: number | undefined, fallback: number): string {
  return String(Number.isFinite(value) ? value : fallback);
}

function statusLabel(status: DecisionStatus | null): string {
  if (!status) return t("Unavailable");
  if (status.ready) return t("Ready");
  return status.enabled ? t("Needs setup") : t("Disabled");
}

export function DecisionPage(props: { active: boolean }) {
  const [status, setStatus] = createSignal<DecisionStatus | null>(null);
  const [providers, setProviders] = createSignal<ProviderView[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [testing, setTesting] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [testResult, setTestResult] = createSignal("");

  const [enabled, setEnabled] = createSignal(false);
  const [providerId, setProviderId] = createSignal("");
  const [model, setModel] = createSignal("");
  const [timeoutMs, setTimeoutMs] = createSignal("8000");
  const [egressGranted, setEgressGranted] = createSignal(false);
  const [triageEnabled, setTriageEnabled] = createSignal(false);
  const [triageThreshold, setTriageThreshold] = createSignal("0.92");
  const [triageTools, setTriageTools] = createSignal("shell_exec, fs_write");
  const [compactionEnabled, setCompactionEnabled] = createSignal(false);
  const [compactionThreshold, setCompactionThreshold] = createSignal("0.8");
  const [compactionMinChars, setCompactionMinChars] = createSignal("8000");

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

  /// Enabled models of the bound provider; the user can still type any wire id.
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
    for (const id of [...modelChoices().map((spec) => spec.id), ...(current ? [current] : [])]) {
      const key = normalizeModelId(id);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      ids.push(id);
    }
    return ids;
  });

  function applyStatus(next: DecisionStatus | null) {
    setStatus(next);
    if (!next) return;
    setEnabled(next.enabled);
    setProviderId(next.providerId ?? "");
    setModel(next.model);
    setTimeoutMs(numberText(next.timeoutMs, 8000));
    setEgressGranted(next.egressGranted);
    setTriageEnabled(next.triageEnabled);
    setTriageThreshold(numberText(next.triageThreshold, 0.92));
    setTriageTools(next.triageTools.join(", "));
    setCompactionEnabled(next.compactionEnabled);
    setCompactionThreshold(numberText(next.compactionThreshold, 0.8));
    setCompactionMinChars(String(next.compactionMinChars || 8000));
    setTestResult("");
  }

  async function loadProviders() {
    try {
      setProviders(await listProviders("decision"));
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    }
  }

  onMount(async () => {
    void loadProviders();
    try {
      applyStatus(await getDecisionStatus());
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setLoading(false);
    }
  });

  // Decision providers are edited in their own section; refresh the list when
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

  function buildInput(): DecisionConfigInput {
    const parsedTimeout = Number.parseInt(timeoutMs(), 10);
    const parsedTriage = Number.parseFloat(triageThreshold());
    const parsedCompaction = Number.parseFloat(compactionThreshold());
    const parsedMinChars = Number.parseInt(compactionMinChars(), 10);
    return {
      enabled: enabled(),
      providerId: providerId() || null,
      model: model().trim(),
      timeoutMs: Number.isFinite(parsedTimeout) ? parsedTimeout : 8000,
      triageEnabled: triageEnabled(),
      triageThreshold: Number.isFinite(parsedTriage) ? parsedTriage : 0.92,
      triageTools: triageTools()
        .split(/[\s,]+/)
        .map((value) => value.trim())
        .filter(Boolean),
      compactionEnabled: compactionEnabled(),
      compactionThreshold: Number.isFinite(parsedCompaction) ? parsedCompaction : 0.8,
      compactionMinChars: Number.isFinite(parsedMinChars) ? parsedMinChars : 8000,
      egressGranted: egressGranted(),
    };
  }

  async function save() {
    setBusy(true);
    setSaved(false);
    try {
      applyStatus(await configureDecision(buildInput()));
      await loadProviders();
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    setTesting(true);
    setTestResult("");
    try {
      const response = await testDecision(PROBE_STATE);
      const answer = response.answers.probe;
      if (!answer) {
        setTestResult(t("The endpoint answered without a probe result."));
      } else if (answer.type === "noul") {
        setTestResult(
          tArgs("Probe probability: {value}", { value: answer.probability.toFixed(2) }),
        );
      } else if (answer.type === "choice") {
        setTestResult(
          tArgs("Probe choice: {choice} ({value})", {
            choice: answer.choice,
            value: answer.confidence.toFixed(2),
          }),
        );
      } else {
        setTestResult(tArgs("Probe score: {value}", { value: answer.score.toFixed(2) }));
      }
    } catch (error) {
      setTestResult(errorText(error));
    } finally {
      setTesting(false);
    }
  }

  const ready = () => status()?.ready === true;

  return (
    <div class="settings-section surface-page">
      <div class="settings-page-head">
        <div>
          <h1>{t("Decision model")}</h1>
          <p class="settings-subtitle">
            {t(
              "An optional endpoint that answers closed questions with probabilities. It helps triage approvals and compact long tool output; failures and low confidence always fall back to you.",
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
        <p class="hint">{t("The decision model is not available on this node.")}</p>
      </Show>

      <Show when={!loading() && status()}>
        <div class="settings-card">
          <div class="switch-row">
            <div class="switch-row-copy">
              <span class="switch-row-title">{t("Enable the decision model")}</span>
              <span class="hint">{t("Used only for the checks enabled below.")}</span>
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
              <p class="hint">{t("No providers yet. Add one in Decision gateway.")}</p>
            </Show>

            <Field label={t("Model")}>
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
                placeholder={t("Decision model id")}
                list="decision-model-suggestions"
                autocomplete="off"
                spellcheck={false}
              />
              <datalist id="decision-model-suggestions">
                <For each={modelSuggestions()}>{(id) => <option value={id} />}</For>
              </datalist>
            </Field>

            <Field label={t("Endpoint")} description={t("Derived from the selected provider.")}>
              <span class="mono">{status()?.endpoint || "—"}</span>
            </Field>

            <div class="surface-form-row">
              <Field label={t("Timeout (ms)")}>
                <Input
                  type="number"
                  min={1000}
                  max={30000}
                  step={500}
                  value={timeoutMs()}
                  onInput={(event) => setTimeoutMs(event.currentTarget.value)}
                />
              </Field>
            </div>

            <div class="switch-row">
              <div class="switch-row-copy">
                <span class="switch-row-title">
                  {t("Allow decision state to leave this device")}
                </span>
                <span class="hint">
                  {t("Tool names, argument summaries and policy context are sent to the endpoint.")}
                </span>
              </div>
              <Switch
                checked={egressGranted()}
                onChange={(event) => setEgressGranted(event.currentTarget.checked)}
              />
            </div>
          </div>
        </div>

        <div class="settings-card">
          <h3>{t("Approval triage")}</h3>
          <p class="hint">
            {t(
              "The model may auto-approve a low-risk tool call only when its confidence passes the threshold. High-risk and unknown calls always ask you.",
            )}
          </p>
          <div class="switch-row">
            <div class="switch-row-copy">
              <span class="switch-row-title">{t("Triage approvals")}</span>
            </div>
            <Switch
              checked={triageEnabled()}
              onChange={(event) => setTriageEnabled(event.currentTarget.checked)}
            />
          </div>
          <div class="surface-form">
            <div class="surface-form-row">
              <Field label={t("Confidence threshold")}>
                <Input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={triageThreshold()}
                  onInput={(event) => setTriageThreshold(event.currentTarget.value)}
                />
              </Field>
              <Field
                label={t("Eligible tools")}
                description={t("Comma-separated tool ids that may be auto-approved.")}
              >
                <Input
                  value={triageTools()}
                  onInput={(event) => setTriageTools(event.currentTarget.value)}
                  placeholder="fs_write"
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <h3>{t("Tool output compaction")}</h3>
          <p class="hint">
            {t(
              "Long tool output can be replaced in the model context by a shorter form. The full output stays available locally.",
            )}
          </p>
          <div class="switch-row">
            <div class="switch-row-copy">
              <span class="switch-row-title">{t("Compact long tool output")}</span>
            </div>
            <Switch
              checked={compactionEnabled()}
              onChange={(event) => setCompactionEnabled(event.currentTarget.checked)}
            />
          </div>
          <div class="surface-form">
            <div class="surface-form-row">
              <Field label={t("Confidence threshold")}>
                <Input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={compactionThreshold()}
                  onInput={(event) => setCompactionThreshold(event.currentTarget.value)}
                />
              </Field>
              <Field label={t("Minimum characters")}>
                <Input
                  type="number"
                  min={1000}
                  max={100000}
                  step={1000}
                  value={compactionMinChars()}
                  onInput={(event) => setCompactionMinChars(event.currentTarget.value)}
                />
              </Field>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <Show when={status()?.reason && !ready()}>
            <p class="hint danger-text">{status()?.reason}</p>
          </Show>
          <div class="settings-actions">
            <Button variant="primary" disabled={busy()} onClick={() => void save()}>
              {t("Save")}
            </Button>
            <Button variant="secondary" disabled={testing()} onClick={() => void runTest()}>
              {t("Test connection")}
            </Button>
            <Show when={saved()}>
              <span class="saved-note" role="status">
                <IconCheck size={14} />
                {t("Saved")}
              </span>
            </Show>
          </div>
          <Show when={testResult()}>
            <p class="hint">{testResult()}</p>
          </Show>
        </div>
      </Show>
    </div>
  );
}
