import { mkdtemp } from "node:fs/promises";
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

describe("ModelController provider ordering", () => {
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
});
