// Shared settings chrome: section icons, the unsaved-changes guard and the
// pane loading marker. Both end-specific views render these, so the wording
// and icon language never drift between desktop and mobile.

import { Show } from "solid-js";
import { Button, Spinner } from "@rya-ui/solid";
import {
  IconBrain,
  IconImage,
  IconScale,
  IconServer,
  IconSettings,
  IconSparkles,
} from "../../../components/Icons";
import { t } from "../../../i18n";
import type { SettingsSectionId } from "../../../core/settings/schema";

export function SettingsSectionIcon(props: { id: SettingsSectionId; size?: number }) {
  const size = () => props.size ?? 16;
  return (
    <Show when={props.id === "general"} fallback={<SectionIcon id={props.id} size={size()} />}>
      <IconSettings size={size()} />
    </Show>
  );
}

function SectionIcon(props: { id: SettingsSectionId; size: number }) {
  switch (props.id) {
    case "providers":
    case "image-gateway":
    case "decision-gateway":
      return <IconServer size={props.size} />;
    case "image":
      return <IconImage size={props.size} />;
    case "decision":
      return <IconScale size={props.size} />;
    case "auxiliary":
      return <IconSparkles size={props.size} />;
    default:
      return <IconBrain size={props.size} />;
  }
}

export function SettingsLeaveGuard(props: { onDiscard: () => void; onCancel: () => void }) {
  return (
    <div class="draft-guard settings-leave-guard" role="alert">
      <span>{t("Discard unsaved changes?")}</span>
      <div class="draft-guard-actions">
        <Button variant="destructive" onClick={() => props.onDiscard()}>
          {t("Discard")}
        </Button>
        <Button variant="secondary" onClick={() => props.onCancel()}>
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}

export function SettingsPaneLoading() {
  return (
    <div class="settings-pane-loading" role="status">
      <Spinner size="sm" />
      <span>{t("Loading…")}</span>
    </div>
  );
}
