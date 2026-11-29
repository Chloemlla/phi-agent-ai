import { describe, expect, test } from "bun:test";
import {
  artifactNameFromPath,
  artifactState,
  formatFileSize,
  isPreviewable,
  parseArtifactSummary,
} from "../src/components/artifact";
import type { ArtifactSummary } from "../src/types";

const SUMMARY: ArtifactSummary = {
  title: "Quarterly report",
  path: "reports/q3.md",
  name: "q3.md",
  mime: "text/markdown",
  kind: "markdown",
  bytes: 2048,
  description: "Numbers for Q3.",
};

describe("parseArtifactSummary", () => {
  test("round-trips the tool result JSON", () => {
    expect(parseArtifactSummary(JSON.stringify(SUMMARY))).toEqual(SUMMARY);
  });

  test("drops an empty description", () => {
    const rest = { ...SUMMARY, description: undefined };
    expect(parseArtifactSummary(JSON.stringify(rest))?.description).toBeUndefined();
  });

  test("rejects incomplete or malformed results", () => {
    expect(parseArtifactSummary("not json")).toBeNull();
    expect(parseArtifactSummary("{}")).toBeNull();
    expect(parseArtifactSummary("[]")).toBeNull();
    expect(parseArtifactSummary(JSON.stringify({ ...SUMMARY, kind: "script" }))).toBeNull();
    expect(parseArtifactSummary(JSON.stringify({ ...SUMMARY, bytes: "2048" }))).toBeNull();
  });
});

describe("artifactState", () => {
  test("pending while the tool is still running", () => {
    expect(artifactState(undefined, true)).toEqual({ status: "pending" });
  });

  test("error when the result is missing after the run", () => {
    expect(artifactState(undefined, false).status).toBe("error");
  });

  test("error results keep their message", () => {
    expect(
      artifactState({ content: " Access outside the workspace is denied ", isError: true }, false),
    ).toEqual({ status: "error", message: "Access outside the workspace is denied" });
  });

  test("ready results parse into the summary", () => {
    const state = artifactState({ content: JSON.stringify(SUMMARY), isError: false }, false);
    expect(state).toEqual({ status: "ready", summary: SUMMARY });
  });
});

describe("artifact presentation helpers", () => {
  test("only non-other kinds are previewable", () => {
    expect(isPreviewable(SUMMARY)).toBe(true);
    expect(isPreviewable({ ...SUMMARY, kind: "other" })).toBe(false);
  });

  test("sizes stay compact", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(1536 * 1024)).toBe("1.5 MB");
  });

  test("names come from either separator", () => {
    expect(artifactNameFromPath("reports/q3.md")).toBe("q3.md");
    expect(artifactNameFromPath("reports\\q3.md")).toBe("q3.md");
  });
});
