// General settings: workspace boundary, appearance, language, chat input and
// node facts. Preferences are stored on the node so every shell agrees.

import { Show, createSignal } from "solid-js";
import { Button, IconButton, Input, Select } from "@rya-ui/solid";
import {
  setLanguage as setNodeLanguage,
  setSendKey as setNodeSendKey,
  setTheme as setNodeTheme,
  setWorkspace as setNodeWorkspace,
} from "../bridge";
import {
  normalizeSendKey,
  normalizeTheme,
  type SendKeyPreference,
  type ThemePreference,
} from "../core/settings/preferences";
import { isMacPlatform, isMobileShell } from "../layout/environment";
import { setLang, t, tArgs } from "../i18n";
import { errorText } from "../errors";
import { IconCheck, IconFolderOpen } from "../components/Icons";
import { notify } from "../ui/notifications";
import { setThemePreference } from "../ui/theme";
import type { UiPreferences } from "../types";

import { platform } from "../platform";

type SavedKey = "workspace" | "language" | "theme" | "sendKey";

function platformLabel(value: string): string {
  switch (value) {
    case "windows":
      return t("Windows");
    case "macos":
      return t("macOS");
    case "linux":
      return t("Linux");
    case "android":
      return t("Android");
    case "ios":
      return t("iOS");
    default:
      return value;
  }
}

export function GeneralPage(props: {
  workspace: string;
  language: string;
  preferences: UiPreferences | null;
  nodeId: string;
  dataDir: string;
  version: string;
  platform: string;
  onRefresh: () => Promise<void>;
}) {
  const [workspace, setWorkspace] = createSignal(props.workspace);
  const [language, setLanguage] = createSignal(props.language === "zh-CN" ? "zh-CN" : "en");
  const [theme, setTheme] = createSignal<ThemePreference>(normalizeTheme(props.preferences?.theme));
  const [sendKey, setSendKey] = createSignal<SendKeyPreference>(
    normalizeSendKey(props.preferences?.sendKey),
  );
  const [busy, setBusy] = createSignal(false);
  const [preferenceBusy, setPreferenceBusy] = createSignal(false);
  const [saved, setSaved] = createSignal<SavedKey | null>(null);

  function flash(key: SavedKey) {
    setSaved(key);
    window.setTimeout(() => setSaved((current) => (current === key ? null : current)), 1800);
  }

  async function chooseWorkspace() {
    try {
      const picked = await platform.openDirectory(workspace() || undefined);
      if (picked) setWorkspace(picked);
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    }
  }

  async function openDataFolder() {
    try {
      await platform.revealInFolder(props.dataDir);
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    }
  }

  async function saveWorkspace() {
    setBusy(true);
    try {
      const savedPath = await setNodeWorkspace(workspace());
      setWorkspace(savedPath);
      await props.onRefresh().catch(() => undefined);
      flash("workspace");
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  async function saveLanguage() {
    setBusy(true);
    try {
      const savedLanguage = await setNodeLanguage(language());
      setLang(savedLanguage);
      await props.onRefresh().catch(() => undefined);
      flash("language");
    } catch (error) {
      notify(errorText(error), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  async function chooseTheme(value: string | null) {
    if (!value || preferenceBusy()) return;
    const next = normalizeTheme(value);
    const previous = theme();
    if (next === previous) return;
    setPreferenceBusy(true);
    setTheme(next);
    // Paint immediately; the node is the durable record and refresh below
    // re-reads it for every other surface.
    setThemePreference(next);
    try {
      const preferences = await setNodeTheme(next);
      setThemePreference(normalizeTheme(preferences.theme));
      await props.onRefresh().catch(() => undefined);
      flash("theme");
    } catch (error) {
      setTheme(previous);
      setThemePreference(previous);
      notify(errorText(error), { tone: "danger" });
    } finally {
      setPreferenceBusy(false);
    }
  }

  async function chooseSendKey(value: string | null) {
    if (!value || preferenceBusy()) return;
    const next = normalizeSendKey(value);
    const previous = sendKey();
    if (next === previous) return;
    setPreferenceBusy(true);
    setSendKey(next);
    try {
      const preferences = await setNodeSendKey(next);
      setSendKey(normalizeSendKey(preferences.sendKey));
      await props.onRefresh().catch(() => undefined);
      flash("sendKey");
    } catch (error) {
      setSendKey(previous);
      notify(errorText(error), { tone: "danger" });
    } finally {
      setPreferenceBusy(false);
    }
  }

  const modifier = () => (isMacPlatform() ? "⌘+Enter" : "Ctrl+Enter");

  return (
    <div class="settings-section general-page">
      <div class="settings-page-head">
        <div>
          <h1>{t("General")}</h1>
          <p class="settings-subtitle">
            {t(
              "Workspace boundary, appearance, language and the node this window is connected to.",
            )}
          </p>
        </div>
      </div>

      <section class="settings-group">
        <div class="settings-card">
          <div class="settings-row settings-row--stacked">
            <div class="settings-row-copy">
              <span class="settings-row-label">
                {t("Workspace")}
                <Show when={saved() === "workspace"}>
                  <span class="saved-note" role="status">
                    <IconCheck size={14} />
                    {t("Saved")}
                  </span>
                </Show>
              </span>
              <span class="settings-row-help">{t("The folder the agent may read and edit.")}</span>
            </div>
            <div class="settings-path">
              <Input
                class="settings-input"
                value={workspace()}
                onInput={(event) => setWorkspace(event.currentTarget.value)}
                placeholder={t("Absolute workspace path")}
                aria-label={t("Workspace")}
              />
              <IconButton
                variant="secondary"
                class="settings-path-pick"
                icon={<IconFolderOpen size={16} />}
                label={t("Choose folder")}
                title={t("Choose folder")}
                disabled={busy()}
                onClick={() => void chooseWorkspace()}
              />
              <Button variant="primary" disabled={busy()} onClick={() => void saveWorkspace()}>
                {t("Save")}
              </Button>
            </div>
          </div>

          <div class="settings-row">
            <div class="settings-row-copy">
              <span class="settings-row-label">{t("Appearance")}</span>
              <span class="settings-row-help">
                {t("Follow the system, or always use the light or dark appearance.")}
              </span>
            </div>
            <div class="settings-row-control">
              <Show when={saved() === "theme"}>
                <span class="saved-note" role="status">
                  <IconCheck size={14} />
                  {t("Saved")}
                </span>
              </Show>
              <div class="settings-select">
                <Select
                  aria-label={t("Appearance")}
                  value={theme()}
                  items={[
                    { value: "system", label: t("System") },
                    { value: "light", label: t("Light") },
                    { value: "dark", label: t("Dark") },
                  ]}
                  onValueChange={(value) => void chooseTheme(value)}
                />
              </div>
            </div>
          </div>

          <div class="settings-row">
            <div class="settings-row-copy">
              <span class="settings-row-label">{t("Chat input")}</span>
              <span class="settings-row-help">
                {sendKey() === "mod_enter"
                  ? tArgs("{shortcut} sends; Enter adds a newline.", { shortcut: modifier() })
                  : t("Enter sends; Shift+Enter adds a newline.")}
              </span>
            </div>
            <div class="settings-row-control">
              <Show when={saved() === "sendKey"}>
                <span class="saved-note" role="status">
                  <IconCheck size={14} />
                  {t("Saved")}
                </span>
              </Show>
              <div class="settings-select">
                <Select
                  aria-label={t("Send with")}
                  value={sendKey()}
                  items={[
                    { value: "enter", label: t("Enter") },
                    { value: "mod_enter", label: modifier() },
                  ]}
                  onValueChange={(value) => void chooseSendKey(value)}
                />
              </div>
            </div>
          </div>

          <div class="settings-row">
            <div class="settings-row-copy">
              <span class="settings-row-label">{t("Interface language")}</span>
              <span class="settings-row-help">
                {t("Changes apply to this node and to every shell connected to it.")}
              </span>
            </div>
            <div class="settings-row-control">
              <Show when={saved() === "language"}>
                <span class="saved-note" role="status">
                  <IconCheck size={14} />
                  {t("Saved")}
                </span>
              </Show>
              <div class="settings-select">
                <Select
                  aria-label={t("Interface language")}
                  value={language()}
                  items={[
                    { value: "en", label: t("English") },
                    { value: "zh-CN", label: t("Chinese (Simplified)") },
                  ]}
                  onValueChange={(value) => {
                    if (value) setLanguage(value);
                  }}
                />
              </div>
              <Button variant="primary" disabled={busy()} onClick={() => void saveLanguage()}>
                {t("Save")}
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-group">
        <h2 class="settings-group-title">{t("About")}</h2>
        <div class="settings-card">
          <dl class="settings-facts">
            <div class="settings-fact">
              <dt>{t("Version")}</dt>
              <dd class="mono">{props.version || "—"}</dd>
            </div>
            <div class="settings-fact">
              <dt>{t("Node")}</dt>
              <dd class="mono">{props.nodeId || "—"}</dd>
            </div>
            <div class="settings-fact">
              <dt>{t("Data directory")}</dt>
              <dd class="mono">{props.dataDir || "—"}</dd>
            </div>
            <div class="settings-fact">
              <dt>{t("Platform")}</dt>
              <dd>{props.platform ? platformLabel(props.platform) : "—"}</dd>
            </div>
          </dl>
          <Show when={!isMobileShell() && props.dataDir}>
            <div class="settings-actions">
              <Button variant="secondary" onClick={() => void openDataFolder()}>
                <IconFolderOpen size={14} />
                {t("Open data folder")}
              </Button>
            </div>
          </Show>
        </div>
      </section>
    </div>
  );
}
