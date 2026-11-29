import { describe, expect, test } from "bun:test";
import {
  isSendKey,
  normalizeSendKey,
  normalizeTheme,
  resolveTheme,
} from "../src/core/settings/preferences";

function key(init: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    key: "Enter",
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...init,
  } as KeyboardEvent;
}

describe("theme preferences", () => {
  test("unknown values fall back to system", () => {
    expect(normalizeTheme("dark")).toBe("dark");
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("system")).toBe("system");
    expect(normalizeTheme("solar")).toBe("system");
    expect(normalizeTheme(null)).toBe("system");
  });

  test("system follows the OS signal", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("send key preference", () => {
  test("normalizes to enter or mod_enter", () => {
    expect(normalizeSendKey("mod_enter")).toBe("mod_enter");
    expect(normalizeSendKey("enter")).toBe("enter");
    expect(normalizeSendKey("tab")).toBe("enter");
  });

  test("enter mode sends on plain Enter only", () => {
    expect(isSendKey(key({}), "enter")).toBe(true);
    expect(isSendKey(key({ shiftKey: true }), "enter")).toBe(false);
    expect(isSendKey(key({ altKey: true }), "enter")).toBe(false);
  });

  test("mod_enter mode requires Ctrl or Cmd and never Shift", () => {
    expect(isSendKey(key({}), "mod_enter")).toBe(false);
    expect(isSendKey(key({ shiftKey: true }), "mod_enter")).toBe(false);
    expect(isSendKey(key({ ctrlKey: true }), "mod_enter")).toBe(true);
    expect(isSendKey(key({ metaKey: true }), "mod_enter")).toBe(true);
  });

  test("other keys never send", () => {
    expect(isSendKey(key({ key: "a", ctrlKey: true }), "mod_enter")).toBe(false);
  });
});
