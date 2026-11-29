import { afterEach, describe, expect, test } from "bun:test";
import { render } from "solid-js/web";
import { ArtifactCard } from "../src/components/ArtifactCard";
import type { ArtifactSummary } from "../src/types";

let dispose: (() => void) | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  container?.remove();
  container = undefined;
});

function mount(build: () => unknown): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  container = host;
  dispose = render(build as () => never, host);
  return host;
}

const SUMMARY: ArtifactSummary = {
  title: "Quarterly report",
  path: "reports/q3.md",
  name: "q3.md",
  mime: "text/markdown",
  kind: "markdown",
  bytes: 2048,
  description: "Numbers for Q3.",
};

function ready(summary: ArtifactSummary = SUMMARY) {
  return { content: JSON.stringify(summary), isError: false };
}

describe("ArtifactCard", () => {
  test("renders a ready artifact and opens the side panel", () => {
    let opened: ArtifactSummary | null = null;
    const host = mount(() =>
      ArtifactCard({
        row: { toolUseId: "tool-1", input: { path: "reports/q3.md" } },
        result: () => ready(),
        runActive: () => false,
        onOpen: (summary) => {
          opened = summary;
        },
      }),
    );

    expect(host.textContent).toContain("Quarterly report");
    expect(host.textContent).toContain("Markdown document");
    expect(host.textContent).toContain("Numbers for Q3.");

    const button = host.querySelector("button");
    expect(button?.textContent).toContain("Open");
    button?.click();
    expect(opened).not.toBeNull();
    expect(opened?.path).toBe("reports/q3.md");
  });

  test("other kinds reveal the folder instead of opening a viewer", () => {
    let revealed = "";
    const host = mount(() =>
      ArtifactCard({
        row: { toolUseId: "tool-2", input: { path: "exports/archive.zip" } },
        result: () =>
          ready({
            ...SUMMARY,
            title: "archive.zip",
            path: "exports/archive.zip",
            name: "archive.zip",
            mime: "application/zip",
            kind: "other",
            bytes: 4096,
            description: undefined,
          }),
        runActive: () => false,
        onReveal: (path) => {
          revealed = path;
        },
      }),
    );

    const button = host.querySelector("button");
    expect(button?.textContent).toContain("Open folder");
    button?.click();
    expect(revealed).toBe("exports/archive.zip");
  });

  test("a failed publish shows its error and offers no action", () => {
    const host = mount(() =>
      ArtifactCard({
        row: { toolUseId: "tool-3", input: { path: "../secret.md" } },
        result: () => ({ content: "Access outside the workspace is denied", isError: true }),
        runActive: () => false,
      }),
    );

    expect(host.textContent).toContain("Access outside the workspace is denied");
    expect(host.querySelector("button")).toBeNull();
  });

  test("shows a pending state while the tool runs", () => {
    const host = mount(() =>
      ArtifactCard({
        row: { toolUseId: "tool-4", input: { path: "reports/q3.md" } },
        result: () => undefined,
        runActive: () => true,
      }),
    );

    expect(host.textContent).toContain("q3.md");
    expect(host.textContent).toContain("Publishing…");
    expect(host.querySelector("button")).toBeNull();
  });
});
