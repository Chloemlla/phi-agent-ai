// Follow the visible viewport during IME animation. Android edge-to-edge
// WebViews can keep visualViewport unchanged, so native insets cap its height.
import { createSignal, onCleanup, onMount } from "solid-js";

export type NativeViewport = { height: number; keyboard: boolean };
export const [keyboardVisible, setKeyboardVisible] = createSignal(false);

export function visibleAppHeight(visualHeight: number, nativeHeight?: number): number {
  return nativeHeight !== undefined && nativeHeight > 0
    ? Math.min(visualHeight, nativeHeight)
    : visualHeight;
}

export function useVisualViewport() {
  onMount(() => {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    let baseline = window.innerHeight;
    const update = () => {
      if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
      const native = (window as Window & { __PHI_VIEWPORT__?: NativeViewport }).__PHI_VIEWPORT__;
      const height = visibleAppHeight(viewport?.height ?? window.innerHeight, native?.height);
      baseline = Math.max(baseline, window.innerHeight);
      const visible = native?.keyboard ?? baseline - height > 120;
      setKeyboardVisible(visible);
      root.toggleAttribute("data-keyboard", visible);
      root.style.setProperty("--app-height", `${height}px`);
      root.style.setProperty("--app-top", `${viewport?.offsetTop ?? 0}px`);
    };
    const orient = () => {
      baseline = window.innerHeight;
      update();
    };
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("phi-viewport", update);
    window.addEventListener("orientationchange", orient);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    update();
    onCleanup(() => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("phi-viewport", update);
      window.removeEventListener("orientationchange", orient);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      root.style.removeProperty("--app-height");
      root.style.removeProperty("--app-top");
      root.removeAttribute("data-keyboard");
      setKeyboardVisible(false);
    });
  });
}
