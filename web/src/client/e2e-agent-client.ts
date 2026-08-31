import type {
  AgentClient,
  AgentEvent,
  AgentModelCatalog,
  AgentSettings,
  AgentSessionHistory,
  AgentSessionRecord,
  AgentSessionQueueUpdate,
  SkillCatalog,
  SessionPromptQueueItem,
} from "./agent-contract";
import type { RuntimeAgentClient } from "./runtime-agent-client";

type E2EStreamEvent = AgentEvent extends infer Event
  ? Event extends { type: string }
    ? Omit<Event, "eventId" | "turnId" | "sessionId">
    : never
  : never;

export function createE2EAgentClient(): RuntimeAgentClient {
  const listeners = new Set<(event: AgentEvent) => void>();
  const queueListeners = new Set<(update: AgentSessionQueueUpdate) => void>();
  const queueItems = new Map<string, SessionPromptQueueItem[]>();
  const sessionHistories = new Map<string, AgentSessionHistory>();
  const runningSessions = new Set<string>();
  const sessions: AgentSessionRecord[] = [];
  let settings: AgentSettings = {};
  let skillCatalog: SkillCatalog = {
    groups: [
      {
        scope: "user",
        rootPath: "/tmp/kiss-worker-e2e/.agents/skills",
        skills: [],
      },
      {
        scope: "application",
        rootPath: "/tmp/kiss-worker-e2e/.pi/agent/skills",
        skills: [],
      },
    ],
  };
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
        availableModelCount: 2,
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
    modelOrderByProvider: {
      openrouter: {
        mode: "manual",
        manual: ["openai/gpt-4o-mini", "openai/o3-mini"],
        automatic: ["openai/gpt-4o-mini", "openai/o3-mini"],
      },
    },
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
  const emitQueue = (sessionId: string, items: SessionPromptQueueItem[]) => {
    queueItems.set(sessionId, items);
    for (const listener of queueListeners) listener({ sessionId, items });
  };
  const skillCatalogListeners = new Set<(catalog: SkillCatalog) => void>();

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
    getSkillCatalog: async () => skillCatalog,
    setSkillEnabled: async ({ skillId, enabled }) => {
      skillCatalog = {
        groups: skillCatalog.groups.map((group) => ({
          ...group,
          skills: group.skills.map((skill) =>
            skill.id === skillId ? { ...skill, enabled } : skill,
          ),
        })),
      };
      for (const listener of skillCatalogListeners) listener(skillCatalog);
      return skillCatalog;
    },
    subscribeSkillCatalog: (listener) => {
      skillCatalogListeners.add(listener);
      return () => skillCatalogListeners.delete(listener);
    },
    openUserSkillsDirectory: async () => undefined,
    openApplicationSkillsDirectory: async () => undefined,
    getEnvironmentIntegrity: async () => ({
      checkedAt: "2026-08-29T00:00:00.000Z",
      items: [
        { id: "node", status: "available", version: "v24.0.1" },
        { id: "pi", status: "available", version: "v0.84.3" },
        { id: "rg", status: "available", version: "v15.2.0" },
        { id: "fd", status: "invalid", reasonCode: "not-found" },
      ],
    }),
    deleteSession: async (sessionId) => {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index >= 0) sessions.splice(index, 1);
      sessionHistories.delete(sessionId);
    },
    deleteQueuedPrompt: async ({ sessionId, turnId }) => {
      emitQueue(
        sessionId,
        (queueItems.get(sessionId) ?? []).filter(
          (item) =>
            item.turnId !== (turnId as SessionPromptQueueItem["turnId"]) ||
            item.status !== "queued",
        ),
      );
    },
    openSession: async ({ projectPath, sessionId }) => ({
      sessionId,
      projectPath,
      state: "ready" as const,
      history: sessionHistories.get(sessionId) ?? { messages: [] },
      queue: queueItems.get(sessionId) ?? [],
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
    deleteBuiltinProvider: async () => {
      hasAddedBuiltinProvider = false;
      return emptyModelCatalog;
    },
    setProviderOrder: async (providerIds) => {
      const providers = providerIds
        .map((providerId) =>
          modelCatalog.providers.find((provider) => provider.id === providerId),
        )
        .filter(
          (provider): provider is AgentModelCatalog["providers"][number] =>
            Boolean(provider),
        );
      return { ...modelCatalog, providers };
    },
    setModelOrder: async (input) => {
      const modelById = new Map(
        modelCatalog.models.map((model) => [model.id, model]),
      );
      const order = input.mode === "automatic" ? input.automatic : input.manual;
      modelCatalog.models = order
        .map((modelId) => modelById.get(modelId))
        .filter((model): model is AgentModelCatalog["models"][number] =>
          Boolean(model),
        );
      modelCatalog.availableModels = [...modelCatalog.models];
      modelCatalog.modelOrderByProvider = {
        ...(modelCatalog.modelOrderByProvider ?? {}),
        [input.providerId]: input,
      };
      return modelCatalog;
    },
    deleteModel: async ({ providerId, modelId }) => {
      modelCatalog.models = modelCatalog.models.filter(
        (model) => !(model.providerId === providerId && model.id === modelId),
      );
      modelCatalog.availableModels = modelCatalog.availableModels.filter(
        (model) => !(model.providerId === providerId && model.id === modelId),
      );
      const order = modelCatalog.modelOrderByProvider?.[providerId];
      if (order) {
        modelCatalog.modelOrderByProvider = {
          ...(modelCatalog.modelOrderByProvider ?? {}),
          [providerId]: {
            ...order,
            manual: order.manual.filter((id) => id !== modelId),
            automatic: order.automatic.filter((id) => id !== modelId),
          },
        };
      }
      const provider = modelCatalog.providers.find(
        (candidate) => candidate.id === providerId,
      );
      if (provider) {
        provider.modelCount = modelCatalog.models.filter(
          (model) => model.providerId === providerId,
        ).length;
        provider.availableModelCount = modelCatalog.availableModels.filter(
          (model) => model.providerId === providerId,
        ).length;
        provider.enabledModelCount = modelCatalog.availableModels.filter(
          (model) => model.providerId === providerId && model.enabled,
        ).length;
      }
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
    prompt: async ({ sessionId, message, mode, turnId }) => {
      const resolvedTurnId = turnId ?? `e2e-turn-${Date.now()}`;
      if (mode === "queue" && runningSessions.has(sessionId)) {
        const timestamp = new Date().toISOString();
        const queuedItem: SessionPromptQueueItem = {
          sessionId: sessionId as SessionPromptQueueItem["sessionId"],
          turnId: resolvedTurnId as SessionPromptQueueItem["turnId"],
          message,
          mode: "queue",
          status: "queued",
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        const withoutCurrent = (queueItems.get(sessionId) ?? []).filter(
          (item) => item.turnId !== queuedItem.turnId,
        );
        emitQueue(sessionId, [...withoutCurrent, queuedItem]);
        return "queued";
      }

      runningSessions.add(sessionId);
      const messageId = `${resolvedTurnId}-assistant-0`;
      const history = sessionHistories.get(sessionId) ?? { messages: [] };
      const startedHistory: AgentSessionHistory = {
        messages: [
          ...history.messages,
          {
            id: `${resolvedTurnId}-user`,
            role: "user",
            content: message,
            tools: [],
            status: "completed",
          },
        ],
      };
      sessionHistories.set(sessionId, startedHistory);
      let eventSequence = 0;
      const emitStreamEvent = (event: E2EStreamEvent) =>
        emit({
          ...event,
          sessionId,
          eventId: `${resolvedTurnId}:event-${++eventSequence}`,
          turnId: resolvedTurnId,
        } as AgentEvent);
      window.setTimeout(() => {
        emitStreamEvent({ type: "agent_start" });
        emitStreamEvent({
          type: "thinking_delta",
          messageId,
          delta: "先确认当前项目状态",
        });
        const toolCallId = `e2e-tool-${Date.now()}`;
        emitStreamEvent({
          type: "tool_start",
          messageId,
          toolCallId,
          toolName: "inspect",
        });
        emitStreamEvent({
          type: "tool_end",
          messageId,
          toolCallId,
          toolName: "inspect",
          output: JSON.stringify({
            content: [{ type: "text", text: "项目状态已读取" }],
            details: {
              diff: "-项目状态：未知\n+项目状态：ready",
              patch: "@@ project-status @@",
            },
          }),
          isError: false,
        });
        window.setTimeout(() => {
          emitStreamEvent({
            type: "text_delta",
            messageId,
            delta: "## 阶段一\n\n",
          });
          emitStreamEvent({
            type: "thinking_delta",
            messageId,
            delta: "再确认关键状态",
          });
          const secondToolCallId = `e2e-tool-second-${Date.now()}`;
          emitStreamEvent({
            type: "tool_start",
            messageId,
            toolCallId: secondToolCallId,
            toolName: "verify",
          });
          emitStreamEvent({
            type: "tool_end",
            messageId,
            toolCallId: secondToolCallId,
            toolName: "verify",
            output: "第二阶段检查完成",
            isError: false,
          });
          window.setTimeout(() => {
            emitStreamEvent({
              type: "text_delta",
              messageId,
              delta: `Pi 已处理：${message}\n\n`,
            });
            emitStreamEvent({
              type: "text_delta",
              messageId,
              delta: "| 检查项 | 状态 |\n| --- | --- |\n| 对话流 | 稳定 |\n\n",
            });
            window.setTimeout(() => {
              emitStreamEvent({
                type: "text_delta",
                messageId,
                delta: "```text\nstream → tools → markdown\n```",
              });
              sessionHistories.set(sessionId, {
                messages: [
                  ...startedHistory.messages,
                  {
                    id: messageId,
                    role: "assistant",
                    content: `## 阶段一\n\nPi 已处理：${message}\n\n| 检查项 | 状态 |\n| --- | --- |\n| 对话流 | 稳定 |\n\n\`\`\`text\nstream → tools → markdown\n\`\`\``,
                    tools: [],
                    status: "completed",
                  },
                ],
              });
              runningSessions.delete(sessionId);
              emitStreamEvent({ type: "agent_end" });
            }, 350);
          }, 350);
        }, 70);
      }, 30);
      return "direct";
    },
    abort: async ({ sessionId }) => {
      runningSessions.delete(sessionId);
      emit({ type: "agent_end", sessionId });
    },
    close: async () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeSessionQueueUpdates(listener) {
      queueListeners.add(listener);
      return () => queueListeners.delete(listener);
    },
    pickProjectDirectory: async () => {
      return "/tmp/kiss-worker-e2e-project";
    },
  };
}
