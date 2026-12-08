// Follow the visible viewport during IME animation instead of moving only the
// composer. The transcript and composer always share one resized flex layout.
import { createSignal, onCleanup, onMount } from "solid-js";

export const [keyboardVisible, setKeyboardVisible] = createSignal(false);

export function useVisualViewport() {
  onMount(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let baseline = window.innerHeight;
    const update = () => {
      if (viewport.scale !== 1) return;
      baseline = Math.max(baseline, window.innerHeight);
      // Blur starts dismissal but the IME remains visible until resize ends.
      // Do not expose attachments underneath a still-animating keyboard.
      const visible = baseline - viewport.height > 120;
      setKeyboardVisible(visible);
      root.toggleAttribute("data-keyboard", visible);
      root.style.setProperty("--app-height", `${viewport.height}px`);
      root.style.setProperty("--app-top", `${viewport.offsetTop}px`);
    };
    const orient = () => {
      baseline = window.innerHeight;
      update();
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("orientationchange", orient);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    update();
    onCleanup(() => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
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
