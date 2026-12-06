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
      await wait(250);
      const sheet = document.querySelector('dialog.sheet[open]');
      const sheetPanel = sheet?.querySelector('.sheet-panel');
      const sheetReady = !!sheetPanel && sheetPanel.getBoundingClientRect().bottom <= innerHeight + 1;
      nav.back();
      await wait(200);
      const closed = !document.querySelector('dialog.sheet[open]');
      nav.closeSettings();
      await wait(250);
      document.querySelector('.chat-topbar button').click();
      await wait(250);
      const pane = document.querySelector('.drawer-pane').getBoundingClientRect();
      const inner = document.querySelector('.drawer-inner').getBoundingClientRect();
      const progress = Number(getComputedStyle(document.querySelector('.stack-frame')).getPropertyValue('--drawer-p'));
      return { push, pop, sheetReady, closed, progress, paneLeft: pane.left, innerLeft: inner.left, innerRight: inner.right, paneRight: pane.right, crash: !!document.querySelector('.crash-screen') };
    })()`);
    console.log(motion, JSON.stringify(result));
    assert.equal(result.crash, false);
    for (const travel of [result.push, result.pop]) {
      assert.ok(travel.arrival !== null && travel.arrival < 280, "Navigation must settle promptly");
      assert.ok(travel.pruneJump < 8, "Pruning must not truncate travel");
    }
    assert.equal(result.pop.count, 2);
    assert.ok(result.sheetReady && result.closed, "Sheet must open and close promptly");
    assert.ok(result.progress > 0.99, "Drawer progress must reach its open endpoint");
    assert.ok(
      result.innerLeft >= result.paneLeft - 1 && result.innerRight <= result.paneRight + 1,
      "Drawer contents must not be clipped",
    );
    await capture(client, `.visual/mobile-drawer-${motion}.png`, writeFileSync);
  }
  assert.equal(exceptions.length, 0, JSON.stringify(exceptions));
} finally {
  client?.close();
  stopProcess(browserInfo?.browser);
  stopProcess(server);
}
