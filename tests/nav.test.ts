import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { handleSystemBack, nav, type Page } from "../src/app/nav";
import { platform } from "../src/platform";

test("native root back backgrounds instead of exiting, but nested back stays in app", async () => {
  const background = spyOn(platform, "backgroundApp").mockResolvedValue();
  const exit = spyOn(platform, "exitApp").mockResolvedValue();
  try {
    nav.openSettings();
    handleSystemBack(false);
    expect(nav.pages()).toHaveLength(0);
    expect(background).not.toHaveBeenCalled();
    handleSystemBack(false);
    expect(background).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
    background.mockRejectedValueOnce(new Error("unavailable"));
    handleSystemBack(false);
    await Promise.resolve();
    expect(exit).not.toHaveBeenCalled();
  } finally {
    background.mockRestore();
    exit.mockRestore();
  }
});

afterEach(() => {
  nav.settleAt(0);
});

describe("unified navigation model", () => {
  test("back() closes LIFO overlay layers before popping pages", () => {
    nav.openSettings();
    nav.showSection("providers");
    expect(nav.pages()).toHaveLength(2);

    const closed: string[] = [];
    const releaseA = nav.pushLayer(() => {
      closed.push("A");
      releaseA();
    });
    const releaseB = nav.pushLayer(() => {
      closed.push("B");
      releaseB();
    });

    expect(nav.back()).toBe(true);
    expect(closed).toEqual(["B"]);
    expect(nav.pages()).toHaveLength(2);

    expect(nav.back()).toBe(true);
    expect(closed).toEqual(["B", "A"]);
    expect(nav.pages()).toHaveLength(2);

    expect(nav.back()).toBe(true);
    expect(nav.pages()).toHaveLength(1);
  });

  test("split projection skips hidden settings index page on back()", () => {
    const release = nav.project({
      present: (update) => update(),
      hidden: (page) => page.kind === "settings",
    });
    try {
      nav.showSection("general");
      expect(nav.pages().map((p) => p.kind)).toEqual(["settings", "section"]);
      expect(nav.back()).toBe(true);
      expect(nav.pages()).toHaveLength(0);
    } finally {
      release();
    }
  });

  test("leave guard can cancel navigation", async () => {
    const page: Page = { kind: "provider", pool: "chat", providerId: null };
    nav.push(page);
    let allow = false;
    const release = nav.guard(page, () => allow);
    try {
      expect(nav.isGuarded(page)).toBe(true);
      nav.back();
      await Promise.resolve();
      expect(nav.pages()).toContain(page);

      allow = true;
      nav.back();
      await Promise.resolve();
      expect(nav.pages()).not.toContain(page);
    } finally {
      release();
    }
  });
});

test("swiping cannot skip a guarded page underneath the top page", () => {
  const page: Page = { kind: "role", role: "image" };
  nav.push(page);
  const release = nav.guard(page, () => false);
  nav.push({ kind: "section", section: "providers" });
  try {
    nav.settleAt(0);
    expect(nav.pages()).toContain(page);
    nav.settleAt(1);
    expect(nav.top()).toBe(page);
  } finally {
    release();
  }
});
