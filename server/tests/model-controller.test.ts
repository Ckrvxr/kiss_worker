import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ModelController } from "../src/pi/model-controller.js";

function providerModel(id: string) {
  return {
    id,
    name: id,
    api: "openai-completions",
    reasoning: false,
    input: ["text"],
    contextWindow: 128_000,
    maxTokens: 16_384,
  };
}

function createRuntime() {
  const models = new Map<string, any[]>([
    ["openrouter", [providerModel("openrouter-first")]],
    ["ollama", [providerModel("ollama-first")]],
  ]);
  const providers = [
    {
      id: "openrouter",
      name: "OpenRouter",
      auth: { apiKey: true, oauth: false },
    },
    {
      id: "ollama",
      name: "Ollama",
      auth: { apiKey: true, oauth: false },
    },
  ];

  return {
    models,
    getProviders: () => providers,
    getProvider: (providerId: string) =>
      providers.find((provider) => provider.id === providerId),
    getModels: (providerId: string) => models.get(providerId) ?? [],
    listCredentials: vi.fn(
      async (): Promise<Array<{ providerId: string; type: string }>> => [],
    ),
    checkAuth: vi.fn(async () => true),
    refresh: vi.fn(async () => ({ errors: new Map() })),
    registerNativeProvider: vi.fn(),
    getModel: vi.fn(),
    logout: vi.fn(async () => undefined),
    getAuth: vi.fn(
      async (): Promise<
        { auth: { headers: Record<string, string> } } | undefined
      > => undefined,
    ),
  };
}

function createCustomRuntime() {
  const models = new Map<string, any[]>([["custom", []]]);
  const providers = [
    {
      id: "custom",
      name: "Custom provider",
      auth: { apiKey: true, oauth: false },
    },
  ];

  return {
    models,
    getProviders: () => providers,
    getProvider: (providerId: string) =>
      providers.find((provider) => provider.id === providerId),
    getModels: (providerId: string) => models.get(providerId) ?? [],
    listCredentials: vi.fn(async () => []),
    checkAuth: vi.fn(async () => true),
    refresh: vi.fn(async () => ({ errors: new Map() })),
    registerNativeProvider: vi.fn(),
    unregisterProvider: vi.fn((providerId: string) => {
      const index = providers.findIndex(
        (provider) => provider.id === providerId,
      );
      if (index >= 0) providers.splice(index, 1);
      models.delete(providerId);
    }),
    getModel: vi.fn(),
    logout: vi.fn(async () => undefined),
    getAuth: vi.fn(async (providerId: string) =>
      providerId === "custom"
        ? { auth: { headers: { Authorization: "Bearer custom-secret" } } }
        : undefined,
    ),
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ModelController provider ordering", () => {
  it("removes the provider prefix from built-in OpenRouter model names", async () => {
    const runtime = createRuntime();
    runtime.models.set("openrouter", [
      {
        ...providerModel("gpt-5.6-luna"),
        name: "OpenAI: GPT-5.6 Luna",
      },
    ]);
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();

    const catalog = await controller.addBuiltinProvider("openrouter");

    expect(catalog.models[0]?.name).toBe("GPT-5.6 Luna");
  });

  it("enriches custom provider models from OpenRouter without forwarding credentials", async () => {
    const runtime = createCustomRuntime();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            null,
            { id: "gpt-5.6-luna" },
            { id: "local-only", max_tokens: 1000, reasoning: false },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              id: "openai/gpt-5.6-luna",
              name: "OpenAI: GPT-5.6 Luna",
              context_length: 1_050_000,
              top_provider: { max_completion_tokens: 128_000 },
              architecture: { input_modalities: ["text", "image"] },
              reasoning: {
                default_effort: "medium",
                supported_efforts: ["medium", "none"],
              },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-custom-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();

    const catalog = await controller.saveCustomProvider({
      providerId: "custom",
      name: "Custom provider",
      baseUrl: "https://custom.example.com/v1",
      modelsUrl: "https://custom.example.com/v1/models",
      apiFormat: "openai-completions",
    });

    const enriched = catalog.models.find(
      (model) => model.id === "gpt-5.6-luna",
    );
    const fallback = catalog.models.find((model) => model.id === "local-only");
    expect(enriched).toMatchObject({
      name: "GPT-5.6 Luna",
      contextWindow: 262_144,
      maxTokens: 128_000,
      input: ["text", "image"],
      reasoning: true,
      thinkingLevels: ["off", "medium"],
      defaultThinking: "medium",
    });
    expect(fallback).toMatchObject({
      contextWindow: 262_144,
      maxTokens: 65_536,
      reasoning: true,
      thinkingLevels: ["off", "max"],
      defaultThinking: "max",
    });
    const persistedModels = JSON.parse(
      await readFile(path.join(agentDir, "models.json"), "utf8"),
    );
    expect(
      persistedModels.providers.custom.models.find(
        (model: { id: string }) => model.id === "gpt-5.6-luna",
      ).thinkingLevelMap,
    ).toEqual({ medium: "medium" });
    expect(
      persistedModels.providers.custom.models.find(
        (model: { id: string }) => model.id === "local-only",
      ).thinkingLevelMap,
    ).toEqual({ max: "max" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://custom.example.com/v1/models",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      "https://openrouter.ai/api/v1/models",
    );
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      headers: { Accept: "application/json" },
    });
    expect(fetchMock.mock.calls[1]?.[1]).not.toHaveProperty(
      "headers.Authorization",
    );

    vi.unstubAllGlobals();
  });

  it("reads the current API key from resolved runtime auth on demand", async () => {
    const runtime = createRuntime();
    runtime.listCredentials = vi.fn(async () => [
      { providerId: "openrouter", type: "api_key" },
    ]);
    runtime.getAuth = vi.fn(async () => ({
      auth: { headers: { Authorization: "Bearer current-api-key" } },
    }));
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();

    await expect(controller.getProviderApiKey("openrouter")).resolves.toBe(
      "current-api-key",
    );
    await expect(
      controller.getProviderApiKeyLength("openrouter"),
    ).resolves.toBe(15);
    await expect(controller.catalog()).resolves.not.toHaveProperty("apiKey");
  });

  it("persists provider order and uses it for catalogs and default model order", async () => {
    const runtime = createRuntime();
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();

    await controller.addBuiltinProvider("openrouter");
    await controller.addBuiltinProvider("ollama");
    const reordered = await controller.setProviderOrder([
      "ollama",
      "openrouter",
    ]);

    expect(reordered.providers.map((provider) => provider.id)).toEqual([
      "ollama",
      "openrouter",
    ]);
    expect(reordered.availableModels.map((model) => model.id)).toEqual([
      "ollama-first",
      "openrouter-first",
    ]);

    const restarted = new ModelController(runtime, agentDir);
    await restarted.initialize();
    const restored = await restarted.catalog();
    expect(restored.providers.map((provider) => provider.id)).toEqual([
      "ollama",
      "openrouter",
    ]);
  });

  it("keeps manual and automatic model orders separate across restarts", async () => {
    const runtime = createRuntime();
    runtime.models.set("openrouter", [
      { ...providerModel("gpt-10"), name: "GPT 10" },
      { ...providerModel("gpt-2"), name: "GPT 2" },
      { ...providerModel("alpha"), name: "Alpha" },
    ]);
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();
    await controller.addBuiltinProvider("openrouter");

    const manual = ["gpt-10", "alpha", "gpt-2"];
    const automatic = ["alpha", "gpt-2", "gpt-10"];
    const manualCatalog = await controller.setModelOrder(
      "openrouter",
      "manual",
      manual,
      automatic,
    );
    expect(manualCatalog.models.map((model) => model.id)).toEqual(manual);
    expect(manualCatalog.modelOrderByProvider?.openrouter).toEqual({
      mode: "manual",
      manual,
      automatic,
    });

    const automaticCatalog = await controller.setModelOrder(
      "openrouter",
      "automatic",
      manual,
      automatic,
    );
    expect(automaticCatalog.models.map((model) => model.id)).toEqual(automatic);

    const restarted = new ModelController(runtime, agentDir);
    await restarted.initialize();
    const restored = await restarted.catalog();
    expect(restored.modelOrderByProvider?.openrouter).toEqual({
      mode: "automatic",
      manual,
      automatic,
    });
    expect(restored.models.map((model) => model.id)).toEqual(automatic);
  });

  it("reports available models separately from total persisted model records", async () => {
    const runtime = createRuntime();
    runtime.models.set("openrouter", [
      providerModel("openrouter-first"),
      providerModel("openrouter-second"),
    ]);
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();
    await controller.addBuiltinProvider("openrouter");

    runtime.models.set("openrouter", [providerModel("openrouter-first")]);
    const catalog = await controller.refresh("openrouter");
    const provider = catalog.providers.find(
      (candidate) => candidate.id === "openrouter",
    );

    expect(provider).toMatchObject({
      modelCount: 2,
      availableModelCount: 1,
      enabledModelCount: 1,
    });
  });

  it("deletes a model from management and keeps refresh from restoring it", async () => {
    const runtime = createRuntime();
    runtime.models.set("openrouter", [
      providerModel("openrouter-first"),
      providerModel("openrouter-second"),
    ]);
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();
    await controller.addBuiltinProvider("openrouter");

    const deleted = await controller.deleteModel(
      "openrouter",
      "openrouter-first",
    );
    expect(
      deleted.models.some((model) => model.id === "openrouter-first"),
    ).toBe(false);
    expect(deleted.modelOrderByProvider?.openrouter?.manual).not.toContain(
      "openrouter-first",
    );
    expect(deleted.modelOrderByProvider?.openrouter?.automatic).not.toContain(
      "openrouter-first",
    );

    const refreshed = await controller.refresh("openrouter");
    expect(
      refreshed.models.some((model) => model.id === "openrouter-first"),
    ).toBe(false);
  });

  it("removes an added built-in provider while keeping it available for re-adding", async () => {
    const runtime = createRuntime();
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-model-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();
    await controller.addBuiltinProvider("openrouter");

    const removed = await controller.deleteBuiltinProvider("openrouter");

    expect(removed.providers).toHaveLength(0);
    expect(removed.providerPresets).toEqual([
      {
        id: "openrouter",
        name: "OpenRouter",
        auth: { apiKey: true, oauth: false },
      },
      {
        id: "ollama",
        name: "Ollama",
        auth: { apiKey: true, oauth: false },
      },
    ]);
    expect(runtime.logout).toHaveBeenCalledWith("openrouter");

    const restored = await controller.addBuiltinProvider("openrouter");
    expect(restored.providers.map((provider) => provider.id)).toEqual([
      "openrouter",
    ]);
  });

  it("fully removes a custom provider instead of exposing it as a preset", async () => {
    const runtime = createCustomRuntime();
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-custom-delete-"),
    );
    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();

    await controller.saveCustomProvider({
      providerId: "custom",
      name: "Codex",
      baseUrl: "https://custom.example.com/v1",
      modelsUrl: "https://custom.example.com/v1/models",
      apiFormat: "openai-completions",
    });

    const removed = await controller.deleteCustomProvider("custom");

    expect(removed.providers.some((provider) => provider.id === "custom")).toBe(
      false,
    );
    expect(
      removed.providerPresets.some((preset) => preset.id === "custom"),
    ).toBe(false);
    expect(runtime.logout).toHaveBeenCalledWith("custom");
    expect(runtime.unregisterProvider).toHaveBeenCalledWith("custom");

    const state = JSON.parse(
      await readFile(path.join(agentDir, "kiss-model-access.json"), "utf8"),
    );
    const modelsConfig = JSON.parse(
      await readFile(path.join(agentDir, "models.json"), "utf8"),
    );
    expect(state.providers.custom).toBeUndefined();
    expect(
      Object.values(
        state.models as Record<string, { providerId?: string }>,
      ).some((model) => model.providerId === "custom"),
    ).toBe(false);
    expect(state.modelOrderByProvider).not.toHaveProperty("custom");
    expect(modelsConfig.providers.custom).toBeUndefined();
  });

  it("cleans orphaned custom provider data left by a previous deletion", async () => {
    const runtime = createCustomRuntime();
    const agentDir = await mkdtemp(
      path.join(os.tmpdir(), "kiss-worker-custom-orphan-"),
    );
    await writeFile(
      path.join(agentDir, "kiss-model-access.json"),
      JSON.stringify({
        version: 1,
        providers: {},
        models: {
          "custom\u0000local-only": {
            providerId: "custom",
            id: "local-only",
          },
        },
        providerOrder: ["custom"],
        modelOrderByProvider: {
          custom: {
            mode: "manual",
            manual: ["local-only"],
            automatic: ["local-only"],
          },
        },
      }),
    );
    await writeFile(
      path.join(agentDir, "models.json"),
      JSON.stringify({
        providers: {
          custom: {
            name: "Codex",
            baseUrl: "https://custom.example.com/v1",
            api: "openai-completions",
            models: [],
          },
        },
      }),
    );

    const controller = new ModelController(runtime, agentDir);
    await controller.initialize();
    const catalog = await controller.catalog();

    expect(catalog.providers.some((provider) => provider.id === "custom")).toBe(
      false,
    );
    expect(
      catalog.providerPresets.some((preset) => preset.id === "custom"),
    ).toBe(false);
    expect(runtime.logout).toHaveBeenCalledWith("custom");
    expect(runtime.unregisterProvider).toHaveBeenCalledWith("custom");

    const state = JSON.parse(
      await readFile(path.join(agentDir, "kiss-model-access.json"), "utf8"),
    );
    const modelsConfig = JSON.parse(
      await readFile(path.join(agentDir, "models.json"), "utf8"),
    );
    expect(state.models).toEqual({});
    expect(state.providerOrder).toEqual([]);
    expect(state.modelOrderByProvider).toEqual({});
    expect(modelsConfig.providers).toEqual({});
  });
});
