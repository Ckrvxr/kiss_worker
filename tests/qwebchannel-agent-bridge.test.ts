import { describe, expect, it, vi } from "vitest";
import type {
  AgentEvent,
  AgentSessionHistory,
} from "../src/bridge/agent-contract";
import {
  createMockAgentBridge,
  createQWebChannelAgentBridge,
  type QWebChannelNativeBridge,
  type QWebChannelSignal,
} from "../src/bridge/agent-bridge";

class FakeSignal<
  T extends (...args: never[]) => void,
> implements QWebChannelSignal<T> {
  private listeners = new Set<T>();

  connect(listener: T) {
    this.listeners.add(listener);
  }

  emit(...args: Parameters<T>) {
    for (const listener of this.listeners) listener(...args);
  }
}

type TestNativeBridge = Omit<
  QWebChannelNativeBridge,
  "sessionReady" | "agentEvent" | "agentError" | "sessionClosed"
> & {
  sessionReady: FakeSignal<
    (
      sessionId: string,
      projectPath: string,
      history?: AgentSessionHistory,
    ) => void
  >;
  agentEvent: FakeSignal<(event: AgentEvent) => void>;
  agentError: FakeSignal<
    (sessionId: string, code: string, message: string) => void
  >;
  sessionClosed: FakeSignal<(sessionId: string) => void>;
};

function createNativeBridge(): TestNativeBridge {
  const native: TestNativeBridge = {
    sessionReady: new FakeSignal(),
    agentEvent: new FakeSignal(),
    agentError: new FakeSignal(),
    sessionClosed: new FakeSignal(),
    openProjectSession: vi.fn((projectPath: string) => {
      queueMicrotask(() =>
        native.sessionReady.emit("kiss-session", projectPath),
      );
    }),
    prompt: vi.fn(
      (_sessionId: string, _message: string, callback: (ok: boolean) => void) =>
        callback(true),
    ),
    abort: vi.fn((_sessionId: string, callback: (ok: boolean) => void) =>
      callback(true),
    ),
    close: vi.fn((_sessionId: string) => undefined),
  };
  return native;
}

describe("QWebChannel AgentBridge adapter", () => {
  it("turns native signals and callbacks into the UI contract", async () => {
    const native = createNativeBridge();
    const bridge = await createQWebChannelAgentBridge({ native });
    const events: unknown[] = [];
    bridge.subscribe((event) => events.push(event));

    const session = await bridge.openProjectSession({
      projectPath: "/tmp/project",
    });
    expect(session).toEqual({
      sessionId: "kiss-session",
      projectPath: "/tmp/project",
      state: "ready",
      history: { messages: [] },
    });

    native.agentEvent.emit({
      type: "text_delta",
      sessionId: "kiss-session",
      delta: "hello",
    });
    expect(events).toEqual([
      { type: "text_delta", sessionId: "kiss-session", delta: "hello" },
    ]);

    await bridge.prompt({ sessionId: "kiss-session", message: "hi" });
    await bridge.abort({ sessionId: "kiss-session" });
    await bridge.close({ sessionId: "kiss-session" });
    expect(native.prompt).toHaveBeenCalledWith(
      "kiss-session",
      "hi",
      expect.any(Function),
    );
    expect(native.abort).toHaveBeenCalledWith(
      "kiss-session",
      expect.any(Function),
    );
    expect(native.close).toHaveBeenCalledWith("kiss-session");

    native.pickProjectDirectory = vi.fn((callback) => callback("/tmp/project"));
    expect(await bridge.pickProjectDirectory?.()).toBe("/tmp/project");
    expect(native.pickProjectDirectory).toHaveBeenCalledOnce();
  });

  it("returns persisted session history from the native session-ready signal", async () => {
    const native = createNativeBridge();
    native.openProjectSession = vi.fn((projectPath: string) => {
      queueMicrotask(() =>
        native.sessionReady.emit(projectPath, projectPath, {
          messages: [
            {
              id: "history-1",
              role: "assistant",
              content: "已恢复",
              tools: [],
              status: "completed",
            },
          ],
        }),
      );
    });
    const bridge = await createQWebChannelAgentBridge({ native });

    await expect(
      bridge.openProjectSession({ projectPath: "/tmp/project" }),
    ).resolves.toMatchObject({
      history: {
        messages: [
          expect.objectContaining({ id: "history-1", content: "已恢复" }),
        ],
      },
    });
  });

  it("converts native errors into agent_error events and rejects calls", async () => {
    const native = createNativeBridge();
    const bridge = await createQWebChannelAgentBridge({ native });
    const events: unknown[] = [];
    bridge.subscribe((event) => events.push(event));

    native.agentError.emit("", "INVALID_PROJECT", "bad project");
    expect(events).toEqual([
      {
        type: "agent_error",
        sessionId: "",
        code: "INVALID_PROJECT",
        message: "bad project",
      },
    ]);

    const rejectingNative = createNativeBridge();
    rejectingNative.prompt = vi.fn((_sessionId, _message, callback) =>
      callback(false),
    );
    const rejectingBridge = await createQWebChannelAgentBridge({
      native: rejectingNative,
    });
    await expect(
      rejectingBridge.prompt({ sessionId: "kiss-session", message: "hi" }),
    ).rejects.toThrow("Agent bridge rejected prompt");
  });

  it("creates the adapter from the Qt transport object", async () => {
    const native = createNativeBridge();
    const transport = { send: vi.fn() };
    class FakeQWebChannel {
      constructor(
        receivedTransport: unknown,
        callback: (channel: { objects: Record<string, unknown> }) => void,
      ) {
        expect(receivedTransport).toBe(transport);
        callback({ objects: { agentBridge: native } });
      }
    }

    const bridge = await createQWebChannelAgentBridge({
      transport,
      QWebChannel: FakeQWebChannel,
    });
    await expect(
      bridge.openProjectSession({ projectPath: "/tmp/project" }),
    ).resolves.toMatchObject({ sessionId: "kiss-session" });
  });
});

describe("mock AgentBridge", () => {
  it("is usable when the UI runs outside the Qt host", async () => {
    const bridge = createMockAgentBridge();
    const events: string[] = [];
    bridge.subscribe((event) => {
      if (event.type === "text_delta") events.push(event.delta);
    });

    const first = await bridge.openProjectSession({
      projectPath: "/tmp/project",
    });
    const second = await bridge.openProjectSession({
      projectPath: "/tmp/project",
    });
    expect(first.sessionId).toBe(second.sessionId);
    await bridge.prompt({ sessionId: first.sessionId, message: "hi" });
    expect(events).toEqual(["mock response"]);
  });

  it("keeps mock session history across close and reopen", async () => {
    const bridge = createMockAgentBridge();
    const first = await bridge.openProjectSession({
      projectPath: "/tmp/project",
    });
    await bridge.prompt({
      sessionId: first.sessionId,
      message: "保存这次对话",
    });
    await bridge.close({ sessionId: first.sessionId });

    const reopened = await bridge.openProjectSession({
      projectPath: "/tmp/project",
    });
    expect(reopened.history?.messages).toEqual([
      expect.objectContaining({
        role: "user",
        content: "保存这次对话",
      }),
      expect.objectContaining({
        role: "assistant",
        content: "mock response",
      }),
    ]);
  });
});
