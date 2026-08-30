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
    listCredentials: vi.fn(async () => []),
    checkAuth: vi.fn(async () => true),
    refresh: vi.fn(async () => ({ errors: new Map() })),
    registerNativeProvider: vi.fn(),
    getModel: vi.fn(),
    logout: vi.fn(async () => undefined),
  };
}

describe("ModelController provider ordering", () => {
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
});
