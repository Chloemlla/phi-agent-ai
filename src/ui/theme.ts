// Applies the node's theme preference to the document. The resolved theme is
// written as `data-theme` on <html>, which is also what rya-ui's tokens read.
// The preference is cached in localStorage so the very first paint matches
// the last session instead of flashing the OS theme before bootstrap arrives.

import { normalizeTheme, resolveTheme, type ThemePreference } from "../core/settings/preferences";
import { platform } from "../platform";

const STORAGE_KEY = "phi.theme";
/** rya's body background per mode; painting it natively avoids a white flash. */
const WINDOW_BACKGROUND = { light: "#f4f3f0", dark: "#141413" } as const;

let unwatch: (() => void) | undefined;
let watching: ThemePreference | null = null;

function prefersDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

function paint(preference: ThemePreference) {
  if (typeof document === "undefined") return;
  const resolved = resolveTheme(preference, prefersDark());
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  platform.setWindowBackground(WINDOW_BACKGROUND[resolved]);
}

function storedTheme(): ThemePreference {
  try {
    return normalizeTheme(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return "system";
  }
}

function watch(preference: ThemePreference) {
  if (watching === preference) return;
  unwatch?.();
  unwatch = undefined;
  watching = preference;
  paint(preference);
  if (preference !== "system" || typeof window === "undefined") return;
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => paint(preference);
  query.addEventListener("change", onChange);
  unwatch = () => query.removeEventListener("change", onChange);
}

/** Mirror the cached preference before the first render. */
export function initTheme(): void {
  watch(storedTheme());
}

/** Apply and remember a preference chosen in settings. */
export function setThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Persistence is best-effort; the node remains the source of truth.
  }
  watch(preference);
}

/** Apply the node's stored preference after bootstrap or a refresh. */
export function syncTheme(value: unknown): void {
  const preference = normalizeTheme(value);
  try {
    window.localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Persistence is best-effort; the node remains the source of truth.
  }
  watch(preference);
}
