import { describe, expect, it, vi } from "vitest";
import type {
  ServerInstanceId,
  SessionId,
  TurnId,
} from "@kiss-worker/protocol";
import { AppDatabase } from "../src/storage/database.js";
import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { CommandDispatcher } from "../src/application/command-dispatcher.js";
import { ModelCommandHandler } from "../src/application/model-command-handler.js";
import { SessionService } from "../src/application/session-service.js";
import { SessionCommandHandler } from "../src/application/session-command-handler.js";
import { CommandService } from "../src/application/command-service.js";
import { SettingsCommandHandler } from "../src/application/settings-command-handler.js";
import { SessionRegistry } from "../src/pi/session-registry.js";

function createCommandService(
  database: AppDatabase,
  sessionService: SessionService,
  broadcaster: EventBroadcaster,
  modelController?: any,
): CommandService {
  return new CommandService(
    database,
    new CommandDispatcher(
      new SessionCommandHandler(sessionService),
      new SettingsCommandHandler(database, sessionService, broadcaster),
      new ModelCommandHandler(modelController, broadcaster),
    ),
    broadcaster,
  );
}

describe("command service idempotency and receipts", () => {
  it("routes provider ordering through the model controller", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const orderedCatalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    const modelController = {
      setProviderOrder: vi.fn(async (providerIds: string[]) => {
        expect(providerIds).toEqual(["ollama", "openrouter"]);
        return orderedCatalog;
      }),
    };
    const registry = new SessionRegistry(
      { create: async () => ({}) } as any,
      () => {},
    );
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
      modelController as any,
    );

    const receipt = await commandService.execute({
      clientCommandId: "cmd-provider-order",
      command: {
        type: "model.provider.set_order",
        providerIds: ["ollama", "openrouter"],
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect(modelController.setProviderOrder).toHaveBeenCalledWith([
      "ollama",
      "openrouter",
    ]);
    await registry.dispose();
  });

  it("routes model ordering through the model controller", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const orderedCatalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    const modelController = {
      setModelOrder: vi.fn(
        async (
          providerId: string,
          mode: "manual" | "automatic",
          manual: string[],
          automatic: string[],
        ) => {
          expect(providerId).toBe("openrouter");
          expect(mode).toBe("manual");
          expect(manual).toEqual(["gpt-2", "gpt-10"]);
          expect(automatic).toEqual(["gpt-2", "gpt-10"]);
          return orderedCatalog;
        },
      ),
    };
    const registry = new SessionRegistry(
      { create: async () => ({}) } as any,
      () => {},
    );
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
      modelController as any,
    );

    const receipt = await commandService.execute({
      clientCommandId: "cmd-model-order",
      command: {
        type: "model.provider.set_model_order",
        providerId: "openrouter",
        mode: "manual",
        manual: ["gpt-2", "gpt-10"],
        automatic: ["gpt-2", "gpt-10"],
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect(modelController.setModelOrder).toHaveBeenCalledWith(
      "openrouter",
      "manual",
      ["gpt-2", "gpt-10"],
      ["gpt-2", "gpt-10"],
    );
    await registry.dispose();
  });

  it("routes model deletion through the model controller", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const deletedCatalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    const modelController = {
      deleteModel: vi.fn(async (providerId: string, modelId: string) => {
        expect(providerId).toBe("openrouter");
        expect(modelId).toBe("gpt-2");
        return deletedCatalog;
      }),
    };
    const registry = new SessionRegistry(
      { create: async () => ({}) } as any,
      () => {},
    );
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
      modelController as any,
    );

    const receipt = await commandService.execute({
      clientCommandId: "cmd-model-delete",
      command: {
        type: "model.delete_model",
        providerId: "openrouter",
        modelId: "gpt-2",
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect(modelController.deleteModel).toHaveBeenCalledWith(
      "openrouter",
      "gpt-2",
    );
    await registry.dispose();
  });

  it("routes built-in provider deletion through the model controller", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const deletedCatalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    };
    const modelController = {
      deleteBuiltinProvider: vi.fn(async (providerId: string) => {
        expect(providerId).toBe("openrouter");
        return deletedCatalog;
      }),
    };
    const registry = new SessionRegistry(
      { create: async () => ({}) } as any,
      () => {},
    );
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
      modelController as any,
    );

    const receipt = await commandService.execute({
      clientCommandId: "cmd-builtin-provider-delete",
      command: {
        type: "model.provider.delete_builtin",
        providerId: "openrouter",
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect(modelController.deleteBuiltinProvider).toHaveBeenCalledWith(
      "openrouter",
    );
    await registry.dispose();
  });

  it("returns an API key without persisting it in the command receipt", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const modelController = {
      getProviderApiKey: vi.fn(async (providerId: string) => {
        expect(providerId).toBe("custom");
        return "current-api-key";
      }),
    };
    const registry = new SessionRegistry(
      { create: async () => ({}) } as any,
      () => {},
    );
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
      modelController as any,
    );

    const receipt = await commandService.execute({
      clientCommandId: "cmd-provider-api-key",
      command: {
        type: "model.provider.get_api_key",
        providerId: "custom",
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect((receipt as any).result).toBe("current-api-key");
    expect(db.getCommandReceipt("cmd-provider-api-key")?.resultJson).toBeNull();
    await registry.dispose();
  });

  it("returns only the API key length for masked credential display", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const modelController = {
      getProviderApiKeyLength: vi.fn(async (providerId: string) => {
        expect(providerId).toBe("custom");
        return 15;
      }),
    };
    const registry = new SessionRegistry(
      { create: async () => ({}) } as any,
      () => {},
    );
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
      modelController as any,
    );

    const receipt = await commandService.execute({
      clientCommandId: "cmd-provider-api-key-length",
      command: {
        type: "model.provider.get_api_key_length",
        providerId: "custom",
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect((receipt as any).result).toBe(15);
    expect(
      db.getCommandReceipt("cmd-provider-api-key-length")?.resultJson,
    ).toBe("15");
    await registry.dispose();
  });

  it("routes a runtime model update through the managed session", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const setModel = async (provider: string, model: string) => {
      selectedModel = { provider, model };
    };
    let selectedModel: { provider: string; model: string } | undefined;
    const mockFactory = {
      create: async (input: any) => ({
        session: {
          sessionId: input.sessionId,
          sessionFile: "/tmp/session.jsonl",
          bindExtensions: async () => {},
          subscribe: () => () => {},
          setModel,
          getHistory: () => ({ messages: [] }),
          getSelectedModel: () => selectedModel,
          getThinkingLevel: () => null,
          prompt: async () => {},
          abort: async () => {},
        },
        dispose: async () => {},
      }),
    };
    const registry = new SessionRegistry(mockFactory as any, () => {});
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
    );

    const createReceipt = await commandService.execute({
      clientCommandId: "cmd-model-session",
      command: {
        type: "session.create",
        sessionId: "model-session-123" as SessionId,
        title: "Model switch",
        cwd: "/tmp/project",
      },
    });
    expect(createReceipt.status).toBe("succeeded");

    const updateReceipt = await commandService.execute({
      clientCommandId: "cmd-model-update",
      command: {
        type: "session.runtime.update",
        sessionId: "model-session-123" as SessionId,
        provider: "ollama-cloud",
        model: "nemotron-3-nano:30b",
      },
    });

    expect(updateReceipt.status).toBe("succeeded");
    expect(selectedModel).toEqual({
      provider: "ollama-cloud",
      model: "nemotron-3-nano:30b",
    });
    await registry.dispose();
  });

  it("claims and executes command, returning idempotent receipts for duplicate IDs", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const mockFactory = {
      create: async (input: any) => ({
        session: {
          sessionId: input.sessionId,
          sessionFile: "/tmp/session.jsonl",
          bindExtensions: async () => {},
          subscribe: () => () => {},
          getHistory: () => ({ messages: [] }),
          getSelectedModel: () => null,
          getThinkingLevel: () => null,
          prompt: async () => {},
          abort: async () => {},
        },
        dispose: async () => {},
      }),
    };
    const registry = new SessionRegistry(mockFactory as any, () => {});
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
    );

    // First call
    const receipt1 = await commandService.execute({
      clientCommandId: "cmd-123",
      command: {
        type: "session.create",
        title: "Test Task",
        cwd: "/tmp/project",
      },
    });

    expect(receipt1.status).toBe("succeeded");
    expect(receipt1.clientCommandId).toBe("cmd-123");
    const sessionId = (receipt1 as any).result.id;
    expect(sessionId).toBeDefined();

    // Duplicate call with same payload
    const receipt2 = await commandService.execute({
      clientCommandId: "cmd-123",
      command: {
        type: "session.create",
        title: "Test Task",
        cwd: "/tmp/project",
      },
    });

    expect(receipt2.status).toBe("succeeded");
    expect((receipt2 as any).result.id).toBe(sessionId);

    // Call with same commandId but differing payload -> conflict
    const receipt3 = await commandService.execute({
      clientCommandId: "cmd-123",
      command: {
        type: "session.create",
        title: "Different Task",
        cwd: "/tmp/project",
      },
    });

    expect(receipt3.status).toBe("failed");
    expect((receipt3 as any).error.code).toBe("CONFLICT");
  });

  it("creates session with explicit sessionId and allows opening already active session", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    const mockFactory = {
      create: async (input: any) => ({
        session: {
          sessionId: input.sessionId,
          sessionFile: "/tmp/session.jsonl",
          bindExtensions: async () => {},
          subscribe: () => () => {},
          getHistory: () => ({ messages: [] }),
          getSelectedModel: () => null,
          getThinkingLevel: () => null,
          prompt: async () => {},
          abort: async () => {},
        },
        dispose: async () => {},
      }),
    };
    const registry = new SessionRegistry(mockFactory as any, () => {});
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
    );

    const createReceipt = await commandService.execute({
      clientCommandId: "cmd-create-custom-id",
      command: {
        type: "session.create",
        sessionId: "custom-session-123" as SessionId,
        title: "Explicit Session",
        cwd: "/tmp/project",
      },
    });

    expect(createReceipt.status).toBe("succeeded");
    expect((createReceipt as any).result.id).toBe("custom-session-123");

    // Open the same session that is already active in registry
    const openReceipt = await commandService.execute({
      clientCommandId: "cmd-open-custom-id",
      command: {
        type: "session.open",
        sessionId: "custom-session-123" as SessionId,
        cwd: "/tmp/project",
      },
    });

    expect(openReceipt.status).toBe("succeeded");
    expect((openReceipt as any).result.id).toBe("custom-session-123");
  });

  it("applies tool settings to active sessions immediately", async () => {
    const db = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster("test-server" as ServerInstanceId);
    let activeToolNames = ["read", "bash", "edit", "write"];
    const mockFactory = {
      create: async (input: any) => ({
        session: {
          sessionId: input.sessionId,
          sessionFile: "/tmp/session.jsonl",
          bindExtensions: async () => {},
          setBuiltinTools: (toolNames: readonly string[]) => {
            activeToolNames = [...toolNames];
          },
          subscribe: () => () => {},
          getHistory: () => ({ messages: [] }),
          getSelectedModel: () => null,
          getThinkingLevel: () => null,
          prompt: async () => {},
          abort: async () => {},
        },
        dispose: async () => {},
      }),
    };
    const registry = new SessionRegistry(mockFactory as any, () => {});
    const sessionService = new SessionService(db, registry, broadcaster);
    const commandService = createCommandService(
      db,
      sessionService,
      broadcaster,
    );

    const createReceipt = await commandService.execute({
      clientCommandId: "cmd-tool-session",
      command: {
        type: "session.create",
        sessionId: "tool-session-123" as SessionId,
        title: "Tool Settings",
        cwd: "/tmp/project",
      },
    });

    expect(createReceipt.status).toBe("succeeded");

    const settingsReceipt = await commandService.execute({
      clientCommandId: "cmd-tool-settings",
      command: {
        type: "settings.update",
        settings: {
          "pi-tool-read": true,
          "pi-tool-bash": false,
          "pi-tool-edit": false,
          "pi-tool-write": false,
          "pi-tool-grep": true,
        },
      },
    });

    expect(settingsReceipt.status).toBe("succeeded");
    expect(activeToolNames).toEqual(["read", "grep"]);
    await registry.dispose();
  });
});
