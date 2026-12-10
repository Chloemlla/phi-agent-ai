import { describe, expect, test } from "bun:test";
import type {
  ContentBlock,
  MessageView,
  PendingApprovalView,
  RunView,
  SessionDetail,
} from "../src/generated";
import {
  createTranscriptProjection,
  estimateTranscriptRow,
  isFailedRun,
  isRunActive,
  userText,
} from "../src/scenes/chat/transcriptRows";

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();

function message(
  id: string,
  role: MessageView["role"],
  second: number,
  blocks: ContentBlock[],
): MessageView {
  return { id, turnId: "t1", role, ts: at(second), blocks };
}

function detail(messages: MessageView[], approvals: PendingApprovalView[] = []): SessionDetail {
  return {
    session: {
      id: "s1",
      ownerNodeId: "node",
      title: "Session",
      createdAt: at(0),
      updatedAt: at(0),
      messages,
      runs: [],
      agents: [],
      contextUsage: null,
    },
    pendingApprovals: approvals,
  };
}

function approval(overrides: Partial<PendingApprovalView> = {}): PendingApprovalView {
  return {
    id: "approval-1",
    sessionId: "s1",
    runId: "run-1",
    invocationId: "inv-1",
    toolId: "Bash",
    argsPreview: { command: "ls" },
    actionDigest: "sha256:abc",
    risk: "Low risk",
    riskLevel: "low",
    requestedAt: at(0),
    expiresAt: at(60),
    ...overrides,
  };
}

function groupOf(rows: ReturnType<ReturnType<typeof createTranscriptProjection>["rows"]>) {
  const row = rows.find((candidate) => candidate.kind === "group");
  if (!row || row.kind !== "group") throw new Error("expected a group row");
  return row;
}

describe("userText", () => {
  test("joins text blocks and ignores other content", () => {
    const value = message("m1", "user", 0, [
      { type: "text", text: "hello" },
      { type: "image", asset_id: "asset-1", mime: "image/png" },
      { type: "text", text: " world " },
    ]);
    expect(userText(value)).toBe("hello\n\n world ");
  });
});

describe("createTranscriptProjection", () => {
  test("pairs tool results and compresses consecutive activity", () => {
    const projection = createTranscriptProjection();
    const rows = projection.rows(
      detail([
        message("m1", "user", 0, [{ type: "text", text: "run it" }]),
        message("m2", "assistant", 5, [
          { type: "thinking", thinking: "plan", signature: "" },
          { type: "tool_use", id: "tu1", name: "Read", input: { file_path: "a" } },
          { type: "text", text: "Reading." },
        ]),
        message("m3", "user", 8, [
          { type: "tool_result", tool_use_id: "tu1", content: "file", is_error: false },
        ]),
        message("m4", "user", 9, [
          { type: "tool_result", tool_use_id: "tu9", content: "orphan", is_error: true },
        ]),
      ]),
      { streamVisible: false, runActive: false },
    );

    expect(rows.map((row) => row.kind)).toEqual(["user", "group", "text", "group"]);
    const group = groupOf(rows);
    expect(group.items.map((item) => item.kind)).toEqual(["thinking", "tool"]);
    expect(group.items[0]).toMatchObject({ durationMs: 5000 });
    expect(group.key).toBe("group:thinking:m2:0");

    const orphan = rows[3];
    if (orphan.kind !== "group") throw new Error("expected an orphan result group");
    expect(Array.from(orphan.items)).toMatchObject([
      { kind: "result", toolUseId: "tu9", name: null, isError: true },
    ]);
  });

  test("separates artifact and generated-image rows from activity", () => {
    const projection = createTranscriptProjection();
    const rows = projection.rows(
      detail([
        message("m1", "assistant", 0, [
          { type: "tool_use", id: "a1", name: "ArtifactPublish", input: { path: "x" } },
          { type: "tool_use", id: "g1", name: "ImageGenerate", input: { prompt: "x" } },
        ]),
      ]),
      { streamVisible: false, runActive: false },
    );

    expect(rows.map((row) => row.kind)).toEqual(["artifact", "group", "generated"]);
  });

  test("keeps the group key while refreshing appended items", () => {
    const projection = createTranscriptProjection();
    const think = message("m1", "assistant", 0, [
      { type: "thinking", thinking: "plan", signature: "" },
    ]);
    const first = projection.rows(detail([think]), {
      streamVisible: false,
      runActive: false,
    });
    const firstGroup = groupOf(first);

    const tool = message("m2", "assistant", 1, [
      { type: "tool_use", id: "tu1", name: "Read", input: {} },
    ]);
    const second = projection.rows(detail([think, tool]), {
      streamVisible: false,
      runActive: false,
    });
    const secondGroup = groupOf(second);

    expect(secondGroup).toBe(firstGroup);
    expect(secondGroup.key).toBe(firstGroup.key);
    expect(secondGroup.items).toHaveLength(2);
  });

  test("shows a waiting row only while the model has nothing else to show", () => {
    const projection = createTranscriptProjection();
    const task = message("m1", "user", 0, [{ type: "text", text: "run it" }]);
    const waiting = { streamVisible: false, runActive: true };

    expect(projection.rows(detail([task]), waiting).map((row) => row.kind)).toEqual([
      "user",
      "pending",
    ]);
    expect(
      projection.rows(detail([task]), { ...waiting, streamVisible: true }).map((r) => r.kind),
    ).toEqual(["user", "stream"]);
    expect(projection.rows(detail([task], [approval()]), waiting).map((row) => row.kind)).toEqual([
      "user",
      "approval",
    ]);

    const running = message("m2", "assistant", 1, [
      { type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } },
    ]);
    expect(projection.rows(detail([task, running]), waiting).map((row) => row.kind)).toEqual([
      "user",
      "group",
    ]);
  });

  test("appends stream, approval and failed-run rows; approval updates in place", () => {
    const projection = createTranscriptProjection();
    const messages = [message("m1", "assistant", 0, [{ type: "text", text: "done" }])];

    const session = detail(messages, [approval()]);
    session.session.runs = [
      { id: "r1", turnId: "t1", state: "Failed", error: "offline" } as RunView,
    ];
    const first = projection.rows(session, {
      streamVisible: true,
      runActive: false,
    });
    expect(first.map((row) => row.kind)).toEqual(["text", "run", "stream", "approval"]);
    const row = first[3];
    if (row.kind !== "approval") throw new Error("expected an approval row");
    expect(row.approval().risk).toBe("Low risk");

    const second = projection.rows(
      detail(messages, [approval({ risk: "High risk", riskLevel: "high" })]),
      { streamVisible: false, runActive: false },
    );
    expect(second.map((candidate) => candidate.kind)).toEqual(["text", "approval"]);
    expect(second[1]).toBe(row);
    expect(row.approval().risk).toBe("High risk");
  });
});

describe("row helpers", () => {
  test("estimates representative row heights", () => {
    const user = message("m1", "user", 0, []);
    expect(estimateTranscriptRow({ key: "u", kind: "user", message: user })).toBe(58);
    expect(estimateTranscriptRow({ key: "s", kind: "stream" })).toBe(72);
  });

  test("classifies failed and active runs", () => {
    const run = (state: RunView["state"]) => ({ state }) as RunView;
    expect(isFailedRun(run("Failed"))).toBe(true);
    expect(isFailedRun(run("Succeeded"))).toBe(false);
    expect(isFailedRun(null)).toBe(false);
    expect(isRunActive(run("Scheduled"))).toBe(true);
    expect(isRunActive(run("Aborted"))).toBe(false);
  });
});
