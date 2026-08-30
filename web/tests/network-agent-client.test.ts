import { describe, expect, it, vi, beforeEach } from "vitest";
import { NetworkAgentClient } from "../src/client/network-client";

describe("NetworkAgentClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("initializes, loads snapshot, and issues commands", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async (url: string, init?: RequestInit) => {
        const urlStr = url.toString();
        if (urlStr.includes("/api/auth/session")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ authenticated: true }),
          };
        }
        if (urlStr.includes("/api/snapshot")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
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
            json: async () => ({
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
            json: async () => ({ suggestedFolder: "/suggested/path" }),
          };
        }
        if (urlStr.includes("/api/commands") && init?.method === "POST") {
          const body = JSON.parse(init.body as string);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              clientCommandId: body.clientCommandId,
              state: "succeeded",
              acceptedRevision: 2,
              result: { ok: true },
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
      client.prompt({ sessionId: "sess-1", message: "hi" }),
    ).resolves.toBeUndefined();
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
          return { ok: true, status: 200, json: async () => catalog };
        }
        postedCommand = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 200,
          json: async () => ({ state: "succeeded", result: catalog }),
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
          json: async () => ({ state: "succeeded", result: catalog }),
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
          json: async () => ({ state: "succeeded", result: catalog }),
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
          json: async () => ({ state: "succeeded", result: catalog }),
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
          json: async () => ({ state: "succeeded", result: catalog }),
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
          json: async () => ({
            state: "succeeded",
            result: {
              cwd: "/project",
              history: {
                messages: [
                  {
                    role: "user",
                    content: "历史问题",
                    createdAt: "2026-08-29T15:18:00.000Z",
                  },
                ],
              },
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
});
