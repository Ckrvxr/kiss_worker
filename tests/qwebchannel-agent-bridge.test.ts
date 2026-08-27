import { describe, expect, it, vi } from "vitest";
import type {
  AgentTask,
  AgentEvent,
  AgentSessionHistory,
} from "../src/bridge/agent-contract";
import {
  createQWebChannelAgentBridge,
  createRuntimeAgentBridge,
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
    listTasks: vi.fn((callback: (response: unknown) => void) =>
      callback({ ok: true, tasks: [] }),
    ),
    saveTask: vi.fn(
      (
        _id: string,
        _title: string,
        _prompt: string,
        _folderPath: string,
        callback: (accepted: boolean) => void,
      ) => callback(true),
    ),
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

  it("loads and saves persisted tasks through the native bridge", async () => {
    const native = {
      ...createNativeBridge(),
      listTasks: vi.fn((callback: (response: unknown) => void) =>
        callback({
          ok: true,
          tasks: [
            {
              id: "task-1",
              title: "持久化任务",
              prompt: "继续处理",
              folderPath: "/tmp/project",
              status: "recent" as const,
            },
          ],
        }),
      ),
      saveTask: vi.fn(
        (
          _id: string,
          _title: string,
          _prompt: string,
          _folderPath: string,
          callback: (accepted: boolean) => void,
        ) => callback(true),
      ),
    };
    const bridge = await createQWebChannelAgentBridge({ native });

    await expect(bridge.listTasks()).resolves.toEqual([
      {
        id: "task-1",
        title: "持久化任务",
        prompt: "继续处理",
        folderPath: "/tmp/project",
        status: "recent",
      },
    ]);
    const task: AgentTask = {
      id: "task-2",
      title: "新任务",
      prompt: "保存我",
      folderPath: "/tmp/project",
      status: "recent",
    };
    await bridge.saveTask(task);
    expect(native.saveTask).toHaveBeenCalledWith(
      task.id,
      task.title,
      task.prompt,
      task.folderPath,
      expect.any(Function),
    );
  });

  it("rejects malformed persisted task data", async () => {
    const native = {
      ...createNativeBridge(),
      listTasks: vi.fn((callback: (response: unknown) => void) =>
        callback({ ok: true, tasks: [{ id: "missing-required-fields" }] }),
      ),
    };
    const bridge = await createQWebChannelAgentBridge({ native });

    await expect(bridge.listTasks()).rejects.toThrow(
      "Invalid persisted task data",
    );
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

  it("does not fall back to a mock bridge outside the Qt host", async () => {
    await expect(createRuntimeAgentBridge()).rejects.toThrow(
      "the mock bridge is disabled",
    );
  });
});
