import { describe, expect, test } from "bun:test";
import { isSendKey } from "../src/core/settings/preferences";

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

describe("send key preference", () => {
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
