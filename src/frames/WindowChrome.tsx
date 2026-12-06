// Platform window chrome. Scenes never branch on platform; only frames and
// top bars mount these controls based on env.capabilities().chrome.

import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { env } from "../app/env";
import { CaptionGlyph } from "../components/Icons";
import { t } from "../i18n";
import { platform } from "../platform";

/** Reserves space for native macOS traffic-light window controls. */
export function TrafficLightInset() {
  return (
    <Show when={env.capabilities().chrome === "traffic-lights"}>
      <div class="traffic-inset" aria-hidden="true" data-tauri-drag-region="" />
    </Show>
  );
}

/** Frameless Windows / Linux window caption buttons wired to Tauri. */
export function CaptionButtons() {
  const [maximized, setMaximized] = createSignal(false);

  onMount(() => {
    if (env.capabilities().chrome !== "caption-buttons") return;
    let active = true;
    const sync = () => {
      void platform.isMaximized().then((value) => {
        if (active) setMaximized(value);
      });
    };
    sync();
    let unlisten: (() => void) | undefined;
    void platform.onWindowResized(sync).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    onCleanup(() => {
      active = false;
      unlisten?.();
    });
  });

  return (
    <Show when={env.capabilities().chrome === "caption-buttons"}>
      <div class="caption-buttons" role="group" aria-label={t("chrome.controls")}>
        <button
          type="button"
          class="caption-btn"
          aria-label={t("chrome.minimize")}
          title={t("chrome.minimize")}
          onClick={() => platform.minimizeWindow()}
        >
          <CaptionGlyph kind="minimize" />
        </button>
        <button
          type="button"
          class="caption-btn"
          aria-label={maximized() ? t("chrome.restore") : t("chrome.maximize")}
          title={maximized() ? t("chrome.restore") : t("chrome.maximize")}
          onClick={() => platform.toggleMaximize()}
        >
          <CaptionGlyph kind={maximized() ? "restore" : "maximize"} />
        </button>
        <button
          type="button"
          class="caption-btn"
          data-kind="close"
          aria-label={t("chrome.close")}
          title={t("chrome.close")}
          onClick={() => platform.closeWindow()}
        >
          <CaptionGlyph kind="close" />
        </button>
      </div>
    </Show>
  );
}
