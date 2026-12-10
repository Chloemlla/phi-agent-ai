// Platform capabilities. Everything the webview cannot portably do — native
// window chrome, folder pickers, external links, the OS back button — enters
// the app through this module. Business and view code consume these functions
// instead of importing Tauri plugins directly.

import { exit, onBackButtonPress } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";

type WindowHandle = ReturnType<typeof getCurrentWindow>;

function windowHandle(): WindowHandle | null {
  try {
    return getCurrentWindow();
  } catch {
    // Browser previews have no native window.
    return null;
  }
}

export function isNativeDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function ignoreFailure(promise: Promise<unknown>): void {
  void promise.catch(() => undefined);
}

export type RecentPhoto = { uri: string; thumbnail: string };
export type RecentPhotos = { authorized: boolean; photos: RecentPhoto[] };

export const platform = {
  async recentPhotos(request = false): Promise<RecentPhotos> {
    if (!isNativeDesktop()) return { authorized: false, photos: [] };
    return JSON.parse(await invoke<string>("recent_photos", { request })) as RecentPhotos;
  },
  minimizeWindow(): void {
    const handle = windowHandle();
    if (handle) ignoreFailure(handle.minimize());
  },

  toggleMaximize(): void {
    const handle = windowHandle();
    if (handle) ignoreFailure(handle.toggleMaximize());
  },

  closeWindow(): void {
    const handle = windowHandle();
    if (handle) ignoreFailure(handle.close());
  },

  async isMaximized(): Promise<boolean> {
    const handle = windowHandle();
    if (!handle) return false;
    try {
      return await handle.isMaximized();
    } catch {
      return false;
    }
  },

  /** Paint the native window background behind the webview (theme changes). */
  setWindowBackground(color: string): void {
    const handle = windowHandle();
    if (!handle || typeof handle.setBackgroundColor !== "function") return;
    ignoreFailure(handle.setBackgroundColor(color));
  },

  /** Subscribe to window resize events; resolves to an unsubscribe function. */
  async onWindowResized(handler: () => void): Promise<() => void> {
    const handle = windowHandle();
    if (!handle) return () => undefined;
    try {
      const unlisten = await handle.onResized(handler);
      return () => unlisten();
    } catch {
      return () => undefined;
    }
  },

  async saveFile(name: string): Promise<string | null> {
    return save({ defaultPath: name });
  },

  async openDirectory(defaultPath?: string): Promise<string | null> {
    const picked = await open({
      directory: true,
      multiple: false,
      ...(defaultPath ? { defaultPath } : {}),
    });
    return typeof picked === "string" && picked ? picked : null;
  },

  /** Native image picker. Returns the selected paths, or an empty list. */
  async openImages(label = "Images"): Promise<string[]> {
    const picked = await open({
      multiple: true,
      directory: false,
      filters: [{ name: label, extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (!picked) return [];
    return Array.isArray(picked) ? picked : [picked];
  },

  async openExternal(url: string): Promise<void> {
    await openUrl(url);
  },

  /** Reveal a file in the system file manager. Unsupported on mobile. */
  async revealInFolder(path: string): Promise<void> {
    await revealItemInDir(path);
  },

  /** Leave the root screen without terminating native agent tasks. */
  async backgroundApp(): Promise<void> {
    await invoke("background_app");
  },

  async exitApp(): Promise<void> {
    await exit(0);
  },

  /** Android hardware back. Resolves to an unsubscribe function. */
  async onBackButton(handler: (canGoBack: boolean) => void): Promise<() => void> {
    try {
      const unlisten = await onBackButtonPress(({ canGoBack }) => handler(canGoBack));
      return () => {
        void unlisten.unregister();
      };
    } catch {
      return () => undefined;
    }
  },
};
