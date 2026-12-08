// Register a browser-like DOM before any renderer module is imported, so the
// Solid renderers and the inert <template>/DOMParser parsing they rely on run
// under `bun test`.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "https://localhost/" });
}
if (!document.doctype) {
  document.insertBefore(
    document.implementation.createDocumentType("html", "", ""),
    document.documentElement,
  );
}

// happy-dom reports BackCompat even with a doctype; production index.html
// is standards mode, which KaTeX checks once at import time.
Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });

// Solid's client build and JSX transform are not Bun defaults.
import "./solid.bun";
