import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// Every Tauri webview understands woff2. Fontsource CSS also lists a legacy
// woff fallback for each face; dropping it halves the bundled font payload
// without changing what the app can render.
function woff2Only(): Plugin {
  return {
    name: "woff2-only-fonts",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("@fontsource")) return null;
      return code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "");
    },
  };
}

// MiSans strokes read heavier than Latin at the same nominal weight. Its
// "Normal" cut (350) is served as CSS weight 400 so mixed Chinese/Latin text
// keeps an even color; Medium and Demibold keep their own weights.
function misansNormalAsRegular(): Plugin {
  return {
    name: "misans-normal-as-regular",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("MiSans-Normal.min.css")) return null;
      return code.replace(/font-weight:\s*350/g, "font-weight:400");
    },
  };
}

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [woff2Only(), misansNormalAsRegular(), solid()],

  // Tauri ships modern webviews (WebView2 / WKWebView / WebKitGTK), so we can
  // target ES2021 and skip legacy transpilation and modulepreload polyfills.
  build: {
    target: "es2021",
    // Tauri webviews understand modern CSS; do not downlevel it for size.
    cssTarget: false,
    minify: "oxc",
    cssMinify: "lightningcss",
    sourcemap: false,
    modulePreload: { polyfill: false },
  },

  // Pre-bundle the hot dependencies once so dev startup does not discover them
  // lazily, and warm the entry files for faster first paint in dev.
  optimizeDeps: {
    include: [
      "solid-js",
      "solid-js/web",
      "@tauri-apps/api/core",
      "@tauri-apps/api/event",
    ],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    warmup: {
      clientFiles: ["./src/index.tsx", "./src/App.tsx"],
    },
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
