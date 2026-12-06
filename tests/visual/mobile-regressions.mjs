import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
  capture,
} from "./cdp.mjs";

const { server, getLog } = startServer(process.cwd());
let browserInfo;
let client;
try {
  await waitForServer(getLog);
  browserInfo = await launchBrowser({
    edge: findEdge(),
    profile: mkdtempSync(join(tmpdir(), "phi-mobile-")),
    debugPort: 9600 + (process.pid % 300),
  });
  client = await connectCdp(browserInfo.target.webSocketDebuggerUrl);
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  const exceptions = [];
  client.on("Runtime.exceptionThrown", (event) => exceptions.push(event));
  mkdirSync(".visual", { recursive: true });
  for (const motion of ["full", "reduced"]) {
    await preparePage(client, {
      url: `${HARNESS}?scenario=settings&platform=android&motion=${motion}&theme=light&lang=en`,
      width: 390,
      height: 844,
      dpr: 1,
      mobile: true,
    });
    const result = await client.evaluate(`(async () => {
      const { nav } = await import('/src/app/nav.ts');
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const scroller = document.querySelector('.stack-scroller');
      async function travel(action, depth) {
        const start = performance.now();
        action();
        let arrival = null;
        let previous = scroller.scrollLeft;
        let count = scroller.children.length;
        let pruneJump = 0;
        while (performance.now() - start < 350) {
          await new Promise(requestAnimationFrame);
          const position = scroller.scrollLeft;
          if (scroller.children.length < count) pruneJump = Math.abs(position - previous);
          if (arrival === null && Math.abs(position - depth * scroller.clientWidth) < 0.5) arrival = performance.now() - start;
          count = scroller.children.length; previous = position;
        }
        return { arrival, pruneJump, depth: nav.pages().length, count };
      }
      const push = await travel(() => nav.showSection('providers'), 2);
      const pop = await travel(() => nav.back(), 1);
      const choice = [...document.querySelectorAll('.list-row-interactive')].find(el => el.textContent.includes('Appearance'));
      choice.click();
      const positions = [];
      const openedAt = performance.now();
      while (performance.now() - openedAt < 350) {
        await new Promise(requestAnimationFrame);
        const panel = document.querySelector('dialog.sheet[open] .sheet-panel');
        if (panel) positions.push(panel.getBoundingClientRect().top);
      }
      const visiblePositions = positions.filter(top => top < innerHeight);
      const sheetReverseJump = Math.max(0, ...visiblePositions.slice(1).map((top, i) => top - visiblePositions[i]));
      const sheet = document.querySelector('dialog.sheet[open]');
      const sheetPanel = sheet?.querySelector('.sheet-panel');
      const sheetReady = !!sheetPanel && sheetPanel.getBoundingClientRect().bottom <= innerHeight + 1;
      nav.back();
      await wait(200);
      const closed = !document.querySelector('dialog.sheet[open]');
      nav.closeSettings();
      await wait(350);
      document.querySelector('.chat-topbar button').click();
      await wait(350);
      const pane = document.querySelector('.drawer-pane').getBoundingClientRect();
      const inner = document.querySelector('.drawer-inner').getBoundingClientRect();
      const progress = Number(getComputedStyle(document.querySelector('.stack-frame')).getPropertyValue('--drawer-p'));
      return { push, pop, sheetReady, sheetReverseJump, closed, progress, paneLeft: pane.left, innerLeft: inner.left, innerRight: inner.right, paneRight: pane.right, crash: !!document.querySelector('.crash-screen') };
    })()`);
    console.log(motion, JSON.stringify(result));
    assert.equal(result.crash, false);
    for (const travel of [result.push, result.pop]) {
      assert.ok(travel.arrival !== null && travel.arrival < 320, "Navigation must settle promptly");
      assert.ok(travel.pruneJump < 8, "Pruning must not truncate travel");
    }
    assert.equal(result.pop.count, 2);
    assert.ok(result.sheetReverseJump < 2, "Sheet must not jump downward during entry");
    assert.ok(result.sheetReady && result.closed, "Sheet must open and close promptly");
    assert.ok(result.progress > 0.99, "Drawer progress must reach its open endpoint");
    assert.ok(
      result.innerLeft >= result.paneLeft - 1 && result.innerRight <= result.paneRight + 1,
      "Drawer contents must not be clipped",
    );
    await capture(client, `.visual/mobile-drawer-${motion}.png`, writeFileSync);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (const [from, to, open] of [
      [250, 80, false],
      [60, 230, true],
    ]) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: from, y: 400 }],
      });
      for (let step = 1; step <= 5; step++) {
        await new Promise((resolve) => setTimeout(resolve, 16));
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: from + ((to - from) * step) / 5, y: 400 }],
        });
      }
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const settled = await client.evaluate(`(async () => {
        const scroller = document.querySelector('.drawer-scroller');
        const target = ${open} ? 0 : document.querySelector('.drawer-pane').offsetWidth;
        const direction = ${open} ? -1 : 1;
        const start = performance.now();
        const positions = [scroller.scrollLeft];
        while (performance.now() - start < 1000) {
          await new Promise(requestAnimationFrame);
          positions.push(scroller.scrollLeft);
        }
        const reverseJump = Math.max(0, ...positions.slice(1).map((left, i) => (positions[i] - left) * direction));
        return {
          reverseJump,
          tailError: Math.max(...positions.slice(-6).map(left => Math.abs(left - target))),
          snapType: getComputedStyle(scroller).scrollSnapType,
        };
      })()`);
      // Native inertia/snap duration belongs to the WebView, not ENTER/EXIT_MS.
      // Inspect the entire release, not just its first visit to the endpoint.
      assert.ok(settled.tailError < 1, "Swipe must remain at its native snap endpoint");
      assert.ok(settled.reverseJump < 2, "Drawer must not jitter backward after release");
      assert.equal(settled.snapType, "x mandatory", "Native snapping must stay enabled");
      console.log(`${motion} swipe ${open ? "open" : "closed"}:`, settled);
    }
  }
  assert.equal(exceptions.length, 0, JSON.stringify(exceptions));
} finally {
  client?.close();
  stopProcess(browserInfo?.browser);
  stopProcess(server);
}
