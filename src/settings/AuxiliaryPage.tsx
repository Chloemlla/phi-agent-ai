// Auxiliary model roles: session titles and memory maintenance are small
// service calls, not agent runs. Each role can bind to a provider/model and
// needs an explicit egress grant; an unbound role simply stays off.

import { For, Show, createSignal, onMount } from "solid-js";
import { Button, Field, Input, Select, Switch } from "@rya-ui/solid";
import { clearAuxiliaryRole, listAuxiliaryRoles, setAuxiliaryRole } from "../bridge";
import { errorText } from "../errors";
import { t } from "../i18n";
import { IconCheck, IconSparkles } from "../components/Icons";
import { notify } from "../ui/notifications";
import { SurfaceStatus } from "./SurfaceStatus";
import { THINKING_LEVELS, type ProviderView, type ThinkingLevel } from "../types";
import type { AuxiliaryRoleView } from "./types";

const ROLE_COPY: Record<string, { title: string; description: string }> = {
  session_title: {
    title: "Session titles",
    description:
      "Writes a short title after the first reply. A title you set by hand is never overwritten.",
  },
  memory_maintenance: {
    title: "Memory maintenance",
    description: "Merges duplicate facts and proposes corrections in the background.",
  },
  summarizer: {
    title: "Summaries",
    description: "Shortens long context or tool output when a summary is needed.",
  },
};

type RoleDraft = {
  providerId: string;
  model: string;
  thinking: string;
  egressGranted: boolean;
};

function draftOf(view: AuxiliaryRoleView): RoleDraft {
  return {
    providerId: view.providerId ?? "",
    model: view.model,
    thinking: view.thinking ?? "",
    egressGranted: view.egressGranted,
  };
}

function emptyDraft(): RoleDraft {
  return { providerId: "", model: "", thinking: "", egressGranted: false };
}

function effortLabel(value: ThinkingLevel): string {
  switch (value) {
    case "off":
      return t("off");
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

export function AuxiliaryPage(props: { providers: ProviderView[] }) {
  const [roles, setRoles] = createSignal<AuxiliaryRoleView[]>([]);
  const [drafts, setDrafts] = createSignal<Record<string, RoleDraft>>({});
  const [loading, setLoading] = createSignal(true);
  const [busyRole, setBusyRole] = createSignal<string | null>(null);
  const [savedRole, setSavedRole] = createSignal<string | null>(null);

  function acceptRoles(views: AuxiliaryRoleView[]) {
    setRoles(views);
    const next: Record<string, RoleDraft> = {};
    for (const view of views) next[view.role] = draftOf(view);
    setDrafts(next);
  }

  onMount(async () => {
    try {
      acceptRoles(await listAuxiliaryRoles());
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setLoading(false);
    }
  });

  function updateDraft(role: string, patch: Partial<RoleDraft>) {
    setDrafts((current) => ({
      ...current,
      [role]: { ...(current[role] ?? emptyDraft()), ...patch },
    }));
  }

  function draft(role: string): RoleDraft {
    return drafts()[role] ?? emptyDraft();
  }

  function providerOptions(role: string) {
    const items = [{ value: "", label: t("Active provider") }];
    const known = new Set(props.providers.map((provider) => provider.id));
    for (const provider of props.providers) {
      items.push({ value: provider.id, label: provider.name });
    }
    const current = draft(role).providerId;
    if (current && !known.has(current)) items.push({ value: current, label: current });
    return items;
  }

  function modelSuggestions(role: string): string[] {
    const providerId = draft(role).providerId;
    const provider = props.providers.find((candidate) => candidate.id === providerId);
    if (!provider) {
      return props.providers.flatMap((candidate) =>
        candidate.models.filter((model) => model.enabled).map((model) => model.id),
      );
    }
    return provider.models.filter((model) => model.enabled).map((model) => model.id);
  }

  function acceptRole(updated: AuxiliaryRoleView) {
    setRoles((current) => current.map((view) => (view.role === updated.role ? updated : view)));
    updateDraft(updated.role, draftOf(updated));
  }

  async function save(role: string) {
    const current = draft(role);
    if (!current.model.trim()) {
      notify(t("Auxiliary model is empty"), { tone: "danger" });
      return;
    }
    setBusyRole(role);
    try {
      acceptRole(
        await setAuxiliaryRole(role, {
          providerId: current.providerId || null,
          model: current.model.trim(),
          thinking: current.thinking || null,
          egressGranted: current.egressGranted,
        }),
      );
      setSavedRole(role);
      window.setTimeout(() => setSavedRole((value) => (value === role ? null : value)), 1800);
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setBusyRole(null);
    }
  }

  async function clear(role: string) {
    setBusyRole(role);
    try {
      await clearAuxiliaryRole(role);
      const views = await listAuxiliaryRoles();
      const updated = views.find((view) => view.role === role);
      if (updated) acceptRole(updated);
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setBusyRole(null);
    }
  }

  return (
    <div class="settings-section surface-page">
      <div class="settings-page-head">
        <div>
          <h1>{t("Auxiliary models")}</h1>
          <p class="settings-subtitle">
            {t(
              "Small background calls that keep the workspace tidy. Each role is independent and stays off until you bind a model and allow its content to leave this device.",
            )}
          </p>
        </div>
      </div>

      <Show when={loading()}>
        <p class="hint">{t("Loading…")}</p>
      </Show>

      <Show when={!loading() && roles().length === 0}>
        <p class="hint">{t("Auxiliary models are not available on this node.")}</p>
      </Show>

      <For each={roles()}>
        {(view) => {
          const role = view.role;
          const copy = ROLE_COPY[role] ?? { title: role, description: "" };
          const current = () => draft(role);
          return (
            <div class="settings-card">
              <div class="surface-card-head">
                <span class="surface-card-icon">
                  <IconSparkles size={16} />
                </span>
                <div class="surface-card-copy">
                  <h3>{t(copy.title)}</h3>
                  <p class="hint">{t(copy.description)}</p>
                </div>
                <SurfaceStatus
                  ready={view.ready}
                  label={view.ready ? t("Ready") : view.configured ? t("Needs setup") : t("Off")}
                />
              </div>

              <div class="surface-form">
                <div class="surface-form-row">
                  <Field label={t("Provider")}>
                    <Select
                      aria-label={t("Provider")}
                      value={current().providerId}
                      items={providerOptions(role)}
                      onValueChange={(value) => {
                        if (value !== null) updateDraft(role, { providerId: value });
                      }}
                    />
                  </Field>
                  <Field label={t("Model")}>
                    <Input
                      value={current().model}
                      onInput={(event) => updateDraft(role, { model: event.currentTarget.value })}
                      placeholder={t("Model id")}
                      list={`aux-models-${role}`}
                      autocomplete="off"
                      spellcheck={false}
                    />
                    <datalist id={`aux-models-${role}`}>
                      <For each={modelSuggestions(role)}>{(id) => <option value={id} />}</For>
                    </datalist>
                  </Field>
                  <Field label={t("Thinking effort")}>
                    <Select
                      aria-label={t("Thinking effort")}
                      value={current().thinking}
                      items={[
                        { value: "", label: t("Default") },
                        ...THINKING_LEVELS.map((level) => ({
                          value: level,
                          label: effortLabel(level),
                        })),
                      ]}
                      onValueChange={(value) => {
                        if (value !== null) updateDraft(role, { thinking: value });
                      }}
                    />
                  </Field>
                </div>

                <div class="switch-row">
                  <div class="switch-row-copy">
                    <span class="switch-row-title">{t("Allow this role to send its input")}</span>
                    <span class="hint">
                      {t("The bound model receives only the content this role needs.")}
                    </span>
                  </div>
                  <Switch
                    checked={current().egressGranted}
                    onChange={(event) =>
                      updateDraft(role, { egressGranted: event.currentTarget.checked })
                    }
                  />
                </div>
              </div>

              <Show when={view.reason && !view.ready}>
                <p class="hint danger-text">{view.reason}</p>
              </Show>

              <div class="settings-actions">
                <Button
                  variant="primary"
                  disabled={busyRole() === role || !current().model.trim()}
                  onClick={() => void save(role)}
                >
                  {t("Save")}
                </Button>
                <Show when={view.configured}>
                  <Button
                    variant="secondary"
                    disabled={busyRole() === role}
                    onClick={() => void clear(role)}
                  >
                    {t("Unbind")}
                  </Button>
                </Show>
                <Show when={savedRole() === role}>
                  <span class="saved-note" role="status">
                    <IconCheck size={14} />
                    {t("Saved")}
                  </span>
                </Show>
              </div>
            </div>
          );
        }}
      </For>
    </div>
  );
}
