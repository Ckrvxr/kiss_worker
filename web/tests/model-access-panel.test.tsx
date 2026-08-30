import { createEvent, fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import type {
  AgentModel,
  AgentModelCatalog,
  AgentProvider,
} from "../src/bridge/agent-contract";
import { SettingsView } from "../src/ui/features/settings/SettingsView";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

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
    expect(expandedCard?.querySelector('[data-icon="search"]')).toBeTruthy();
    expect(screen.getByLabelText("OpenRouter API Key")).toBeTruthy();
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

  it("keeps API keys out of the rendered document while auto-saving them", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => providerCatalog);
    bridge.setProviderApiKey = vi.fn(async () => providerCatalog);

    renderSettings(bridge);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "展开 OpenRouter" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "展开 OpenRouter" }),
    );
    const input = screen.getByLabelText("OpenRouter API Key");
    await fireEvent.input(input, { target: { value: "secret-api-key" } });

    await waitFor(() =>
      expect(bridge.setProviderApiKey).toHaveBeenCalledWith({
        providerId: "openrouter",
        apiKey: "secret-api-key",
      }),
    );
    await waitFor(() => expect((input as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText("secret-api-key")).toBeNull();
  });
});
