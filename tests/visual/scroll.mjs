// Verify Chromium's compositing decision, not just CSS declarations.
// Run: bun tests/visual/scroll.mjs
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const { server, getLog } = startServer(process.cwd());
let browserInfo;
let client;
const failures = [];
try {
  await waitForServer(getLog);
  browserInfo = await launchBrowser({
    edge: findEdge(),
    profile: mkdtempSync(join(tmpdir(), "phi-scroll-")),
    debugPort: 9400 + (process.pid % 500),
    gpu: true,
  });
  client = await connectCdp(browserInfo.target.webSocketDebuggerUrl);
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("DOM.enable");
  let layers = [];
  client.on("LayerTree.layerTreeDidChange", (event) => {
    layers = event.layers ?? [];
  });
  await client.send("LayerTree.enable");

  for (const theme of ["light", "dark"]) {
    for (const scenario of ["transcript", "settings"]) {
      const selectors =
        scenario === "transcript" ? [".transcript", ".sidebar-list"] : [".settings-scroll"];
      await preparePage(client, {
        url: `${HARNESS}?scenario=${scenario}&theme=${theme}&motion=full`,
        width: 1100,
        height: 480,
        dpr: 1.25,
        mobile: false,
      });
      await client.send("Page.bringToFront");
      await client.send("LayerTree.enable");
      // A capture makes headless Chromium commit the real layer tree.
      await client.send("Page.captureScreenshot", { format: "png" });
      const { root } = await client.send("DOM.getDocument");
      for (const selector of selectors) {
        const label = `${theme} ${selector}`;
        try {
          const { nodeId } = await client.send("DOM.querySelector", {
            nodeId: root.nodeId,
            selector,
          });
          const { node } = await client.send("DOM.describeNode", { nodeId });
          const scrollable = await client.evaluate(`(() => {
            const element = document.querySelector(${JSON.stringify(selector)});
            return element.scrollHeight > element.clientHeight;
          })()`);
          assert.ok(scrollable, `${label}: fixture must overflow`);
          let accelerated = false;
          for (const layer of layers.filter((item) => item.backendNodeId === node.backendNodeId)) {
            const { compositingReasonIds } = await client.send("LayerTree.compositingReasons", {
              layerId: layer.layerId,
            });
            accelerated ||= compositingReasonIds.includes("OverflowScrolling");
          }
          assert.ok(accelerated, `${label}: scroll surface must use accelerated scrolling`);
          console.log(`ok   ${label}`);
        } catch (error) {
          failures.push(label);
          console.error(`FAIL ${label}: ${error.message}`);
        }
      }
    }
  }
} finally {
  client?.close();
  stopProcess(browserInfo?.browser);
  stopProcess(server);
}
assert.equal(failures.length, 0, `Scroll compositing failed: ${failures.join(", ")}`);
