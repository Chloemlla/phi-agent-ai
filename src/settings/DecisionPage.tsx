// Decision model settings: a Jev-compatible endpoint that answers closed
// questions with calibrated probabilities. It never writes prose or executes
// tools; the node uses it for approval triage and long tool-output compaction.

import { Show, createSignal, onMount } from "solid-js";
import { Button, Field, Input, Switch } from "@rya-ui/solid";
import { configureDecision, getDecisionStatus, testDecision } from "../bridge";
import { errorText } from "../errors";
import { t, tArgs } from "../i18n";
import { IconCheck } from "../components/Icons";
import { notify } from "../ui/notifications";
import { SecretKeyField } from "./SecretKeyField";
import { SurfaceStatus } from "./SurfaceStatus";
import type { DecisionConfigInput, DecisionStatus } from "./types";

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

export function DecisionPage() {
  const [status, setStatus] = createSignal<DecisionStatus | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [testing, setTesting] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [testResult, setTestResult] = createSignal("");

  const [enabled, setEnabled] = createSignal(false);
  const [endpoint, setEndpoint] = createSignal("");
  const [model, setModel] = createSignal("");
  const [timeoutMs, setTimeoutMs] = createSignal("8000");
  const [egressGranted, setEgressGranted] = createSignal(false);
  const [triageEnabled, setTriageEnabled] = createSignal(false);
  const [triageThreshold, setTriageThreshold] = createSignal("0.92");
  const [triageTools, setTriageTools] = createSignal("shell_exec, fs_write");
  const [compactionEnabled, setCompactionEnabled] = createSignal(false);
  const [compactionThreshold, setCompactionThreshold] = createSignal("0.8");
  const [compactionMinChars, setCompactionMinChars] = createSignal("8000");
  const [keyInput, setKeyInput] = createSignal("");
  const [clearKey, setClearKey] = createSignal(false);

  function applyStatus(next: DecisionStatus | null) {
    setStatus(next);
    if (!next) return;
    setEnabled(next.enabled);
    setEndpoint(next.endpoint);
    setModel(next.model);
    setTimeoutMs(numberText(next.timeoutMs, 8000));
    setEgressGranted(next.egressGranted);
    setTriageEnabled(next.triageEnabled);
    setTriageThreshold(numberText(next.triageThreshold, 0.92));
    setTriageTools(next.triageTools.join(", "));
    setCompactionEnabled(next.compactionEnabled);
    setCompactionThreshold(numberText(next.compactionThreshold, 0.8));
    setCompactionMinChars(String(next.compactionMinChars || 8000));
    setKeyInput("");
    setClearKey(false);
    setTestResult("");
  }

  onMount(async () => {
    try {
      applyStatus(await getDecisionStatus());
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setLoading(false);
    }
  });

  function buildInput(): DecisionConfigInput {
    const parsedTimeout = Number.parseInt(timeoutMs(), 10);
    const parsedTriage = Number.parseFloat(triageThreshold());
    const parsedCompaction = Number.parseFloat(compactionThreshold());
    const parsedMinChars = Number.parseInt(compactionMinChars(), 10);
    return {
      enabled: enabled(),
      endpoint: endpoint().trim(),
      apiKey: clearKey() ? "" : keyInput().trim() || null,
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
            <Field label={t("Endpoint")} description={t("Full URL of the decisions endpoint.")}>
              <Input
                value={endpoint()}
                onInput={(event) => setEndpoint(event.currentTarget.value)}
                placeholder="https://api.example.com/v1/decisions"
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

            <div class="surface-form-row">
              <Field label={t("Model")}>
                <Input
                  value={model()}
                  onInput={(event) => setModel(event.currentTarget.value)}
                  placeholder={t("Decision model id")}
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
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
