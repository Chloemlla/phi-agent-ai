// Headless Edge screenshot matrix for the real app on a fixture bridge.
//
//   bun run visual             # compact matrix (~15 shots)
//   bun run visual -- --full   # full matrix
//   bun run visual -- --only transcript
//
// One Edge process, CDP device metrics per shot (exact CSS viewport and DPR).
// Output: .visual/shots/<name>.png + manifest.json (gitignored).

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  HARNESS,
  capture,
  connectCdp,
  findEdge,
  launchBrowser,
  preparePage,
  startServer,
  stopProcess,
  waitForServer,
} from "./cdp.mjs";

const ROOT = process.cwd();
const OUT = resolve(ROOT, ".visual", "shots");
const PROFILE = resolve(tmpdir(), "phi-visual-edge-profile");
const DEBUG_PORT = 9333 + (process.pid % 500);

const args = process.argv.slice(2);
const full = args.includes("--full");
const onlyIndex = args.indexOf("--only");
const only = onlyIndex >= 0 ? args[onlyIndex + 1] : null;

const edge = findEdge();
if (!edge) {
  console.error("No Edge/Chrome found. Set EDGE_PATH to a Chromium executable.");
  process.exit(1);
}

const DESKTOP = { width: 1440, height: 900, platform: "windows", input: "pointer" };
const MOBILE = { width: 390, height: 844, platform: "android", input: "touch" };

const SCENARIOS = [
  "empty",
  "transcript",
  "pending",
  "running",
  "artifact",
  "providers",
  "provider-fetch",
  "settings",
];
const MOBILE_SCENARIOS = ["empty", "transcript", "settings"];

const shots = [];
function add(scenario, viewport, theme, dpr = 1, lang = "en", motion = "full") {
  const name = [
    scenario,
    `${viewport.width}x${viewport.height}`,
    theme,
    `dpr${dpr}`,
    lang === "en" ? null : lang,
    motion === "full" ? null : motion,
  ]
    .filter(Boolean)
    .join("-");
  shots.push({ name, scenario, viewport, theme, dpr, lang, motion });
}

if (full) {
  for (const scenario of SCENARIOS) {
    for (const theme of ["light", "dark"]) {
      add(scenario, DESKTOP, theme);
      add(scenario, DESKTOP, theme, 1.25);
    }
    add(scenario, DESKTOP, "light", 1, "zh-CN");
  }
  for (const scenario of MOBILE_SCENARIOS) {
    for (const theme of ["light", "dark"]) add(scenario, MOBILE, theme);
  }
  add("transcript", DESKTOP, "light", 1, "en", "reduced");
} else {
  for (const scenario of SCENARIOS) add(scenario, DESKTOP, "light");
  for (const scenario of ["transcript", "providers"]) add(scenario, DESKTOP, "dark");
  for (const scenario of MOBILE_SCENARIOS) add(scenario, MOBILE, "light");
  add("transcript", MOBILE, "dark");
  add("transcript", DESKTOP, "light", 1.25);
  add("transcript", DESKTOP, "light", 2);
  for (const scenario of ["transcript", "providers"]) add(scenario, DESKTOP, "light", 1, "zh-CN");
}

const selected = only ? shots.filter((shot) => shot.name.includes(only)) : shots;
if (selected.length === 0) {
  console.error(`No shots match "${only}".`);
  process.exit(1);
}

rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const { server, getLog } = startServer(ROOT);
let browserInfo;
const failed = [];
try {
  await waitForServer(getLog);
  browserInfo = await launchBrowser({ edge, profile: PROFILE, debugPort: DEBUG_PORT });
  const client = await connectCdp(browserInfo.target.webSocketDebuggerUrl);
  await client.send("Runtime.enable");
  await client.send("Page.enable");
  console.log(`Edge: ${edge}`);

  for (const shot of selected) {
    const query = new URLSearchParams({
      scenario: shot.scenario,
      theme: shot.theme,
      motion: shot.motion,
      lang: shot.lang,
      platform: shot.viewport.platform,
      input: shot.viewport.input,
    });
    const file = resolve(OUT, `${shot.name}.png`);
    try {
      await preparePage(client, {
        url: `${HARNESS}?${query}`,
        width: shot.viewport.width,
        height: shot.viewport.height,
        dpr: shot.dpr,
        mobile: shot.viewport.platform !== "windows",
      });
      await capture(client, file, writeFileSync);
      console.log(`ok   ${shot.name}`);
    } catch (error) {
      console.log(`FAIL ${shot.name}: ${error.message}`);
      failed.push(shot.name);
    }
  }
  client.close();
} finally {
  stopProcess(browserInfo?.browser);
  stopProcess(server);
}

writeFileSync(
  resolve(OUT, "manifest.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), edge, shots: selected, failed }, null, 2),
);

if (failed.length > 0) {
  console.error(`\n${failed.length} shots failed: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`\n${selected.length} shots written to ${OUT}`);
