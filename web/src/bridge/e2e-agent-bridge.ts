import type {
  AgentBridge,
  AgentEvent,
  AgentModelCatalog,
  AgentSettings,
  AgentSessionRecord,
} from "./agent-contract";
import type { RuntimeAgentBridge } from "./agent-bridge";

export function createE2EAgentBridge(): RuntimeAgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  const sessions: AgentSessionRecord[] = [];
  let settings: AgentSettings = {};
  let hasAddedBuiltinProvider = false;
  const modelCatalog: AgentModelCatalog = {
    providers: [
      {
        id: "openrouter",
        name: "OpenRouter",
        alias: "",
        isBuiltin: true,
        enabled: true,
        auth: { apiKey: true, oauth: true },
        status: "ready",
        credentialType: "api_key",
        modelCount: 2,
        enabledModelCount: 2,
      },
    ],
    providerPresets: [],
    models: [
      {
        provider: "openrouter",
        id: "openai/gpt-4o-mini",
        name: "GPT-4o mini",
        alias: "",
        api: "openai-completions",
        reasoning: false,
        thinkingLevels: [],
        defaultThinking: "off",
        input: ["text", "image"],
        output: ["text"],
        contextWindow: 128000,
        maxTokens: 16384,
        enabled: true,
        availability: "available",
        source: "builtin",
      },
      {
        provider: "openrouter",
        id: "openai/o3-mini",
        name: "o3-mini",
        alias: "",
        api: "openai-completions",
        reasoning: true,
        thinkingLevels: ["off", "low", "medium", "high"],
        defaultThinking: "medium",
        input: ["text"],
        output: ["text"],
        contextWindow: 200000,
        maxTokens: 100000,
        enabled: true,
        availability: "available",
        source: "builtin",
      },
    ],
    availableModels: [],
  };
  modelCatalog.availableModels = modelCatalog.models;
  const emptyModelCatalog: AgentModelCatalog = {
    providers: [],
    providerPresets: [
      {
        id: "openrouter",
        name: "OpenRouter",
        auth: { apiKey: true, oauth: true },
      },
    ],
    models: [],
    availableModels: [],
  };
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    listSessions: async () => [...sessions],
    suggestNewSessionFolder: async () => "/tmp/kiss-worker-e2e-project",
    saveSession: async (session) => {
      const existingIndex = sessions.findIndex(
        (item) => item.id === session.id,
      );
      if (existingIndex >= 0) sessions.splice(existingIndex, 1);
      sessions.unshift(session);
    },
    loadSettings: async () => ({ ...settings }),
    saveSettings: async (nextSettings) => {
      settings = { ...nextSettings };
    },
    deleteSession: async (sessionId) => {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index >= 0) sessions.splice(index, 1);
    },
    openSession: async ({ projectPath, sessionId }) => ({
      sessionId,
      projectPath,
      state: "ready" as const,
      history: { messages: [] },
    }),
    getModelCatalog: async () =>
      hasAddedBuiltinProvider ? modelCatalog : emptyModelCatalog,
    addBuiltinProvider: async (providerId) => {
      if (
        !emptyModelCatalog.providerPresets.some(({ id }) => id === providerId)
      )
        throw new Error("Unknown provider preset");
      hasAddedBuiltinProvider = true;
      return modelCatalog;
    },
    deleteCustomProvider: async () => {
      hasAddedBuiltinProvider = false;
      return emptyModelCatalog;
    },
    setProviderApiKey: async () => modelCatalog,
    loginProvider: async () => modelCatalog,
    logoutProvider: async () => modelCatalog,
    setModel: async () => undefined,
    setThinkingLevel: async () => undefined,
    prompt: async ({ sessionId, message }) => {
      window.setTimeout(() => {
        emit({ type: "agent_start", sessionId });
        emit({
          type: "thinking_delta",
          sessionId,
          delta: "先确认当前项目状态",
        });
        const toolCallId = `e2e-tool-${Date.now()}`;
        emit({
          type: "tool_start",
          sessionId,
          toolCallId,
          toolName: "inspect",
        });
        emit({
          type: "tool_end",
          sessionId,
          toolCallId,
          toolName: "inspect",
          output: "项目状态已读取",
          isError: false,
        });
        window.setTimeout(() => {
          emit({
            type: "text_delta",
            sessionId,
            delta: `Pi 已处理：${message}`,
          });
          emit({ type: "agent_end", sessionId });
        }, 80);
      }, 30);
    },
    abort: async ({ sessionId }) => {
      emit({ type: "agent_end", sessionId });
    },
    close: async () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pickProjectDirectory: async () => {
      return "/tmp/kiss-worker-e2e-project";
    },
  };
}
