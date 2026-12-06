import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { setLang, t, tPlural } from "../src/i18n";
import { messages, pluralMessages } from "../src/i18n/catalog";

afterAll(() => setLang("en"));

describe("t", () => {
  test("looks up both languages by stable key", () => {
    setLang("en");
    expect(t("common.cancel")).toBe("Cancel");
    setLang("zh-CN");
    expect(t("common.cancel")).toBe("取消");
  });

  test("interpolates named arguments", () => {
    setLang("en");
    expect(t("sessions.deleteMessage", { title: "Chat 1" })).toContain('"Chat 1"');
    setLang("zh-CN");
    expect(t("sessions.deleteMessage", { title: "会话 1" })).toContain("「会话 1」");
  });
});

describe("tPlural", () => {
  test("selects the English one/other form", () => {
    setLang("en");
    expect(tPlural("providers.addedModels", 1)).toBe("Added 1 model.");
    expect(tPlural("providers.addedModels", 3)).toBe("Added 3 models.");
  });

  test("uses the single Chinese form", () => {
    setLang("zh-CN");
    expect(tPlural("providers.addedModels", 1)).toBe("已添加 1 个模型。");
    expect(tPlural("providers.addedModels", 3)).toBe("已添加 3 个模型。");
  });
});

describe("catalog", () => {
  test("every entry has both languages", () => {
    const incomplete = Object.entries(messages)
      .filter(([, [english, chinese]]) => !english.trim() || !chinese.trim())
      .map(([key]) => key);
    expect(incomplete).toEqual([]);

    const incompletePlural = Object.entries(pluralMessages)
      .filter(([, group]) => !group.one.trim() || !group.other.trim() || !group.zh.trim())
      .map(([key]) => key);
    expect(incompletePlural).toEqual([]);
  });

  test("every message id is referenced by frontend source", () => {
    const source = readTree("src")
      .filter((file) => !file.startsWith(join("src", "i18n")))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const unused = Object.keys(messages).filter((key) => !source.includes(key));
    const unusedPlural = Object.keys(pluralMessages).filter((key) => !source.includes(key));
    expect(unused).toEqual([]);
    expect(unusedPlural).toEqual([]);
  });

  test("Chinese text appears only in the bilingual catalog", () => {
    const offenders = readTree("src")
      .filter((file) => !file.endsWith(join("i18n", "catalog.ts")))
      .filter((file) => /[一-鿿]/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});

function readTree(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) files.push(...readTree(path));
    else if (/\.(ts|tsx)$/.test(name)) files.push(path);
  }
  return files;
}
