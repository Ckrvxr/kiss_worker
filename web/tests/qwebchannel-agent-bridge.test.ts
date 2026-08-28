import { describe, expect, it, vi } from "vitest";
import type {
  AgentSessionRecord,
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
    listSessions: vi.fn((callback: (response: unknown) => void) =>
      callback({ ok: true, sessions: [] }),
    ),
    suggestNewSessionFolder: vi.fn((callback: (path: string) => void) =>
      callback("/tmp/project"),
    ),
    saveSession: vi.fn(
      (
        _id: string,
        _title: string,
        _prompt: string,
        _folderPath: string,
        callback: (accepted: boolean) => void,
      ) => callback(true),
    ),
    deleteSession: vi.fn(
      (_sessionId: string, callback: (accepted: boolean) => void) =>
        callback(true),
    ),
    openSession: vi.fn((projectPath: string, sessionId: string) => {
      queueMicrotask(() => native.sessionReady.emit(sessionId, projectPath));
    }),
    prompt: vi.fn(
      (
        _sessionId: string,
        _message: string,
        _turnId: string,
        callback: (ok: boolean) => void,
      ) => callback(true),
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

    const session = await bridge.openSession({
      sessionId: "kiss-session",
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
    native.agentEvent.emit({
      type: "assistant_final",
      sessionId: "kiss-session",
      content: "hello",
    });
    expect(events).toEqual([
      { type: "text_delta", sessionId: "kiss-session", delta: "hello" },
      { type: "assistant_final", sessionId: "kiss-session", content: "hello" },
    ]);

    await bridge.prompt({
      sessionId: "kiss-session",
      message: "hi",
      turnId: "turn-1",
    });
    await bridge.abort({ sessionId: "kiss-session" });
    await bridge.close({ sessionId: "kiss-session" });
    await expect(bridge.suggestNewSessionFolder()).resolves.toBe(
      "/tmp/project",
    );
    expect(native.suggestNewSessionFolder).toHaveBeenCalledOnce();
    expect(native.prompt).toHaveBeenCalledWith(
      "kiss-session",
      "hi",
      "turn-1",
      expect.any(Function),
    );
    expect(native.abort).toHaveBeenCalledWith(
      "kiss-session",
      expect.any(Function),
    );
    expect(native.close).toHaveBeenCalledWith("kiss-session");

    await bridge.deleteSession("kiss-session");
    expect(native.deleteSession).toHaveBeenCalledWith(
      "kiss-session",
      expect.any(Function),
    );

    native.pickProjectDirectory = vi.fn((callback) => callback("/tmp/project"));
    expect(await bridge.pickProjectDirectory?.()).toBe("/tmp/project");
    expect(native.pickProjectDirectory).toHaveBeenCalledOnce();
  });

  it("bridges real Pi model catalog and credential operations", async () => {
    const native = createNativeBridge();
    const modelResponse = new FakeSignal<
      (requestId: string, response: unknown) => void
    >();
    native.modelResponse = modelResponse;
    const catalog = {
      providers: [
        {
          id: "anthropic",
          name: "Anthropic",
          alias: "",
          isBuiltin: true,
          enabled: true,
          auth: { apiKey: true, oauth: true },
          status: "ready" as const,
          credentialType: "api_key" as const,
          modelCount: 1,
          enabledModelCount: 1,
        },
      ],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    native.getModelCatalog = vi.fn((requestId) =>
      queueMicrotask(() =>
        modelResponse.emit(requestId, { success: true, data: catalog }),
      ),
    );
    native.setProviderApiKey = vi.fn((requestId, providerId, apiKey) => {
      expect(providerId).toBe("anthropic");
      expect(apiKey).toBe("secret-is-only-an-input");
      queueMicrotask(() =>
        modelResponse.emit(requestId, { success: true, data: catalog }),
      );
    });
    native.addBuiltinProvider = vi.fn((requestId, providerId) => {
      expect(providerId).toBe("anthropic");
      queueMicrotask(() =>
        modelResponse.emit(requestId, { success: true, data: catalog }),
      );
    });
    const bridge = await createQWebChannelAgentBridge({ native });

    await expect(bridge.getModelCatalog?.()).resolves.toEqual(catalog);
    await expect(bridge.addBuiltinProvider?.("anthropic")).resolves.toEqual(
      catalog,
    );
    await expect(
      bridge.setProviderApiKey?.({
        providerId: "anthropic",
        apiKey: "secret-is-only-an-input",
      }),
    ).resolves.toEqual(catalog);
    expect(native.getModelCatalog).toHaveBeenCalledOnce();
    expect(native.addBuiltinProvider).toHaveBeenCalledOnce();
    expect(native.setProviderApiKey).toHaveBeenCalledOnce();
  });

  it("passes a selected model to native session startup", async () => {
    const native = createNativeBridge();
    native.openSessionWithModel = vi.fn(
      (projectPath, sessionId, provider, model, thinkingLevel) => {
        expect([
          projectPath,
          sessionId,
          provider,
          model,
          thinkingLevel,
        ]).toEqual([
          "/tmp/project",
          "kiss-session",
          "openrouter",
          "openai/o3-mini",
          "high",
        ]);
        queueMicrotask(() => native.sessionReady.emit(sessionId, projectPath));
      },
    );
    const bridge = await createQWebChannelAgentBridge({ native });

    await bridge.openSession({
      sessionId: "kiss-session",
      projectPath: "/tmp/project",
      provider: "openrouter",
      model: "openai/o3-mini",
      thinkingLevel: "high",
    });
    expect(native.openSessionWithModel).toHaveBeenCalledWith(
      "/tmp/project",
      "kiss-session",
      "openrouter",
      "openai/o3-mini",
      "high",
    );
  });

  it("returns persisted session history from the native session-ready signal", async () => {
    const native = createNativeBridge();
    native.openSession = vi.fn((projectPath: string, sessionId: string) => {
      queueMicrotask(() =>
        native.sessionReady.emit(sessionId, projectPath, {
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
      bridge.openSession({
        sessionId: "kiss-session",
        projectPath: "/tmp/project",
      }),
    ).resolves.toMatchObject({
      history: {
        messages: [
          expect.objectContaining({ id: "history-1", content: "已恢复" }),
        ],
      },
    });
  });

  it("supersedes a pending session open when the user switches quickly", async () => {
    const native = createNativeBridge();
    native.openSession = vi.fn(() => undefined);
    const bridge = await createQWebChannelAgentBridge({ native });

    const firstOpen = bridge.openSession({
      sessionId: "session-first",
      projectPath: "/tmp/project",
    });
    const secondOpen = bridge.openSession({
      sessionId: "session-second",
      projectPath: "/tmp/project",
    });

    await expect(firstOpen).rejects.toThrow("Session open superseded");
    native.sessionReady.emit("session-first", "/tmp/project");
    native.sessionReady.emit("session-second", "/tmp/project");
    await expect(secondOpen).resolves.toMatchObject({
      sessionId: "session-second",
    });
  });

  it("loads and saves persisted sessions through the native bridge", async () => {
    const native = {
      ...createNativeBridge(),
      listSessions: vi.fn((callback: (response: unknown) => void) =>
        callback({
          ok: true,
          sessions: [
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
      saveSession: vi.fn(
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

    await expect(bridge.listSessions()).resolves.toEqual([
      {
        id: "task-1",
        title: "持久化任务",
        prompt: "继续处理",
        folderPath: "/tmp/project",
        status: "recent",
      },
    ]);
    const session: AgentSessionRecord = {
      id: "session-2",
      title: "新会话",
      prompt: "保存我",
      folderPath: "/tmp/project",
      status: "recent",
    };
    await bridge.saveSession(session);
    expect(native.saveSession).toHaveBeenCalledWith(
      session.id,
      session.title,
      session.prompt,
      session.folderPath,
      expect.any(Function),
    );
  });

  it("loads and saves app settings through the native bridge", async () => {
    const native = createNativeBridge();
    native.loadSettings = vi.fn((callback) =>
      callback({ ok: true, settings: { "show-tips": false } }),
    );
    native.saveSettings = vi.fn((_settings, callback) => callback(true));
    const bridge = await createQWebChannelAgentBridge({ native });

    await expect(bridge.loadSettings?.()).resolves.toEqual({
      "show-tips": false,
    });
    await bridge.saveSettings?.({ "show-tips": true });

    expect(native.loadSettings).toHaveBeenCalledOnce();
    expect(native.saveSettings).toHaveBeenCalledWith(
      { "show-tips": true },
      expect.any(Function),
    );
  });

  it("rejects malformed persisted session data", async () => {
    const native = {
      ...createNativeBridge(),
      listSessions: vi.fn((callback: (response: unknown) => void) =>
        callback({ ok: true, sessions: [{ id: "missing-required-fields" }] }),
      ),
    };
    const bridge = await createQWebChannelAgentBridge({ native });

    await expect(bridge.listSessions()).rejects.toThrow(
      "Invalid persisted session data",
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
    rejectingNative.prompt = vi.fn((_sessionId, _message, _turnId, callback) =>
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
      bridge.openSession({
        sessionId: "kiss-session",
        projectPath: "/tmp/project",
      }),
    ).resolves.toMatchObject({ sessionId: "kiss-session" });
  });

  it("does not fall back to a mock bridge outside the Qt host", async () => {
    await expect(createRuntimeAgentBridge()).rejects.toThrow(
      "the mock bridge is disabled",
    );
  });
});
