/* @refresh reload */

// Local-first fonts: bundled at build time, never fetched at runtime.
// Figtree carries Latin UI text, Maple Mono carries code. Chinese uses the
// platform UI face (Microsoft YaHei UI / PingFang SC / Noto Sans CJK).
import "@fontsource-variable/figtree/wght.css";
import "@fontsource/maple-mono/400.css";
import "@fontsource/maple-mono/500.css";

// rya-ui: design tokens, base reset and component styles. Loaded before the
// app stylesheet so unlayered app CSS still wins over the rya layers.
import "@rya-ui/styles";

import { ErrorBoundary } from "solid-js";
import { render } from "solid-js/web";
import { Button } from "@rya-ui/solid";
import App from "./app/App";
import { setLang, t } from "./i18n";
import { initTheme } from "./ui/theme";

// Mirror the browser language before bootstrap so the first paint (loading
// state included) has the right document language. The node's saved setting
// corrects it once Bootstrap arrives.
const initialLang = navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
setLang(initialLang);

// Same idea for the theme: paint the cached choice (or the OS scheme) before
// the node answers, so the first frame never flashes the wrong mode.
initTheme();

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 240 ? `${message.slice(0, 240)}…` : message;
}

render(
  () => (
    <ErrorBoundary
      fallback={(error) => (
        <div style={{ display: "flex", height: "100%" }}>
          <div class="empty-state">
            <h1 class="empty-title">{t("Something went wrong.")}</h1>
            <p class="empty-text">{errorText(error)}</p>
            <Button variant="primary" onClick={() => window.location.reload()}>
              {t("Reload")}
            </Button>
          </div>
        </div>
      )}
    >
      <App />
    </ErrorBoundary>
  ),
  document.getElementById("root") as HTMLElement,
);
