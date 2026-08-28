import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import type {
  AgentModel,
  AgentModelCatalog,
} from "../src/bridge/agent-contract";
import { SettingsView } from "../src/ui/features/settings/SettingsView";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

const catalog: AgentModelCatalog = {
  providers: [
    {
      id: "anthropic",
      name: "Anthropic",
      alias: "",
      isBuiltin: true,
      enabled: true,
      auth: { apiKey: true, oauth: true },
      status: "not_configured",
      credentialType: null,
      modelCount: 1,
      enabledModelCount: 1,
    },
  ],
  models: [],
  availableModels: [],
};

describe("ModelAccessPanel", () => {
  it("removes the circled provider metadata while keeping the credential control", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => catalog);

    render(() => (
      <SettingsView
        agentBridge={bridge}
        entryId="oauth-api"
        onEntrySelect={vi.fn()}
      />
    ));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Anthropic/ })).toBeTruthy(),
    );

    expect(screen.queryByText("PI 模型接入")).toBeNull();
    expect(screen.queryByRole("button", { name: "刷新目录" })).toBeNull();
    expect(screen.queryByText(/^anthropic$/)).toBeNull();
    expect(screen.queryByText("PI PROVIDER")).toBeNull();
    expect(
      screen.queryByText("Anthropic · anthropic · 1/1 个模型已启用"),
    ).toBeNull();
    expect(screen.queryByText(/由 Pi 写入私有 auth\.json/)).toBeNull();

    expect(screen.getByText("1/1 个模型已启用")).toBeTruthy();
    expect(screen.getByLabelText("Anthropic API Key")).toBeTruthy();
  });

  it("moves credential actions to the provider header and removes disabled-model controls", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => catalog);

    render(() => (
      <SettingsView
        agentBridge={bridge}
        entryId="oauth-api"
        onEntrySelect={vi.fn()}
      />
    ));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Anthropic/ })).toBeTruthy(),
    );

    const logoutButton = screen.getByRole("button", { name: "移除凭据" });
    const refreshButton = screen.getByRole("button", {
      name: "刷新此供应商",
    });

    expect(logoutButton.closest(".model-access__detail-actions")).toBeTruthy();
    expect(refreshButton.closest(".model-access__detail-actions")).toBeTruthy();
    expect(
      document.querySelector(".model-access__actions")?.textContent,
    ).not.toContain("移除凭据");
    expect(
      document.querySelector(".model-access__actions")?.textContent,
    ).not.toContain("刷新此供应商");
    expect(screen.queryByText(/个已知模型/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "显示已关闭" })).toBeNull();
    expect(screen.queryByText(/显示已关闭/)).toBeNull();
  });

  it("loads Pi providers and sends an API key only to the native bridge", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getModelCatalog = vi.fn(async () => catalog);
    bridge.setProviderApiKey = vi.fn(async (_input) => ({
      ...catalog,
      providers: [
        {
          ...catalog.providers[0],
          status: "ready" as const,
          credentialType: "api_key" as const,
        },
      ],
    }));

    render(() => (
      <SettingsView
        agentBridge={bridge}
        entryId="oauth-api"
        onEntrySelect={vi.fn()}
      />
    ));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Anthropic/ })).toBeTruthy(),
    );
    const input = screen.getByLabelText("Anthropic API Key");
    await fireEvent.input(input, { target: { value: "secret-api-key" } });
    await fireEvent.click(screen.getByRole("button", { name: "保存 API Key" }));

    expect(bridge.setProviderApiKey).toHaveBeenCalledWith({
      providerId: "anthropic",
      apiKey: "secret-api-key",
    });
    await waitFor(() => expect((input as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText("secret-api-key")).toBeNull();
  });

  it("shows custom providers progressively and saves a manual model", async () => {
    const bridge = createExplicitTestBridge();
    const customModel: AgentModel = {
      provider: "local-test",
      id: "remote-model",
      name: "Remote Model",
      alias: "远端模型",
      api: "openai-completions" as const,
      reasoning: true,
      thinkingLevels: ["off", "low", "high"],
      defaultThinking: "low",
      input: ["text"],
      output: ["text"],
      contextWindow: 128000,
      maxTokens: 16384,
      enabled: true,
      availability: "available" as const,
      source: "remote" as const,
    };
    const customCatalog: AgentModelCatalog = {
      providers: [
        {
          id: "local-test",
          name: "Local Test",
          alias: "",
          isBuiltin: false,
          enabled: true,
          auth: { apiKey: true, oauth: false },
          status: "not_configured",
          credentialType: null,
          modelCount: 1,
          enabledModelCount: 1,
          config: {
            baseUrl: "http://127.0.0.1:1234/v1",
            modelsUrl: "http://127.0.0.1:1234/v1/models",
            apiFormat: "openai-completions",
            authHeaderName: "Authorization",
          },
        },
      ],
      models: [customModel],
      availableModels: [],
    };
    bridge.getModelCatalog = vi.fn(async () => customCatalog);
    bridge.saveModel = vi.fn(async (input) => ({
      ...customCatalog,
      models: [{ ...customModel, id: input.modelId, alias: input.alias ?? "" }],
    }));

    render(() => (
      <SettingsView
        agentBridge={bridge}
        entryId="oauth-api"
        onEntrySelect={vi.fn()}
      />
    ));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Local Test/ })).toBeTruthy(),
    );
    expect(screen.getByText("远端模型")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "＋ 添加模型" }));
    await fireEvent.input(screen.getByLabelText("模型 ID"), {
      target: { value: "manual-model" },
    });
    await fireEvent.input(screen.getByLabelText("模型别称"), {
      target: { value: "手动模型" },
    });
    const saveButtons = screen.getAllByRole("button", { name: "保存" });
    await fireEvent.click(saveButtons[saveButtons.length - 1]);

    expect(bridge.saveModel).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: "local-test",
        modelId: "manual-model",
        alias: "手动模型",
      }),
    );
  });
});
