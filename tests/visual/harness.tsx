// Visual harness entry: installs the Tauri mock first, then renders the real
// app. Query parameters select theme, motion, language, platform and scenario;
// `shots.mjs` drives the matrix.

import "./tauri-mock";
import "@fontsource-variable/figtree";
import "@fontsource/maple-mono";
import "../../src/styles/app.css";

import { render } from "solid-js/web";
import { App } from "../../src/app/App";
import { nav } from "../../src/app/nav";
import { setPref } from "../../src/app/prefs";

const params = new URLSearchParams(window.location.search);
const scenario = params.get("scenario") ?? "transcript";
const theme = params.get("theme");
if (theme === "dark" || theme === "light") setPref("theme", theme);
const motion = params.get("motion");
if (motion === "reduced" || motion === "full") setPref("motion", motion);

render(() => <App />, document.getElementById("root")!);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (predicate()) return;
    await wait(16);
  }
}

async function waitForElement<T>(read: () => T | null | undefined): Promise<T> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const value = read();
    if (value) return value;
    await wait(16);
  }
  throw new Error("visual harness: element not found");
}

async function openProviderEditor() {
  nav.showSection("providers");
  await waitFor(() => nav.pages().some((page) => page.kind === "section"));
  nav.push({ kind: "provider", pool: "chat", providerId: "prov-anthropic" });
  await waitFor(() => nav.top()?.kind === "provider");
}

async function setupScenario() {
  switch (scenario) {
    case "providers":
      nav.showSection("providers");
      await waitFor(() => nav.pages().some((page) => page.kind === "section"));
      break;
    case "settings":
      nav.openSettings();
      await waitFor(() => nav.inSettings());
      break;
    case "artifact": {
      const card = await waitForElement(() =>
        document.querySelector<HTMLButtonElement>("button.artifact-card"),
      );
      card.click();
      await waitFor(() => document.querySelector(".artifact-view") !== null);
      break;
    }
    case "provider-fetch": {
      await openProviderEditor();
      const button = await waitForElement(() =>
        [...document.querySelectorAll("button")].find(
          (candidate) => candidate.textContent?.trim() === "Fetch models" && !candidate.disabled,
        ),
      );
      button.click();
      await waitFor(() => document.querySelectorAll(".fetch-row").length > 0);
      break;
    }
  }
  document.documentElement.dataset.visualReady = "1";
}

// Wait for the frame's deferred effects before navigating: the stack frame's
// page-stack effect skips its initial run, so an earlier push would be missed.
requestAnimationFrame(() => requestAnimationFrame(() => void setupScenario()));
