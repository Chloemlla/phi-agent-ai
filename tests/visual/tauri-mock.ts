// Installs a fixture-backed Tauri bridge before the app modules evaluate.
// The harness renders the real App; every command returns deterministic data.

import { createFixtures } from "./fixtures";

type Args = Record<string, unknown>;
type Handler = (args: Args) => unknown;

export function installTauriMock() {
  const fixtures = createFixtures(new URLSearchParams(window.location.search));
  const callbacks = new Map<number, (payload: unknown) => void>();
  let nextId = 1;

  const handlers: Record<string, Handler> = {
    get_bootstrap: () => fixtures.bootstrap,
    get_session: ({ sessionId }) => fixtures.session(String(sessionId)),
    list_providers: ({ gateway }) => fixtures.providers(String(gateway)),
    preview_models: ({ providerId }) => fixtures.previewModels(String(providerId)),
    describe_models: ({ modelIds }) => fixtures.describeModels(modelIds as string[]),
    read_artifact: ({ path }) => fixtures.artifact(String(path)),
    settle_auxiliary: () => null,
    recent_photos: () => JSON.stringify({ authorized: false, photos: [] }),
  };

  async function invoke(cmd: string, args: Args = {}) {
    const handler = handlers[cmd];
    if (handler) return handler(args);
    if (cmd === "plugin:event|listen") return nextId++;
    if (cmd === "plugin:event|unlisten" || cmd === "plugin:event|emit") return null;
    if (cmd.startsWith("plugin:window|")) {
      return cmd === "plugin:window|is_maximized" ? false : null;
    }
    if (cmd.startsWith("plugin:")) return null;
    console.info(`[visual] unhandled command: ${cmd}`);
    return null;
  }

  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    value: {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main", windowLabel: "main" },
      },
      invoke,
      transformCallback(callback: (payload: unknown) => void) {
        const id = nextId++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id: number) {
        callbacks.delete(id);
      },
    },
  });
}

installTauriMock();
