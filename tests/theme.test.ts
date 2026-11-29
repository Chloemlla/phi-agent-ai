import { describe, expect, test } from "bun:test";
import { setThemePreference, syncTheme } from "../src/ui/theme";

describe("theme application", () => {
  test("an explicit preference paints the document and is cached", () => {
    syncTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(window.localStorage.getItem("phi.theme")).toBe("dark");

    setThemePreference("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(window.localStorage.getItem("phi.theme")).toBe("light");
  });

  test("system resolves through matchMedia and still caches the preference", () => {
    syncTheme("system");
    expect(window.localStorage.getItem("phi.theme")).toBe("system");
    const expected = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    expect(document.documentElement.dataset.theme).toBe(expected);
  });
});
