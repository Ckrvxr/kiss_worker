import { createEvent, fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import type {
  AgentClient,
  AgentModel,
  AgentModelCatalog,
  AgentProvider,
} from "../src/client/agent-contract";
import { SettingsView } from "../src/ui/features/settings/SettingsView";
import { createExplicitTestBridge } from "./support/test-agent-client";

function createProvider(
  id: string,
  name: string,
  availableModelCount: number,
  enabledModelCount: number,
  enabled = true,
): AgentProvider {
  return {
    id,
    name,
    alias: "",
    isBuiltin: true,
    enabled,
    auth: { apiKey: true, oauth: true },
    status: enabled ? "ready" : "disabled",
    credentialType: enabled ? "api_key" : null,
    modelCount: availableModelCount,
    availableModelCount,
    enabledModelCount,
  };
}

function createModel(
  providerId: string,
  id: string,
  enabled = true,
): AgentModel {
  return {
    providerId,
    id,
    name: id,
    alias: "",
    api: "openai-completions",
    reasoning: false,
    thinkingLevels: [],
    defaultThinking: "off",
    input: ["text"],
    contextWindow: 128_000,
    maxTokens: 16_384,
    enabled,
    unavailable: false,
    source: "builtin",
  };
}

const providerCatalog: AgentModelCatalog = {
  providers: [
    createProvider("openrouter", "OpenRouter", 2, 1),
    createProvider("ollama", "Ollama", 1, 1),
  ],
  providerPresets: [],
  models: [
    createModel("openrouter", "openrouter-first"),
    createModel("openrouter", "openrouter-second", false),
    createModel("ollama", "ollama-first"),
  ],
  availableModels: [
    createModel("openrouter", "openrouter-first"),
    createModel("ollama", "ollama-first"),
  ],
};

const customProvider: AgentProvider = {
  ...createProvider("custom", "Custom provider", 1, 1),
  isBuiltin: false,
  auth: { apiKey: true, oauth: false },
  config: {
    baseUrl: "https://custom.example.com/v1",
    modelsUrl: "https://custom.example.com/v1/models",
    apiFormat: "openai-completions",
    authHeaderName: "Authorization",
  },
};

const customProviderCatalog: AgentModelCatalog = {
  ...providerCatalog,
  providers: [customProvider],
  models: [createModel("custom", "custom-model")],
  availableModels: [createModel("custom", "custom-model")],
};

const sortableProviderCatalog: AgentModelCatalog = {
  ...providerCatalog,
  providers: [createProvider("openrouter", "OpenRouter", 3, 3)],
  models: [
    { ...createModel("openrouter", "gpt-10"), name: "GPT 10" },
    { ...createModel("openrouter", "gpt-2"), name: "GPT 2" },
    { ...createModel("openrouter", "alpha"), name: "Alpha" },
  ],
  availableModels: [
    { ...createModel("openrouter", "gpt-10"), name: "GPT 10" },
    { ...createModel("openrouter", "gpt-2"), name: "GPT 2" },
    { ...createModel("openrouter", "alpha"), name: "Alpha" },
  ],
  modelOrderByProvider: {
    openrouter: {
      mode: "manual",
      manual: ["gpt-10", "gpt-2", "alpha"],
      automatic: ["alpha", "gpt-2", "gpt-10"],
    },
  },
};

const emptyCatalog: AgentModelCatalog = {
  providers: [],
  providerPresets: [
    {
      id: "anthropic",
      name: "Anthropic",
      auth: { apiKey: true, oauth: true },
    },
  ],
  models: [],
  availableModels: [],
};

function renderSettings(bridge: ReturnType<typeof createExplicitTestBridge>) {
  render(() => (
    <SettingsView
      agentBridge={bridge}
      entryId="oauth-api"
      onEntrySelect={vi.fn()}
    />
  ));
}

describe("ModelAccessPanel", () => {
  it("renders a single ordered list with collapsed provider cards and a bottom add item", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);

    renderSettings(bridge);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );

    const cards = [
      ...document.querySelectorAll(".model-access__provider-card"),
    ];
    expect(cards.map((card) => card.getAttribute("data-provider-id"))).toEqual([
      "openrouter",
      "ollama",
    ]);
    expect(cards[0]?.getAttribute("draggable")).toBeNull();
    expect(
      cards[0]
        ?.querySelector(".model-access__drag-handle")
        ?.getAttribute("draggable"),
    ).toBe("true");
    expect(
      cards[0]?.querySelector(
        '.model-access__drag-handle [data-icon="grip-vertical"]',
      ),
    ).toBeTruthy();
    expect(
      cards[0]?.querySelector(
        ".model-access__drag-handle.model-access__icon-tile",
      ),
    ).toBeTruthy();
    expect(cards[0]?.textContent).not.toContain("⠿");
    expect(cards[0]?.querySelector("[aria-expanded='false']")).toBeTruthy();
    expect(cards[0]?.querySelector('[data-icon="chevron-down"]')).toBeTruthy();
    expect(screen.queryByLabelText("OpenRouter API Key")).toBeNull();
    expect(screen.queryByPlaceholderText("搜索 Pi 供应商")).toBeNull();
    expect(screen.queryByRole("button", { name: "上移 Ollama" })).toBeNull();
    expect(screen.queryByRole("button", { name: "下移 Ollama" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "拖动 Ollama 调整优先级" }),
    ).toBeTruthy();
    expect(screen.getByText("1/2 个模型可用")).toBeTruthy();
    expect(
      document.querySelector(".model-access__add-card")?.parentElement
        ?.lastElementChild,
    ).toBe(document.querySelector(".model-access__add-card"));
    expect(
      document.querySelector('.model-access__add-card-icon [data-icon="plus"]'),
    ).toBeTruthy();
    expect(
      document.querySelector(
        ".model-access__add-card-icon.model-access__icon-tile",
      ),
    ).toBeTruthy();
    expect(
      document.querySelector(".model-access__add-card-icon")?.textContent,
    ).not.toContain("＋");
  });

  it("expands a provider in place and keeps provider and model toggles in its detail", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);
    bridge.setProviderEnabled = vi.fn(async () => providerCatalog);
    bridge.setModelEnabled = vi.fn(async () => providerCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );

    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );
    const expandedCard = document.querySelector(
      '[data-provider-id="openrouter"]',
    );
    expect(
      expandedCard?.querySelector('[data-icon="chevron-up"]'),
    ).toBeTruthy();
    const providerSummary = expandedCard?.querySelector(
      ".model-access__provider-summary",
    );
    expect(providerSummary).toBeTruthy();
    expect(
      providerSummary?.querySelectorAll(".model-access__provider-summary-item"),
    ).toHaveLength(2);
    expect(providerSummary?.textContent).toContain("内置供应商");
    expect(providerSummary?.textContent).toContain("可用模型数量");
    expect(providerSummary?.textContent).toContain("2 个");
    expect(
      expandedCard?.querySelector(".model-access__detail-eyebrow"),
    ).toBeNull();
    expect(expandedCard?.querySelector('[data-icon="search"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "编辑配置" })).toBeTruthy();
    expect(screen.getAllByText("openrouter-first").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "刷新此供应商" })).toBeNull();
    expect(screen.queryByRole("button", { name: "移除凭据" })).toBeNull();

    await fireEvent.click(screen.getByLabelText("启用 OpenRouter"));
    expect(bridge.setProviderEnabled).toHaveBeenCalledWith({
      providerId: "openrouter",
      enabled: false,
    });
    await fireEvent.click(screen.getByLabelText("启用 openrouter-first"));
    expect(bridge.setModelEnabled).toHaveBeenCalledWith({
      providerId: "openrouter",
      modelId: "openrouter-first",
      enabled: false,
    });
  });

  it("shows the custom provider refresh action and metadata warning", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi
      .fn()
      .mockResolvedValueOnce(customProviderCatalog)
      .mockResolvedValueOnce(customProviderCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 Custom provider" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 Custom provider" }),
    );

    expect(screen.getByRole("button", { name: "刷新此供应商" })).toBeTruthy();
    expect(screen.getByText(/OpenRouter/)).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "刷新此供应商" }));
    await waitFor(() =>
      expect(bridge.getModelCatalog).toHaveBeenLastCalledWith("custom"),
    );
  });

  it("switches between independent model orders and keeps manual dragging available", async () => {
    const bridge = createExplicitTestBridge();
    type SetModelOrderInput = Parameters<
      NonNullable<AgentClient["setModelOrder"]>
    >[0];
    bridge.getModelCatalog = vi.fn(async () => sortableProviderCatalog);
    bridge.setModelOrder = vi.fn(async (input: SetModelOrderInput) => ({
      ...sortableProviderCatalog,
      models:
        input.mode === "automatic"
          ? input.automatic.map((id) =>
              sortableProviderCatalog.models.find((model) => model.id === id)!,
            )
          : input.manual.map((id) =>
              sortableProviderCatalog.models.find((model) => model.id === id)!,
            ),
      modelOrderByProvider: {
        openrouter: input,
      },
    }));

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    const getModelIds = () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-provider-id="openrouter"] .model-access__model-row',
        ),
      ].map((row) => row.dataset.modelId);
    const sortSelect = screen.getByLabelText("模型排序");
    expect((sortSelect as HTMLSelectElement).value).toBe("manual");
    expect(getModelIds()).toEqual(["gpt-10", "gpt-2", "alpha"]);
    expect(
      screen.queryByText("3 个已知模型 · 默认只显示已启用模型"),
    ).toBeNull();

    await fireEvent.change(sortSelect, { target: { value: "automatic" } });
    await waitFor(() =>
      expect(bridge.setModelOrder).toHaveBeenCalledWith({
        providerId: "openrouter",
        mode: "automatic",
        manual: ["gpt-10", "gpt-2", "alpha"],
        automatic: ["alpha", "gpt-2", "gpt-10"],
      }),
    );
    expect(getModelIds()).toEqual(["alpha", "gpt-2", "gpt-10"]);
    expect(
      document.querySelector(
        '[data-provider-id="openrouter"] .model-access__model-drag-handle',
      ),
    ).toBeNull();

    await fireEvent.change(sortSelect, { target: { value: "manual" } });
    await waitFor(() =>
      expect(getModelIds()).toEqual(["gpt-10", "gpt-2", "alpha"]),
    );
    expect(
      document.querySelector(
        '[data-provider-id="openrouter"] .model-access__model-drag-handle',
      ),
    ).toBeTruthy();
  });

  it("hides model ids and the normal connected badge from model rows", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => sortableProviderCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    const firstRow = document.querySelector<HTMLElement>(
      '[data-provider-id="openrouter"] [data-model-id="gpt-10"]',
    );
    expect(
      firstRow?.querySelector(".model-access__model-copy > small"),
    ).toBeNull();
    expect(
      firstRow?.querySelector(".model-access__badges .is-warning"),
    ).toBeNull();
    expect(screen.queryByText("已接入")).toBeNull();
    expect(firstRow?.firstElementChild).toBe(
      firstRow?.querySelector(".settings-toggle--model"),
    );
    expect(
      firstRow?.querySelector(".model-access__model-actions")?.children,
    ).toHaveLength(2);
  });

  it("places the model toggle at the left and deletes a model beside edit", async () => {
    const bridge = createExplicitTestBridge();
    const remainingCatalog: AgentModelCatalog = {
      ...sortableProviderCatalog,
      providers: [createProvider("openrouter", "OpenRouter", 2, 2)],
      models: sortableProviderCatalog.models.slice(1),
      availableModels: sortableProviderCatalog.availableModels.slice(1),
      modelOrderByProvider: {
        openrouter: {
          mode: "manual",
          manual: ["gpt-2", "alpha"],
          automatic: ["alpha", "gpt-2"],
        },
      },
    };
    bridge.getModelCatalog = vi.fn(async () => sortableProviderCatalog);
    bridge.deleteModel = vi.fn(async () => remainingCatalog);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    const firstRow = document.querySelector<HTMLElement>(
      '[data-provider-id="openrouter"] [data-model-id="gpt-10"]',
    );
    const toggle = firstRow?.querySelector(".settings-toggle--model");
    const deleteButton = screen.getByRole("button", {
      name: "删除 GPT 10",
    });
    const editButton = screen.getByRole("button", {
      name: "编辑 GPT 10",
    });
    expect(firstRow?.firstElementChild).toBe(toggle);
    expect(deleteButton.nextElementSibling).toBe(editButton);

    await fireEvent.click(deleteButton);
    await waitFor(() =>
      expect(bridge.deleteModel).toHaveBeenCalledWith({
        providerId: "openrouter",
        modelId: "gpt-10",
      }),
    );
    expect(
      document.querySelector(
        '[data-provider-id="openrouter"] [data-model-id="gpt-10"]',
      ),
    ).toBeNull();
    expect(confirm).toHaveBeenCalledWith("确定删除模型“GPT 10”吗？");
    confirm.mockRestore();
  });

  it("reorders models immediately during drag and persists the drop position", async () => {
    const bridge = createExplicitTestBridge();
    type SetModelOrderInput = Parameters<
      NonNullable<AgentClient["setModelOrder"]>
    >[0];
    bridge.getModelCatalog = vi.fn(async () => sortableProviderCatalog);
    bridge.setModelOrder = vi.fn(async (input: SetModelOrderInput) => ({
      ...sortableProviderCatalog,
      models: input.manual.map((id) =>
        sortableProviderCatalog.models.find((model) => model.id === id)!,
      ),
      modelOrderByProvider: {
        openrouter: input,
      },
    }));

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    const rows = () => [
      ...document.querySelectorAll<HTMLElement>(
        '[data-provider-id="openrouter"] .model-access__model-row',
      ),
    ];
    const dataTransfer = {
      setData: vi.fn(),
      setDragImage: vi.fn(),
      effectAllowed: "none",
      getData: () =>
        JSON.stringify({ providerId: "openrouter", modelId: "gpt-10" }),
    };
    const sourceHandle = screen.getByRole("button", {
      name: "拖动 GPT 10 调整顺序",
    });
    await fireEvent.dragStart(sourceHandle, { dataTransfer });

    const targetRow = rows()[1]!;
    vi.spyOn(targetRow, "getBoundingClientRect").mockReturnValue({
      top: 0,
      height: 100,
    } as DOMRect);
    const dragOverEvent = createEvent.dragOver(targetRow, { dataTransfer });
    Object.defineProperty(dragOverEvent, "clientY", { value: 90 });
    await fireEvent(targetRow, dragOverEvent);

    expect(rows().map((row) => row.dataset.modelId)).toEqual([
      "gpt-2",
      "gpt-10",
      "alpha",
    ]);
    expect(targetRow.getAttribute("data-drop-position")).toBe("after");

    await fireEvent.drop(rows()[1]!, { dataTransfer });
    await waitFor(() =>
      expect(bridge.setModelOrder).toHaveBeenCalledWith({
        providerId: "openrouter",
        mode: "manual",
        manual: ["gpt-2", "gpt-10", "alpha"],
        automatic: ["alpha", "gpt-2", "gpt-10"],
      }),
    );
  });

  it("shows remove credentials only for OAuth providers", async () => {
    const bridge = createExplicitTestBridge();
    const oauthProvider = {
      ...providerCatalog.providers[0],
      credentialType: "oauth" as const,
    };
    bridge.getModelCatalog = vi.fn(async () => ({
      ...providerCatalog,
      providers: [oauthProvider],
    }));

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    expect(screen.getByRole("button", { name: "移除凭据" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "刷新此供应商" })).toBeNull();
  });

  it("shows a delete action for built-in providers and removes them after confirmation", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);
    let deleteCallThis: unknown;
    bridge.deleteBuiltinProvider = vi.fn(function (
      this: AgentClient,
      _providerId: string,
    ) {
      deleteCallThis = this;
      return Promise.resolve({
        ...providerCatalog,
        providers: [providerCatalog.providers[1]],
        models: providerCatalog.models.filter(
          (model) => model.providerId === "ollama",
        ),
        availableModels: providerCatalog.availableModels.filter(
          (model) => model.providerId === "ollama",
        ),
      });
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    expect(screen.getByRole("button", { name: "删除供应商" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "删除供应商" }));

    await waitFor(() =>
      expect(bridge.deleteBuiltinProvider).toHaveBeenCalledWith("openrouter"),
    );
    expect(deleteCallThis).toBe(bridge);
  });

  it("keeps custom provider configuration inside the edit dialog", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => customProviderCatalog);
    bridge.saveCustomProvider = vi.fn(async () => customProviderCatalog);
    bridge.setProviderApiKey = vi.fn(async () => customProviderCatalog);
    bridge.getProviderApiKeyLength = vi.fn(async () => 15);
    bridge.getProviderApiKey = vi.fn(async () => "current-api-key");

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 Custom provider" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 Custom provider" }),
    );

    expect(screen.getByText("自定义供应商")).toBeTruthy();
    expect(screen.getByText("供应商域名")).toBeTruthy();
    expect(screen.getByText("custom.example.com")).toBeTruthy();
    expect(screen.getByText("可用模型数量")).toBeTruthy();
    expect(screen.getByText("1 个")).toBeTruthy();
    const summaryItems = document.querySelectorAll(
      ".model-access__provider-summary-item",
    );
    expect(summaryItems).toHaveLength(3);
    expect(summaryItems[0]?.textContent).toContain("自定义供应商");
    expect(summaryItems[1]?.textContent).toContain("供应商域名");
    expect(summaryItems[1]?.textContent).toContain("custom.example.com");
    expect(summaryItems[2]?.textContent).toContain("可用模型数量");
    expect(summaryItems[2]?.textContent).toContain("1 个");
    expect(screen.queryByText("https://custom.example.com/v1")).toBeNull();
    expect(screen.queryByLabelText("Custom provider API Key")).toBeNull();
    expect(screen.getByRole("button", { name: "编辑配置" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "删除供应商" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "编辑配置" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    const apiKeyInput = screen.getByLabelText("API Key");
    expect((apiKeyInput as HTMLInputElement).value).toBe("");
    expect((apiKeyInput as HTMLInputElement).type).toBe("password");
    await waitFor(() =>
      expect(apiKeyInput.getAttribute("placeholder")).toBe("***************"),
    );
    const revealButton = screen.getByRole("button", { name: "显示 API Key" });
    await fireEvent.click(revealButton);
    await waitFor(() =>
      expect(bridge.getProviderApiKey).toHaveBeenCalledWith("custom"),
    );
    await waitFor(() => {
      expect((apiKeyInput as HTMLInputElement).value).toBe("current-api-key");
      expect((apiKeyInput as HTMLInputElement).type).toBe("text");
    });
    expect(screen.getByRole("button", { name: "隐藏 API Key" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "隐藏 API Key" }));
    expect((apiKeyInput as HTMLInputElement).type).toBe("password");
    expect((apiKeyInput as HTMLInputElement).value).toBe("");
    await fireEvent.input(apiKeyInput, {
      target: { value: "custom-secret" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(bridge.setProviderApiKey).toHaveBeenCalledWith({
        providerId: "custom",
        apiKey: "custom-secret",
      }),
    );
  });

  it("does not show the configured-key mask for an unconfigured custom provider", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => ({
      ...customProviderCatalog,
      providers: [
        {
          ...customProvider,
          credentialType: null,
          status: "not_configured" as const,
        },
      ],
    }));

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 Custom provider" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 Custom provider" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "编辑配置" }));

    expect(screen.getByLabelText("API Key").getAttribute("placeholder")).toBe(
      "粘贴 API Key（留空则保留当前凭据）",
    );
  });

  it("places add provider first when empty and creates an expanded card inline", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => emptyCatalog);
    bridge.addBuiltinProvider = vi.fn(async (providerId) => {
      expect(providerId).toBe("anthropic");
      const provider = createProvider("anthropic", "Anthropic", 1, 1);
      return {
        ...emptyCatalog,
        providers: [provider],
        models: [createModel("anthropic", "claude")],
        availableModels: [createModel("anthropic", "claude")],
      };
    });

    renderSettings(bridge);
    await waitFor(() =>
      expect(screen.getByText("尚未添加供应商")).toBeTruthy(),
    );
    const list = document.querySelector(".model-access__provider-list");
    expect(
      list?.firstElementChild?.classList.contains("model-access__add-card"),
    ).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "添加供应商" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Anthropic" })).toBeTruthy();
    expect(screen.queryByText("anthropic", { exact: true })).toBeNull();
    expect(screen.queryByText("CUSTOM PROVIDER", { exact: true })).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Anthropic" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "收起 Anthropic" }),
      ).toBeTruthy(),
    );
    const cards = [
      ...document.querySelectorAll(".model-access__provider-card"),
    ];
    expect(cards).toHaveLength(1);
    expect(
      list?.lastElementChild?.classList.contains("model-access__add-card"),
    ).toBe(true);
  });

  it("reorders cards during drag and persists the final order on drop", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);
    bridge.setProviderOrder = vi.fn(async (providerIds: string[]) => ({
      ...providerCatalog,
      providers: providerIds.map((id) =>
        providerCatalog.providers.find((provider) => provider.id === id)!,
      ),
      availableModels: [
        createModel("ollama", "ollama-first"),
        createModel("openrouter", "openrouter-first"),
      ],
    }));

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );

    const cards = [
      ...document.querySelectorAll<HTMLElement>(".model-access__provider-card"),
    ];
    const ollamaHandle = screen.getByRole("button", {
      name: "拖动 Ollama 调整优先级",
    });
    const dataTransfer = {
      setData: vi.fn(),
      setDragImage: vi.fn(),
      effectAllowed: "none",
      getData: () => "ollama",
    };
    await fireEvent.dragStart(ollamaHandle, {
      dataTransfer,
    });
    expect(dataTransfer.setData).toHaveBeenCalledWith("text/plain", "ollama");
    expect(dataTransfer.setDragImage).toHaveBeenCalled();
    expect(cards[1]?.classList.contains("is-dragging")).toBe(true);
    vi.spyOn(cards[0]!, "getBoundingClientRect").mockReturnValue({
      top: 0,
      height: 100,
    } as DOMRect);
    const dragOverEvent = createEvent.dragOver(cards[0]!, {
      dataTransfer: {
        effectAllowed: "none",
      },
    });
    Object.defineProperty(dragOverEvent, "clientY", { value: 10 });
    await fireEvent(cards[0]!, dragOverEvent);

    const reorderedCards = [
      ...document.querySelectorAll(".model-access__provider-card"),
    ];
    expect(
      reorderedCards.map((card) => card.getAttribute("data-provider-id")),
    ).toEqual(["ollama", "openrouter"]);
    expect(reorderedCards[1]?.getAttribute("data-drop-position")).toBe(
      "before",
    );

    await fireEvent.drop(reorderedCards[1]!, {
      dataTransfer,
    });

    expect(bridge.setProviderOrder).toHaveBeenCalledWith([
      "ollama",
      "openrouter",
    ]);
  });

  it("restores the original order when saving a drag result fails", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);
    bridge.setProviderOrder = vi.fn(async () => {
      throw new Error("排序保存失败");
    });

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );

    const cards = [
      ...document.querySelectorAll<HTMLElement>(".model-access__provider-card"),
    ];
    const dataTransfer = {
      setData: vi.fn(),
      setDragImage: vi.fn(),
      effectAllowed: "none",
      getData: () => "ollama",
    };
    await fireEvent.dragStart(
      screen.getByRole("button", { name: "拖动 Ollama 调整优先级" }),
      { dataTransfer },
    );
    vi.spyOn(cards[0]!, "getBoundingClientRect").mockReturnValue({
      top: 0,
      height: 100,
    } as DOMRect);
    const dragOverEvent = createEvent.dragOver(cards[0]!, {
      dataTransfer: { effectAllowed: "none" },
    });
    Object.defineProperty(dragOverEvent, "clientY", { value: 10 });
    await fireEvent(cards[0]!, dragOverEvent);
    const movedCards = [
      ...document.querySelectorAll(".model-access__provider-card"),
    ];
    expect(movedCards[0]?.getAttribute("data-provider-id")).toBe("ollama");

    await fireEvent.drop(movedCards[1]!, { dataTransfer });
    await waitFor(() => {
      const restoredCards = [
        ...document.querySelectorAll(".model-access__provider-card"),
      ];
      expect(restoredCards[0]?.getAttribute("data-provider-id")).toBe(
        "openrouter",
      );
    });
  });

  it("lets OAuth and API Key users choose their authentication method in edit configuration", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);
    bridge.getProviderApiKeyLength = vi.fn(async () => 15);
    bridge.getProviderApiKey = vi.fn(async () => "current-api-key");
    bridge.setProviderApiKey = vi.fn(async () => providerCatalog);
    bridge.loginProvider = vi.fn(async () => providerCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );

    expect(screen.queryByLabelText("OpenRouter API Key")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "编辑配置" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    const oauthOption = screen.getByRole("radio", { name: "OAuth" });
    const apiKeyOption = screen.getByRole("radio", { name: "API Key" });
    expect((oauthOption as HTMLInputElement).checked).toBe(true);
    expect((apiKeyOption as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole("button", { name: "OAuth 登录" })).toBeTruthy();
    expect(bridge.loginProvider).not.toHaveBeenCalled();
    expect(
      document
        .querySelector<HTMLInputElement>(".settings-secret-control input")
        ?.closest("[hidden]"),
    ).not.toBeNull();

    await fireEvent.click(apiKeyOption);
    const input = await waitFor(() => {
      const candidate = document.querySelector<HTMLInputElement>(
        ".settings-secret-control input",
      );
      if (!candidate || candidate.closest("[hidden]")) {
        throw new Error("API Key control is not visible");
      }
      return candidate;
    });
    expect((input as HTMLInputElement).type).toBe("password");
    await waitFor(() =>
      expect(input.getAttribute("placeholder")).toBe("***************"),
    );

    await fireEvent.input(input, { target: { value: "secret-api-key" } });
    await fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(bridge.setProviderApiKey).toHaveBeenCalledWith({
        providerId: "openrouter",
        apiKey: "secret-api-key",
      }),
    );
  });

  it("keeps OAuth-only providers inside edit configuration", async () => {
    const bridge = createExplicitTestBridge();
    const oauthProvider = {
      ...providerCatalog.providers[0]!,
      auth: { apiKey: false, oauth: true },
      credentialType: "oauth" as const,
    };
    const oauthCatalog = {
      ...providerCatalog,
      providers: [oauthProvider],
      models: providerCatalog.models.filter(
        (model) => model.providerId === oauthProvider.id,
      ),
      availableModels: providerCatalog.availableModels.filter(
        (model) => model.providerId === oauthProvider.id,
      ),
    };
    bridge.getModelCatalog = vi.fn(async () => oauthCatalog);
    bridge.loginProvider = vi.fn(async () => oauthCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "编辑配置" }));

    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByLabelText("API Key")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "OAuth 登录" }));
    await waitFor(() =>
      expect(bridge.loginProvider).toHaveBeenCalledWith("openrouter"),
    );
  });

  it("keeps API-only providers inside edit configuration", async () => {
    const bridge = createExplicitTestBridge();
    const apiProvider = {
      ...providerCatalog.providers[0]!,
      auth: { apiKey: true, oauth: false },
      credentialType: "api_key" as const,
    };
    const apiCatalog = {
      ...providerCatalog,
      providers: [apiProvider],
      models: providerCatalog.models.filter(
        (model) => model.providerId === apiProvider.id,
      ),
      availableModels: providerCatalog.availableModels.filter(
        (model) => model.providerId === apiProvider.id,
      ),
    };
    bridge.getModelCatalog = vi.fn(async () => apiCatalog);
    bridge.getProviderApiKeyLength = vi.fn(async () => 15);
    bridge.setProviderApiKey = vi.fn(async () => apiCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "编辑配置" }));

    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: "OAuth 登录" })).toBeNull();
    expect(screen.getByLabelText("API Key")).toBeTruthy();
  });
});
