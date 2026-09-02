import { describe, expect, it, vi, beforeEach } from "vitest";
import type { AgentEvent } from "../src/client/agent-contract";
import { NetworkAgentClient } from "../src/client/network-client";

function success(data: unknown): unknown {
  return { data, meta: { requestId: "test-request" } };
}

describe("NetworkAgentClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("exchanges a pairing token from the URL fragment", async () => {
    const originalUrl = window.location.href;
    window.history.pushState({}, "", "/pair#token=pairing-token");
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(url), init });
        if (String(url).includes("/api/remote/pairing/exchange")) {
          return {
            ok: true,
            status: 200,
            json: async () =>
              success({
                authenticated: true,
                deviceId: "device-test",
                sessionToken: "a".repeat(43),
                sessionTtlSeconds: 3600,
              }),
          };
        }
        if (String(url).includes("/api/snapshot")) {
          return {
            ok: true,
            status: 200,
            json: async () =>
              success({
                serverInstanceId: "srv-pair",
                stateRevision: 0,
                eventSequence: 0,
                recentSessions: { items: [], nextCursor: null },
                settings: {},
                modelCatalog: {
                  providers: [],
                  providerPresets: [],
                  models: [],
                  availableModels: [],
                },
                runtime: { activeSessionIds: [] },
              }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    ) as unknown as typeof fetch;

    try {
      const client = new NetworkAgentClient("http://10.144.144.1:4011");
      await client.initialize();
      const exchange = requests.find((request) =>
        request.url.includes("/api/remote/pairing/exchange"),
      );
      expect(JSON.parse(String(exchange?.init?.body))).toMatchObject({
        token: "pairing-token",
      });
      expect(exchange?.url).not.toContain("token=pairing-token");
      expect(window.location.pathname).toBe("/");
      expect(window.location.hash).toBe("");
    } finally {
      window.history.replaceState({}, "", originalUrl);
    }
  });

  it("initializes, loads snapshot, and issues commands", async () => {
    let postedSessionCommand: Record<string, unknown> | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementation(async (url: string, init?: RequestInit) => {
        const urlStr = url.toString();
        if (urlStr.includes("/api/auth/session")) {
          return {
            ok: true,
            status: 200,
            json: async () => success({ authenticated: true }),
          };
        }
        if (urlStr.includes("/api/snapshot")) {
          return {
            ok: true,
            status: 200,
            json: async () =>
              success({
                serverInstanceId: "srv-1",
                stateRevision: 1,
                eventSequence: 5,
                recentSessions: { items: [], nextCursor: null },
                settings: { "ui.theme": "dark" },
                modelCatalog: {
                  providers: [],
                  providerPresets: [],
                  models: [],
                  availableModels: [],
                },
                runtime: { activeSessionIds: [] },
              }),
          };
        }
        if (urlStr.includes("/api/sessions") && init?.method === "GET") {
          return {
            ok: true,
            status: 200,
            json: async () =>
              success({
                items: [
                  {
                    id: "sess-1",
                    title: "Test Task",
                    cwd: "/project",
                    updatedAt: "2026-08-29T00:00:00Z",
                    isStreaming: false,
                  },
                ],
                nextCursor: null,
              }),
          };
        }
        if (urlStr.includes("/api/folder/suggest")) {
          return {
            ok: true,
            status: 200,
            json: async () => success({ suggestedFolder: "/suggested/path" }),
          };
        }
        if (urlStr.includes("/api/commands") && init?.method === "POST") {
          const body = JSON.parse(init.body as string);
          postedSessionCommand = body.command;
          return {
            ok: true,
            status: 200,
            json: async () =>
              success({
                clientCommandId: body.clientCommandId,
                status: "succeeded",
                stateRevision: 2,
                result: { ok: true, dispatch: "direct" },
              }),
          };
        }
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: "Not found" }),
        };
      });

    globalThis.fetch = fetchMock;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await client.initialize();

    const sessions = await client.listSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe("sess-1");
    expect(sessions[0].title).toBe("Test Task");

    const suggested = await client.suggestNewSessionFolder();
    expect(suggested).toBe("/suggested/path");

    const settings = await client.loadSettings();
    expect(settings["ui.theme"]).toBe("dark");

    await expect(
      client.prompt({
        sessionId: "sess-1",
        message: "hi",
        mode: "interrupt",
      }),
    ).resolves.toBe("direct");
    expect(postedSessionCommand).toEqual({
      type: "session.prompt.enqueue",
      sessionId: "sess-1",
      message: "hi",
      mode: "interrupt",
      turnId: expect.any(String),
    });
    await expect(
      client.deleteQueuedPrompt({ sessionId: "sess-1", turnId: "turn-queued" }),
    ).resolves.toBeUndefined();
    expect(postedSessionCommand).toEqual({
      type: "session.prompt.delete",
      sessionId: "sess-1",
      turnId: "turn-queued",
    });
    await expect(
      client.abort({ sessionId: "sess-1" }),
    ).resolves.toBeUndefined();
  });

  it("delegates pickProjectDirectory to nativeShell when available", async () => {
    window.nativeShell = {
      pickProjectDirectory: vi.fn().mockResolvedValue("/picked/directory"),
    };

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    const dir = await client.pickProjectDirectory();
    expect(dir).toBe("/picked/directory");
    expect(window.nativeShell.pickProjectDirectory).toHaveBeenCalledWith();
  });

  it("uses the global context endpoint without a project path", async () => {
    const requests: Array<{ url: string; body?: unknown }> = [];
    const promptModuleIds = [
      "custom-base",
      "identity",
      "tools",
      "guidelines",
      "documentation",
      "append",
      "project-context",
      "skills",
      "cwd",
    ] as const;
    const editablePromptModuleIds = new Set([
      "custom-base",
      "identity",
      "documentation",
      "append",
    ]);
    const contextSnapshot = {
      agentsFile: {
        path: "/Users/me/.config/kiss_worker/AGENTS.md",
        exists: true,
        content: "global rules",
      },
      promptAssembly: {
        mode: "default",
        modules: promptModuleIds.map((id, order) => ({
          id,
          order,
          content: id === "identity" ? "Pi identity" : "",
          defaultContent: id === "identity" ? "Pi identity" : "",
          editable: editablePromptModuleIds.has(id),
          generated: !editablePromptModuleIds.has(id),
          active: id !== "custom-base",
          included: id === "identity",
          status:
            id === "custom-base"
              ? "inactive"
              : id === "identity"
                ? "default"
                : "readonly",
        })),
      },
    };
    globalThis.fetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        const urlString = String(url);
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        requests.push({ url: urlString, body });
        if (urlString.endsWith("/api/context")) {
          return {
            ok: true,
            status: 200,
            json: async () => success(contextSnapshot),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "context-command",
              status: "succeeded",
              stateRevision: 1,
              result: { ok: true },
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await client.saveAgentsFile({ content: "global rules" });
    await client.savePromptModule({
      moduleId: "identity",
      content: "global prompt",
    });

    expect(requests).toEqual([
      {
        url: "http://127.0.0.1:4173/api/commands",
        body: {
          clientCommandId: expect.any(String),
          command: { type: "context.update-agents", content: "global rules" },
        },
      },
      { url: "http://127.0.0.1:4173/api/context" },
      {
        url: "http://127.0.0.1:4173/api/commands",
        body: {
          clientCommandId: expect.any(String),
          command: {
            type: "context.update-prompt-module",
            moduleId: "identity",
            content: "global prompt",
          },
        },
      },
      { url: "http://127.0.0.1:4173/api/context" },
    ]);
  });

  it("loads skills, sends a scoped toggle command, and opens fixed skill roots", async () => {
    const catalog = {
      groups: [
        { scope: "user", rootPath: "/user/skills", skills: [] },
        { scope: "application", rootPath: "/app/skills", skills: [] },
      ],
    };
    let postedCommand: any;
    globalThis.fetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).endsWith("/api/skills")) {
          return {
            ok: true,
            status: 200,
            json: async () => success(catalog),
          };
        }
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: catalog,
            }),
        };
      },
    ) as unknown as typeof fetch;
    window.nativeShell = {
      openUserSkillsDirectory: vi.fn(),
      openApplicationSkillsDirectory: vi.fn(),
    };

    try {
      const client = new NetworkAgentClient("http://127.0.0.1:4173");
      await expect(client.getSkillCatalog()).resolves.toEqual(catalog);
      await expect(
        client.setSkillEnabled({ skillId: "skill:user:test", enabled: false }),
      ).resolves.toEqual(catalog);
      await client.openUserSkillsDirectory();
      await client.openApplicationSkillsDirectory();

      expect(postedCommand.command).toEqual({
        type: "skill.set-enabled",
        skillId: "skill:user:test",
        enabled: false,
      });
      expect(window.nativeShell.openUserSkillsDirectory).toHaveBeenCalledWith();
      expect(
        window.nativeShell.openApplicationSkillsDirectory,
      ).toHaveBeenCalledWith();
    } finally {
      delete window.nativeShell;
    }
  });

  it("sends the complete provider order and returns the updated catalog", async () => {
    const catalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    let postedCommand: any;
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: catalog,
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await expect(
      client.setProviderOrder(["ollama", "openrouter"]),
    ).resolves.toEqual(catalog);

    expect(postedCommand.command).toEqual({
      type: "model.provider.set_order",
      providerIds: ["ollama", "openrouter"],
    });
  });

  it("sends both model orders and the selected mode", async () => {
    const catalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    let postedCommand: any;
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: catalog,
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await expect(
      client.setModelOrder({
        providerId: "openrouter",
        mode: "automatic",
        manual: ["gpt-10", "gpt-2"],
        automatic: ["gpt-2", "gpt-10"],
      }),
    ).resolves.toEqual(catalog);

    expect(postedCommand.command).toEqual({
      type: "model.provider.set_model_order",
      providerId: "openrouter",
      mode: "automatic",
      manual: ["gpt-10", "gpt-2"],
      automatic: ["gpt-2", "gpt-10"],
    });
  });

  it("sends a model delete command", async () => {
    const catalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    let postedCommand: any;
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: catalog,
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await expect(
      client.deleteModel({ providerId: "openrouter", modelId: "gpt-2" }),
    ).resolves.toEqual(catalog);

    expect(postedCommand.command).toEqual({
      type: "model.delete_model",
      providerId: "openrouter",
      modelId: "gpt-2",
    });
  });

  it("sends a built-in provider delete command", async () => {
    const catalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    let postedCommand: any;
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: catalog,
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await expect(client.deleteBuiltinProvider("openrouter")).resolves.toEqual(
      catalog,
    );

    expect(postedCommand.command).toEqual({
      type: "model.provider.delete_builtin",
      providerId: "openrouter",
    });
  });

  it("preserves message creation timestamps when opening a session", async () => {
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.method).toBe("POST");
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: {
                cwd: "/project",
                model: {
                  provider: "openrouter",
                  id: "openai/o3-mini",
                  name: "o3-mini",
                  reasoning: true,
                  thinkingLevels: ["off", "low", "high"],
                  input: ["text"],
                },
                thinkingLevel: "high",
                history: {
                  messages: [
                    {
                      role: "user",
                      content: "历史问题",
                      createdAt: "2026-08-29T15:18:00.000Z",
                    },
                  ],
                },
                queue: [
                  {
                    sessionId: "sess-1",
                    turnId: "turn-queued",
                    message: "排队操作",
                    mode: "queue",
                    status: "queued",
                    createdAt: "2026-08-29T15:19:00.000Z",
                    updatedAt: "2026-08-29T15:19:00.000Z",
                  },
                ],
              },
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    const session = await client.openSession({
      sessionId: "sess-1",
      projectPath: "/project",
    });

    expect(session.history?.messages[0]).toMatchObject({
      content: "历史问题",
      createdAt: "2026-08-29T15:18:00.000Z",
    });
    expect(session.queue).toEqual([
      expect.objectContaining({ turnId: "turn-queued", status: "queued" }),
    ]);
    expect(session).toMatchObject({
      selectedModel: {
        provider: "openrouter",
        id: "openai/o3-mini",
      },
      thinkingLevel: "high",
    });
  });

  it("returns the persisted live turn when reopening a running session", async () => {
    let postedCommand: any;
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: {
                cwd: "/project",
                history: { messages: [] },
                isStreaming: true,
                executionState: "running",
                attentionState: "none",
                activeTurnId: "turn-live",
                liveTurn: {
                  turnId: "turn-live",
                  prompt: "继续执行",
                  status: "running",
                  content: "已经输出",
                  thinking: "正在思考",
                  tools: [],
                },
                queue: [],
              },
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    const session = await client.openSession({
      sessionId: "sess-live",
      projectPath: "/project",
    });

    expect(session.state).toBe("running");
    expect(session.executionState).toBe("running");
    expect(session.liveTurn).toMatchObject({
      turnId: "turn-live",
      content: "已经输出",
      thinking: "正在思考",
    });

    await client.markSessionRead({
      sessionId: "sess-live",
      turnId: "turn-live",
    });
    expect(postedCommand.command).toEqual({
      type: "session.mark-read",
      sessionId: "sess-live",
      turnId: "turn-live",
    });
  });

  it("dispatches server queue snapshots to queue listeners", async () => {
    const originalWebSocket = window.WebSocket;
    class MockWebSocket {
      static instance: MockWebSocket | undefined;
      readonly OPEN = 1;
      readyState = 1;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onclose: (() => void) | null = null;

      constructor() {
        MockWebSocket.instance = this;
      }

      close() {
        this.readyState = 3;
      }

      emit(event: unknown) {
        this.onmessage?.({ data: JSON.stringify(event) } as MessageEvent);
      }
    }
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      value: MockWebSocket,
    });
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.includes("/api/auth/session")) {
        return { ok: true, status: 200, json: async () => success({}) };
      }
      if (path.includes("/api/snapshot")) {
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              serverInstanceId: "srv-queue",
              stateRevision: 0,
              eventSequence: 0,
              recentSessions: { items: [], nextCursor: null },
              settings: {},
              modelCatalog: {
                providers: [],
                providerPresets: [],
                models: [],
                availableModels: [],
              },
              runtime: { activeSessionIds: [] },
            }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    }) as unknown as typeof fetch;

    try {
      const updates: unknown[] = [];
      const client = new NetworkAgentClient("http://127.0.0.1:4173");
      client.subscribeSessionQueueUpdates?.((update) => updates.push(update));
      await client.initialize();
      MockWebSocket.instance?.emit({
        serverInstanceId: "srv-queue",
        sequence: 1,
        stateRevision: 0,
        eventId: "event-queue",
        type: "session.queue.updated",
        payload: {
          sessionId: "sess-queue",
          items: [
            {
              sessionId: "sess-queue",
              turnId: "turn-queue",
              message: "继续操作",
              mode: "queue",
              status: "queued",
              createdAt: "2026-08-31T00:00:00.000Z",
              updatedAt: "2026-08-31T00:00:00.000Z",
            },
          ],
        },
      });

      expect(updates).toEqual([
        {
          sessionId: "sess-queue",
          items: [expect.objectContaining({ turnId: "turn-queue" })],
        },
      ]);
    } finally {
      Object.defineProperty(window, "WebSocket", {
        configurable: true,
        value: originalWebSocket,
      });
    }
  });

  it("propagates native folder picker failures for the UI fallback", async () => {
    const error = new Error("native picker unavailable");
    window.nativeShell = {
      pickProjectDirectory: vi.fn().mockRejectedValue(error),
    };

    try {
      const client = new NetworkAgentClient("http://127.0.0.1:4173");

      await expect(client.pickProjectDirectory()).rejects.toThrow(error);
    } finally {
      delete window.nativeShell;
    }
  });

  it("replays buffered events after a sequence gap", async () => {
    const originalWebSocket = window.WebSocket;
    class MockWebSocket {
      static instances: MockWebSocket[] = [];
      readonly OPEN = 1;
      readyState = 1;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onclose: (() => void) | null = null;

      constructor(readonly url: string) {
        MockWebSocket.instances.push(this);
      }

      close() {
        this.readyState = 3;
        this.onclose?.();
      }

      emit(event: unknown) {
        this.onmessage?.({ data: JSON.stringify(event) } as MessageEvent);
      }
    }
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      value: MockWebSocket,
    });

    let snapshotCalls = 0;
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.includes("/api/auth/session")) {
        return { ok: true, status: 200, json: async () => success({}) };
      }
      if (path.includes("/api/snapshot")) {
        snapshotCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              serverInstanceId: "srv-1",
              stateRevision: 1,
              eventSequence: snapshotCalls === 1 ? 5 : 7,
              recentSessions: { items: [], nextCursor: null },
              settings: {},
              modelCatalog: {
                providers: [],
                providerPresets: [],
                models: [],
                availableModels: [],
              },
              runtime: { activeSessionIds: [] },
            }),
        };
      }
      if (path.includes("/api/events/recent/5")) {
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              serverInstanceId: "srv-1",
              replayable: true,
              events: [
                {
                  serverInstanceId: "srv-1",
                  sequence: 6,
                  stateRevision: 1,
                  eventId: "server-event-6",
                  type: "agent.event",
                  payload: {
                    type: "agent_start",
                    sessionId: "sess-1",
                    turnId: "turn-1",
                    eventId: "agent-start",
                  },
                },
                {
                  serverInstanceId: "srv-1",
                  sequence: 7,
                  stateRevision: 1,
                  eventId: "server-event-7",
                  type: "agent.event",
                  payload: {
                    type: "agent_end",
                    sessionId: "sess-1",
                    turnId: "turn-1",
                    eventId: "agent-end",
                  },
                },
              ],
            }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const received: AgentEvent[] = [];
      const client = new NetworkAgentClient("http://127.0.0.1:4173");
      client.subscribe((event) => received.push(event));
      await client.initialize();
      const socket = MockWebSocket.instances[0];
      socket?.emit({
        serverInstanceId: "srv-1",
        sequence: 7,
        stateRevision: 1,
        eventId: "server-event-7",
        type: "agent.event",
        payload: {
          type: "agent_end",
          sessionId: "sess-1",
          turnId: "turn-1",
          eventId: "agent-end",
        },
      });

      await vi.waitFor(() => {
        expect(received.map((event) => event.type)).toEqual([
          "agent_start",
          "agent_end",
        ]);
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4173/api/events/recent/5",
        expect.objectContaining({ method: "GET" }),
      );
    } finally {
      Object.defineProperty(window, "WebSocket", {
        configurable: true,
        value: originalWebSocket,
      });
    }
  });

  it("ignores malformed websocket events instead of dispatching untrusted data", async () => {
    const originalWebSocket = window.WebSocket;
    class MockWebSocket {
      static instances: MockWebSocket[] = [];
      readonly OPEN = 1;
      readyState = 1;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onclose: (() => void) | null = null;

      constructor() {
        MockWebSocket.instances.push(this);
      }

      close() {
        this.readyState = 3;
      }

      emit(event: unknown) {
        this.onmessage?.({ data: JSON.stringify(event) } as MessageEvent);
      }
    }
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      value: MockWebSocket,
    });

    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.includes("/api/auth/session")) {
        return { ok: true, status: 200, json: async () => success({}) };
      }
      if (path.includes("/api/snapshot")) {
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              serverInstanceId: "srv-1",
              stateRevision: 0,
              eventSequence: 0,
              recentSessions: { items: [], nextCursor: null },
              settings: {},
              modelCatalog: {
                providers: [],
                providerPresets: [],
                models: [],
                availableModels: [],
              },
              runtime: { activeSessionIds: [] },
            }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    }) as unknown as typeof fetch;

    try {
      const received: AgentEvent[] = [];
      const client = new NetworkAgentClient("http://127.0.0.1:4173");
      client.subscribe((event) => received.push(event));
      await client.initialize();
      MockWebSocket.instances[0]?.emit({ type: "agent.event", payload: {} });

      expect(received).toEqual([]);
    } finally {
      Object.defineProperty(window, "WebSocket", {
        configurable: true,
        value: originalWebSocket,
      });
    }
  });

  it("maps the UI modelId to the shared protocol id field", async () => {
    const catalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    let postedCommand: { command: Record<string, unknown> } | undefined;
    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        postedCommand = JSON.parse(String(init?.body)) as typeof postedCommand;
        return {
          ok: true,
          status: 200,
          json: async () =>
            success({
              clientCommandId: "cmd-test",
              status: "succeeded",
              stateRevision: 1,
              result: catalog,
            }),
        };
      },
    ) as unknown as typeof fetch;

    const client = new NetworkAgentClient("http://127.0.0.1:4173");
    await client.saveModel({
      providerId: "openrouter",
      modelId: "gpt-5",
      contextWindow: 128000,
      maxTokens: 4096,
      input: ["text"],
      reasoning: true,
    });

    expect(postedCommand?.command).toMatchObject({
      type: "model.save_model",
      config: { providerId: "openrouter", id: "gpt-5" },
    });
    expect(postedCommand?.command).not.toHaveProperty("config.modelId");
  });
});
