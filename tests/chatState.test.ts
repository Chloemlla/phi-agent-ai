import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createComponent, createRoot } from "solid-js";
import { render } from "solid-js/web";
import * as bridge from "../src/bridge";
import { ChatProvider, useChat, type ChatStore } from "../src/core/chat/ChatProvider";
import { usePhiStream } from "../src/core/chat/usePhiStream";
import { deriveSelection } from "../src/core/chat/modelSelection";
import { prunePendingCalls } from "../src/core/chat/sessionStream";
import { platform } from "../src/platform";
import type { Bootstrap, ImageAsset, SessionDetail } from "../src/types";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const detail = (id: string, title = id) =>
  ({
    session: { id, title, messages: [], runs: [], agents: [] },
    pendingApprovals: [],
  }) as unknown as SessionDetail;
const bootstrap = {
  lastSessionId: "a",
  platform: "web",
  mode: "Normal",
  language: "en",
  preferences: { theme: "system", sendKey: "enter", approvalMode: "standard" },
  sessions: [],
  activeProviderId: "p",
  providers: [{ id: "p", model: "m", models: [{ id: "m", enabled: true }] }],
} as unknown as Bootstrap;
let chat: ChatStore;
let dispose: () => void;
let host: HTMLDivElement;
const mocks: ReturnType<typeof spyOn>[] = [];
beforeEach(() => {
  mocks.push(spyOn(bridge, "getBootstrap").mockResolvedValue(bootstrap));
  mocks.push(spyOn(bridge, "getSession").mockImplementation(async (id) => detail(id)));
  mocks.push(spyOn(bridge, "onPhiEvent").mockResolvedValue(() => {}));
  mocks.push(spyOn(bridge, "onModelStream").mockResolvedValue(() => {}));
});
afterEach(() => {
  dispose?.();
  host?.remove();
  for (const mock of mocks.splice(0)) mock.mockRestore();
  localStorage.clear();
});
async function mount() {
  host = document.createElement("div");
  document.body.append(host);
  dispose = render(
    () =>
      createComponent(ChatProvider, {
        get children() {
          chat = useChat();
          return null;
        },
      }),
    host,
  );
  await flush();
}

test("foreground recovery pulls authoritative state and unregisters on disposal", async () => {
  const get = spyOn(bridge, "getSession").mockImplementation(async (id) => detail(id));
  mocks.push(get);
  await mount();
  await new Promise((resolve) => setTimeout(resolve, 160));
  get.mockClear();
  const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  try {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect(get).not.toHaveBeenCalled();
    get.mockResolvedValue(detail("a", "completed while hidden"));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("pageshow"));
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect(get).toHaveBeenCalledTimes(1);
    expect(chat.detail()?.session.title).toBe("completed while hidden");
    dispose();
    get.mockClear();
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect(get).not.toHaveBeenCalled();
  } finally {
    if (visibility) Object.defineProperty(document, "visibilityState", visibility);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});

test("switching sessions hides old detail and rejects late responses", async () => {
  const a = deferred<SessionDetail>();
  const b = deferred<SessionDetail>();
  const get = spyOn(bridge, "getSession").mockImplementation((id) =>
    id === "a" ? a.promise : b.promise,
  );
  mocks.push(get);
  await mount();
  void chat.selectSession("b");
  expect(chat.detail()).toBeNull();
  a.resolve(detail("a"));
  await flush();
  expect(chat.detail()).toBeNull();
  b.resolve(detail("b"));
  await flush();
  expect(chat.detail()?.session.id).toBe("b");
});

test("a failed session can be retried without leaving it", async () => {
  mocks.push(
    spyOn(bridge, "getSession")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(detail("a")),
  );
  await mount();
  expect(chat.loadError()).toBeTruthy();
  expect(chat.detail()).toBeNull();
  await chat.selectSession("a");
  await flush();
  expect(chat.detail()?.session.id).toBe("a");
});

test("latest refresh wins even for the same session", async () => {
  await mount();
  const older = deferred<SessionDetail>();
  const newer = deferred<SessionDetail>();
  mocks.push(
    spyOn(bridge, "getSession")
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise),
  );
  const first = chat.refresh();
  await flush();
  const second = chat.refresh();
  await flush();
  newer.resolve(detail("a", "new"));
  await second;
  older.resolve(detail("a", "old"));
  await first;
  expect(chat.detail()?.session.title).toBe("new");
});

test("send success owns only its submitted draft and session", async () => {
  const sent = deferred<{ runId: string }>();
  mocks.push(spyOn(bridge, "sendMessage").mockReturnValue(sent.promise));
  await mount();
  chat.setInput("first");
  chat.send();
  chat.setInput("later");
  await chat.selectSession("b");
  await flush();
  chat.setInput("other session");
  sent.resolve({ runId: "run-a" });
  await flush();
  expect(chat.input()).toBe("other session");
  await chat.selectSession("a");
  await flush();
  expect(chat.input()).toBe("later");
});

test("send failure keeps subsequent editing", async () => {
  const sent = deferred<{ runId: string }>();
  mocks.push(spyOn(bridge, "sendMessage").mockReturnValue(sent.promise));
  await mount();
  chat.setInput("first");
  chat.send();
  chat.setInput("later");
  sent.reject(new Error("offline"));
  await flush();
  expect(chat.input()).toBe("later");
});

test("disabled model rosters never revive a primary model", () => {
  const disabled = {
    ...bootstrap,
    providers: bootstrap.providers.map((p) => ({
      ...p,
      models: p.models.map((m) => ({ ...m, enabled: false })),
    })),
  };
  expect(deriveSelection(disabled, null)).toBeNull();
});

test("stream handoff uses message identity, never historical text", () => {
  const snapshot = detail("a");
  snapshot.session.messages = [
    { id: "old", role: "assistant", blocks: [{ type: "text", text: "Hello world" }] },
  ] as SessionDetail["session"]["messages"];
  const call = { callId: "call", runId: "run", text: "Hello", messageId: "new" };
  expect(prunePendingCalls([call], snapshot)).toEqual([call]);
  snapshot.session.messages.push({ ...snapshot.session.messages[0], id: "new" });
  expect(prunePendingCalls([call], snapshot)).toEqual([]);
});

test("late subscription registration is immediately released after disposal", async () => {
  const events = deferred<() => void>();
  const streams = deferred<() => void>();
  mocks.push(spyOn(bridge, "onPhiEvent").mockReturnValue(events.promise));
  mocks.push(spyOn(bridge, "onModelStream").mockReturnValue(streams.promise));
  let stop!: () => void;
  let released = 0;
  createRoot((end) => {
    dispose = end;
    stop = usePhiStream({
      currentId: () => "a",
      currentRun: () => null,
      refresh: async () => {},
      notifyError: () => {},
    }).start();
  });
  stop();
  events.resolve(() => released++);
  streams.resolve(() => released++);
  await flush();
  expect(released).toBe(2);
});

test("main chat ignores subagent runs and hands off streamed calls by durable identity", async () => {
  const snapshot = detail("a");
  snapshot.session.runs = [
    { id: "main-run", threadId: "main", state: "Running" },
    { id: "agent-run", threadId: "agent:child", parentRunId: "main-run", state: "Succeeded" },
  ] as SessionDetail["session"]["runs"];
  let event!: Parameters<typeof bridge.onPhiEvent>[0];
  let delta!: Parameters<typeof bridge.onModelStream>[0];
  mocks.push(spyOn(bridge, "getSession").mockResolvedValue(snapshot));
  mocks.push(
    spyOn(bridge, "onPhiEvent").mockImplementation(async (handler) => {
      event = handler;
      return () => {};
    }),
  );
  mocks.push(
    spyOn(bridge, "onModelStream").mockImplementation(async (handler) => {
      delta = handler;
      return () => {};
    }),
  );
  await mount();
  expect(chat.currentRun()?.id).toBe("main-run");
  expect(chat.isRunning()).toBe(true);
  delta({ kind: "text", runId: "agent-run", callId: "child", text: "background" });
  expect(chat.streamText()).toBe("");
  event({ type: "RunScheduled", sessionId: "a", runId: "main-run", threadId: "main" });
  delta({ kind: "text", runId: "main-run", callId: "first", text: "Hello" });
  event({ type: "ModelCallReturned", sessionId: "a", runId: "main-run", callId: "first" });
  event({
    type: "MessageAppended",
    sessionId: "a",
    threadId: "agent:child",
    role: "assistant",
    messageId: "child-message",
  });
  await chat.refresh();
  expect(chat.streamText()).toBe("Hello");
  event({
    type: "MessageAppended",
    sessionId: "a",
    threadId: "main",
    role: "assistant",
    messageId: "first-message",
  });
  const next = {
    ...snapshot,
    session: {
      ...snapshot.session,
      messages: [
        { id: "first-message", role: "assistant", blocks: [{ type: "text", text: "Hello" }] },
      ],
    },
  } as SessionDetail;
  mocks.push(spyOn(bridge, "getSession").mockResolvedValue(next));
  await chat.refresh();
  expect(chat.streamText()).toBe("");
  delta({ kind: "text", runId: "main-run", callId: "second", text: "Hello" });
  await chat.refresh();
  expect(chat.streamText()).toBe("Hello");
  event({ type: "RunSucceeded", sessionId: "a", runId: "main-run" });
  expect(chat.streamEnded()).toBe(true);
  expect(chat.streamText()).toBe("Hello");
});

test("failed streamed text stays visible until its durable message arrives", async () => {
  let event!: Parameters<typeof bridge.onPhiEvent>[0];
  let delta!: Parameters<typeof bridge.onModelStream>[0];
  mocks.push(
    spyOn(bridge, "onPhiEvent").mockImplementation(async (handler) => {
      event = handler;
      return () => {};
    }),
  );
  mocks.push(
    spyOn(bridge, "onModelStream").mockImplementation(async (handler) => {
      delta = handler;
      return () => {};
    }),
  );
  await mount();
  event({ type: "RunScheduled", sessionId: "a", runId: "run", threadId: "main" });
  delta({ kind: "text", runId: "run", callId: "call", text: "Partial answer" });
  event({ type: "ModelCallFailed", runId: "run", callId: "call" });
  expect(chat.streamText()).toBe("Partial answer");
  event({
    type: "MessageAppended",
    sessionId: "a",
    threadId: "main",
    role: "assistant",
    messageId: "saved",
  });
  event({ type: "RunFailed", sessionId: "a", runId: "run" });
  expect(chat.streamText()).toBe("Partial answer");
  const saved = detail("a");
  saved.session.messages = [
    { id: "saved", role: "assistant", blocks: [{ type: "text", text: "Partial answer" }] },
  ] as SessionDetail["session"]["messages"];
  mocks.push(spyOn(bridge, "getSession").mockResolvedValue(saved));
  await chat.refresh();
  expect(chat.streamText()).toBe("");
  expect(chat.detail()?.session.messages).toHaveLength(1);

  event({ type: "RunScheduled", sessionId: "a", runId: "retry-run", threadId: "main" });
  delta({ kind: "text", runId: "retry-run", callId: "attempt-1", text: "Old attempt" });
  event({ type: "ModelCallFailed", runId: "retry-run", callId: "attempt-1" });
  event({ type: "ModelCallStarted", runId: "retry-run", callId: "attempt-2" });
  expect(chat.streamText()).toBe("Old attempt");
  delta({ kind: "text", runId: "retry-run", callId: "attempt-2", text: "Retry answer" });
  expect(chat.streamText()).toBe("Retry answer");
  event({ type: "ModelCallFailed", runId: "retry-run", callId: "attempt-2" });
  event({ type: "ModelCallReturned", runId: "retry-run", callId: "tool-only-retry" });
  expect(chat.streamText()).toBe("");
});

test("refresh bursts are serialized and disposal cancels queued refreshes", async () => {
  const first = deferred<void>();
  const second = deferred<void>();
  const calls: boolean[] = [];
  let stream!: ReturnType<typeof usePhiStream>;
  let stop!: () => void;
  createRoot((end) => {
    dispose = end;
    stream = usePhiStream({
      currentId: () => "a",
      currentRun: () => null,
      refresh: (includeSession) => {
        calls.push(includeSession);
        return calls.length === 1 ? first.promise : second.promise;
      },
      notifyError: () => {},
    });
    stop = stream.start();
  });
  stream.scheduleRefresh(false);
  await new Promise((resolve) => setTimeout(resolve, 140));
  for (let i = 0; i < 20; i++) stream.scheduleRefresh();
  expect(calls).toEqual([false]);
  first.resolve();
  await new Promise((resolve) => setTimeout(resolve, 140));
  expect(calls).toEqual([false, true]);
  stream.scheduleRefresh();
  stop();
  second.resolve();
  await new Promise((resolve) => setTimeout(resolve, 140));
  expect(calls).toHaveLength(2);
});

test("subscription failures are reported locally", async () => {
  const failure = new Error("listener failed");
  mocks.push(spyOn(bridge, "onPhiEvent").mockRejectedValue(failure));
  const errors: unknown[] = [];
  let stop!: () => void;
  createRoot((end) => {
    dispose = end;
    stop = usePhiStream({
      currentId: () => "a",
      currentRun: () => null,
      refresh: async () => {},
      notifyError: (error) => errors.push(error),
    }).start();
  });
  await flush();
  expect(errors).toEqual([failure]);
  stop();
});

test("image import completes into its original session draft", async () => {
  const added = deferred<ImageAsset>();
  mocks.push(spyOn(platform, "openImages").mockResolvedValue(["image.png"]));
  mocks.push(spyOn(bridge, "addImageAttachment").mockReturnValue(added.promise));
  await mount();
  const attaching = chat.attachImages();
  await flush();
  await chat.selectSession("b");
  await flush();
  added.resolve({ assetId: "asset-a" } as ImageAsset);
  await attaching;
  expect(chat.attachments()).toHaveLength(0);
  await chat.selectSession("a");
  await flush();
  expect(chat.attachments().map((asset) => asset.assetId)).toEqual(["asset-a"]);
});
