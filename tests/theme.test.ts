import { afterEach, describe, expect, test } from "bun:test";
import { env } from "../src/app/env";
import { prefs, setPref } from "../src/app/prefs";

afterEach(() => {
  setPref("theme", "system");
  setPref("motion", "auto");
});

describe("theme and motion environment signals", () => {
  test("explicit theme updates data-theme on html and caches in localStorage", () => {
    setPref("theme", "dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(env.scheme()).toBe("dark");
    expect(JSON.parse(window.localStorage.getItem("phi.prefs") ?? "{}").theme).toBe("dark");

    setPref("theme", "light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(env.scheme()).toBe("light");
  });

  test("system theme omits data-theme so CSS light-dark() follows the OS", () => {
    setPref("theme", "dark");
    setPref("theme", "system");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(prefs().theme).toBe("system");
  });

  test("motion preference overrides data-motion on html", () => {
    setPref("motion", "reduced");
    expect(env.motion()).toBe("reduced");
    expect(document.documentElement.dataset.motion).toBe("reduced");

    setPref("motion", "full");
    expect(env.motion()).toBe("full");
    expect(document.documentElement.dataset.motion).toBe("full");
  });
});
