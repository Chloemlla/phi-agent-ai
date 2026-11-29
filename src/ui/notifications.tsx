// Operation outcomes (a failed save, a deleted session, a copied block)
// surface as rya-ui toasts. Field validation stays inline with the field it
// belongs to. This module is the app's only toast entry point: callers pass
// the message and tone; the stores own placement, dedupe and lifetime.

import { Show } from "solid-js";
import { Toaster, createToaster, type ToastVariant, type ToasterStore } from "@rya-ui/solid";
import { t } from "../i18n";
import { isMobileShell } from "../layout/environment";

export type NotificationTone = "info" | "success" | "warning" | "danger";

export interface NotificationAction {
  label: string;
  onClick: () => void;
}

export interface NotificationOptions {
  tone?: NotificationTone;
  /** Auto-dismiss delay in ms; action toasts stay until dismissed. */
  duration?: number;
  action?: NotificationAction;
}

const DEFAULT_DURATION: Record<NotificationTone, number> = {
  info: 4000,
  success: 3600,
  warning: 5000,
  danger: 6000,
};

const VARIANT: Record<NotificationTone, ToastVariant> = {
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "danger",
};

// Desktop keeps toasts in the composer corner; mobile puts them under the app
// bar so they never cover the composer. Ark fixes a placement per store, so
// there is one store per shell and `notify` routes to the active one.
const desktopToaster: ToasterStore = createToaster({ placement: "bottom-end" });
const mobileToaster: ToasterStore = createToaster({ placement: "top" });

function toaster(): ToasterStore {
  return isMobileShell() ? mobileToaster : desktopToaster;
}

// Identical visible messages collapse instead of stacking: the newest copy
// replaces the previous one, which also restarts its timer.
const active = new Map<string, string>();

export function notify(message: string, options: NotificationOptions = {}): string {
  const text = String(message ?? "").trim();
  if (!text) return "";
  const tone = options.tone ?? "info";
  const key = `${tone}\u0000${text}`;
  const previous = active.get(key);
  if (previous) toaster().dismiss(previous);
  const id = toaster().create({
    title: text,
    variant: VARIANT[tone],
    // An action needs a human decision; never time it out.
    duration: options.action
      ? Number.POSITIVE_INFINITY
      : (options.duration ?? DEFAULT_DURATION[tone]),
    ...(options.action ? { action: options.action } : {}),
  });
  active.set(key, id);
  return id;
}

export function NotificationContainer() {
  return (
    <Show
      when={isMobileShell()}
      fallback={
        <Toaster toaster={desktopToaster} label={t("Notifications")} closeLabel={t("Dismiss")} />
      }
    >
      <Toaster toaster={mobileToaster} label={t("Notifications")} closeLabel={t("Dismiss")} />
    </Show>
  );
}
