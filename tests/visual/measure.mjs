// Layout measurement for one harness scenario through CDP. Use this before
// changing CSS: it reports horizontal overflow and the scroll containers
// behind it at the exact CSS viewport and DPR.
//
//   bun run visual:measure -- --scenario transcript --width 390 --height 844
//   bun run visual:measure -- --scenario providers --width 1440 --height 900

import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  HARNESS,
  connectCdp,
  findEdge,
  launchBrowser,
  preparePage,
  startServer,
  stopProcess,
  waitForServer,
} from "./cdp.mjs";

const ROOT = process.cwd();
const PROFILE = resolve(tmpdir(), "phi-visual-edge-measure");
const DEBUG_PORT = 9433 + (process.pid % 500);

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const scenario = flag("scenario", "transcript");
const width = Number(flag("width", "1440"));
const height = Number(flag("height", "900"));
const theme = flag("theme", "light");
const dpr = Number(flag("dpr", "1"));
const lang = flag("lang", "en");
const mobileWidth = width < 760;
const platform = flag("platform", mobileWidth ? "android" : "windows");
const input = flag("input", mobileWidth ? "touch" : "pointer");

const edge = findEdge();
if (!edge) {
  console.error("No Edge/Chrome found. Set EDGE_PATH to a Chromium executable.");
  process.exit(1);
}

const query = new URLSearchParams({
  scenario,
  theme,
  motion: "full",
  lang,
  platform,
  input,
});

rmSync(PROFILE, { recursive: true, force: true });
const { server, getLog } = startServer(ROOT);
let browserInfo;
try {
  await waitForServer(getLog);
  browserInfo = await launchBrowser({ edge, profile: PROFILE, debugPort: DEBUG_PORT });
  const client = await connectCdp(browserInfo.target.webSocketDebuggerUrl);
  await client.send("Runtime.enable");
  await client.send("Page.enable");
  await preparePage(client, {
    url: `${HARNESS}?${query}`,
    width,
    height,
    dpr,
    mobile: platform !== "windows",
  });

  const report = await client.evaluate(measureExpression());
  console.log(
    JSON.stringify(
      { scenario, width, height, theme, dpr, lang, platform, input, ...report },
      null,
      2,
    ),
  );
  client.close();
} finally {
  stopProcess(browserInfo?.browser);
  stopProcess(server);
}

function measureExpression() {
  return `(async () => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  const describe = (el) => {
    const classes = (el.className ?? "").toString().split(/\\s+/).filter(Boolean).slice(0, 3);
    return el.tagName.toLowerCase() + (classes.length ? "." + classes.join(".") : "");
  };

  const rectOf = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      selector,
      width: Math.round(r.width),
      left: Math.round(r.left),
      right: Math.round(r.right),
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      overflowX: getComputedStyle(el).overflowX,
    };
  };

  const scrolls = [];
  const overflow = [];
  for (const el of document.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (el.scrollWidth > el.clientWidth + 1) {
      scrolls.push({
        el: describe(el),
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        overflowX: style.overflowX,
      });
    }
    if (r.right > vw + 1 && style.position !== "fixed") {
      overflow.push({
        el: describe(el),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        text: (el.textContent ?? "").trim().replace(/\\s+/g, " ").slice(0, 50),
      });
    }
  }

  return {
    viewport: { width: vw, height: vh, dpr: window.devicePixelRatio },
    keyRects: [
      ".stack-scroller",
      ".chat-scene",
      ".transcript",
      ".composer-wrap",
      ".approval-card",
      ".inline-ui",
      ".split-artifact-pane",
      ".artifact-view",
      ".settings-column",
      ".settings-groups",
    ].map(rectOf),
    scrolls: scrolls.slice(0, 25),
    overflow: overflow.sort((a, b) => b.width - a.width).slice(0, 25),
  };
})()`;
}
