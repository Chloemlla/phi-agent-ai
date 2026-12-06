// Minimal Chrome DevTools Protocol driver: one Edge/Chrome process, precise
// device metrics, navigation, readiness and screenshots. No third-party deps.

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

export const PORT = 1420;
export const HARNESS = `http://localhost:${PORT}/tests/visual/harness.html`;

export function startServer(root) {
  const server = spawn("bun", ["x", "vite", "--port", String(PORT), "--strictPort"], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (chunk) => (log += chunk));
  server.stderr.on("data", (chunk) => (log += chunk));
  return { server, getLog: () => log };
}

export async function waitForServer(getLog) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(HARNESS);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((wait) => setTimeout(wait, 250));
  }
  throw new Error(`Vite did not start:\n${getLog()}`);
}

export function stopProcess(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

export function findEdge() {
  const candidates = [
    process.env.EDGE_PATH,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ];
  return candidates.find((candidate) => candidate && existsSync(candidate)) ?? null;
}

export async function launchBrowser({ edge, profile, debugPort, gpu = false }) {
  const browser = spawn(
    edge,
    [
      "--headless=new",
      ...(gpu ? [] : ["--disable-gpu"]),
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${debugPort}`,
      "--window-size=1440,900",
    ],
    { stdio: "ignore" },
  );

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://localhost:${debugPort}/json/list`);
      const targets = await response.json();
      const page = targets.find((item) => item.type === "page");
      if (page) return { browser, target: page };
    } catch {
      // Edge is still starting.
    }
    await new Promise((wait) => setTimeout(wait, 250));
  }
  throw new Error("Edge debugging target did not appear.");
}

export function connectCdp(webSocketDebuggerUrl) {
  return new Promise((resolvePromise, reject) => {
    const socket = new WebSocket(webSocketDebuggerUrl);
    const pending = new Map();
    const listeners = new Map();
    let nextId = 1;
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      for (const listener of listeners.get(message.method) ?? []) listener(message.params);
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
      else entry.resolve(message.result);
    };
    socket.onerror = () => reject(new Error("CDP socket error."));
    socket.onopen = () =>
      resolvePromise({
        on(method, listener) {
          const handlers = listeners.get(method) ?? new Set();
          handlers.add(listener);
          listeners.set(method, handlers);
          return () => handlers.delete(listener);
        },
        send(method, params = {}) {
          return new Promise((resolveSend, rejectSend) => {
            const id = nextId++;
            pending.set(id, { resolve: resolveSend, reject: rejectSend });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        async evaluate(expression) {
          const result = await this.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
          });
          if (result.exceptionDetails) {
            throw new Error(result.exceptionDetails.text ?? "Evaluation failed.");
          }
          return result.result.value;
        },
        close() {
          socket.close();
        },
      });
  });
}

const sleep = (ms) => new Promise((wait) => setTimeout(wait, ms));

/** Apply device metrics, navigate, and wait for the harness to settle. */
export async function preparePage(client, { url, width, height, dpr, mobile }) {
  await client.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile,
  });
  // Navigating between URLs that differ only in the query can be treated as a
  // same-document navigation; force a fresh document so the harness re-reads
  // its scenario parameters.
  await client.send("Page.navigate", { url: "about:blank" });
  await sleep(50);
  await client.send("Page.navigate", { url });

  const query = new URL(url).search;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const state = await client.evaluate(
        `({
          href: location.search,
          ready: document.documentElement.dataset.visualReady === "1",
          fonts: document.fonts.status === "loaded",
          complete: document.readyState === "complete",
        })`,
      );
      if (state.href === query && state.ready && state.fonts && state.complete) {
        await client.evaluate(`
          (async () => {
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60))),
            );
            await Promise.race([
              Promise.all(
                document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
              ),
              new Promise((resolve) => setTimeout(resolve, 1200)),
            ]);
            const scroller = document.querySelector(".stack-scroller");
            if (scroller) {
              let previous = scroller.scrollLeft;
              let stable = 0;
              const deadline = performance.now() + 2000;
              while (performance.now() < deadline && stable < 4) {
                await new Promise((resolve) => requestAnimationFrame(resolve));
                const current = scroller.scrollLeft;
                stable = Math.abs(current - previous) < 0.5 ? stable + 1 : 0;
                previous = current;
              }
            }
            return true;
          })()
        `);
        return;
      }
    } catch {
      // The previous execution context is being replaced.
    }
    await sleep(150);
  }
  throw new Error(`Harness did not settle for ${url}`);
}

export async function capture(client, file, writeFile) {
  const { data } = await client.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  writeFile(file, Buffer.from(data, "base64"));
}
