import type {
  AgentClient,
  AgentEvent,
  AgentModelCatalog,
  AgentSettings,
  ContextSnapshot,
  ContextPromptModuleId,
  AgentSessionHistory,
  AgentSessionRecord,
  AgentSessionQueueUpdate,
  McpServerConfig,
  McpServerSnapshot,
  McpSnapshot,
  McpToolExposure,
  ScheduledExecution,
  ScheduledTask,
  ScheduledTasksResponse,
  RemotePairingResponse,
  RemoteStatus,
  SkillCatalog,
  SessionPromptQueueItem,
} from "./agent-contract";
import type { RuntimeAgentClient } from "./runtime-agent-client";

type E2EStreamEvent = AgentEvent extends infer Event
  ? Event extends { type: string }
    ? Omit<Event, "eventId" | "turnId" | "sessionId">
    : never
  : never;

const e2ePromptModuleIds: ContextPromptModuleId[] = [
  "custom-base",
  "identity",
  "tools",
  "guidelines",
  "documentation",
  "append",
  "project-context",
  "skills",
  "cwd",
];

export function createE2EAgentClient(): RuntimeAgentClient {
  const listeners = new Set<(event: AgentEvent) => void>();
  const queueListeners = new Set<(update: AgentSessionQueueUpdate) => void>();
  const queueItems = new Map<string, SessionPromptQueueItem[]>();
  const sessionHistories = new Map<string, AgentSessionHistory>();
  const runningSessions = new Set<string>();
  const sessions: AgentSessionRecord[] = [];
  let settings: AgentSettings = {};
  let scheduledSnapshot: ScheduledTasksResponse = {
    tasks: [],
    executions: {},
  };
  let mcpSnapshot: McpSnapshot = {
    version: 1,
    configPath: "/tmp/kiss-worker-e2e/.pi/agent/mcp.json",
    servers: [],
    pendingApprovals: [],
    totalTools: 0,
    totalResources: 0,
    connectedServers: 0,
    updatedAt: new Date().toISOString(),
  };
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
  let contextSnapshot: ContextSnapshot = {
    agentsFile: {
      path: "/tmp/kiss-worker-e2e/.config/kiss_worker/AGENTS.md",
      exists: false,
      content: "",
    },
    promptAssembly: {
      mode: "default",
      modules: e2ePromptModuleIds.map((id, order) => ({
        id,
        order,
        content: id === "identity" ? "You are Pi's coding assistant." : "",
        defaultContent:
          id === "identity" ? "You are Pi's coding assistant." : "",
        editable: [
          "custom-base",
          "identity",
          "documentation",
          "append",
        ].includes(id),
        generated: ![
          "custom-base",
          "identity",
          "documentation",
          "append",
        ].includes(id),
        active: id !== "custom-base",
        included: id === "identity",
        status:
          id === "custom-base"
            ? "inactive"
            : ["identity", "documentation", "append"].includes(id)
              ? "default"
              : "readonly",
      })),
    },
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
  const mcpSnapshotListeners = new Set<(snapshot: McpSnapshot) => void>();
  const scheduledTaskListeners = new Set<
    (snapshot: ScheduledTasksResponse) => void
  >();
  const scheduledExecutionListeners = new Set<
    (execution: ScheduledExecution) => void
  >();

  const emitScheduled = () => {
    for (const listener of scheduledTaskListeners) listener(scheduledSnapshot);
  };

  const createScheduledTask = async (input: {
    taskId?: string;
    title: string;
    instruction: string;
    cwd: string;
    schedule: ScheduledTask["schedule"];
  }): Promise<ScheduledTask> => {
    const timestamp = new Date().toISOString();
    const nextRunAt =
      input.schedule.kind === "once"
        ? (input.schedule.runAt ?? null)
        : input.schedule.kind === "trigger"
          ? null
          : new Date(
              Date.now() +
                (input.schedule.kind === "interval"
                  ? (input.schedule.intervalMinutes ?? 60) * 60_000
                  : 24 * 60 * 60_000),
            ).toISOString();
    const task: ScheduledTask = {
      id: (input.taskId ?? `e2e-scheduled-${Date.now()}`) as never,
      title: input.title.trim(),
      instruction: input.instruction.trim(),
      cwd: input.cwd.trim(),
      schedule: input.schedule,
      status:
        nextRunAt || input.schedule.kind === "trigger" ? "active" : "completed",
      nextRunAt,
      lastRunAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    scheduledSnapshot = {
      ...scheduledSnapshot,
      tasks: [
        task,
        ...scheduledSnapshot.tasks.filter((item) => item.id !== task.id),
      ],
    };
    emitScheduled();
    return task;
  };

  const emitMcp = () => {
    mcpSnapshot = {
      ...mcpSnapshot,
      totalTools: mcpSnapshot.servers.reduce(
        (sum, server) => sum + server.toolCount,
        0,
      ),
      totalResources: mcpSnapshot.servers.reduce(
        (sum, server) => sum + server.resourceCount,
        0,
      ),
      connectedServers: mcpSnapshot.servers.filter(
        (server) => server.status === "connected" || server.status === "idle",
      ).length,
      updatedAt: new Date().toISOString(),
    };
    for (const listener of mcpSnapshotListeners) listener(mcpSnapshot);
  };

  const getContextSnapshot = async (): Promise<ContextSnapshot> =>
    contextSnapshot;

  const getRemoteStatus = async (): Promise<RemoteStatus> => ({
    enabled: false,
    state: "disabled",
    easytierAvailable: false,
    configured: false,
    port: 4011,
    pairingAvailable: false,
    checkedAt: new Date().toISOString(),
    devices: [],
  });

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
    getRemoteStatus,
    createRemotePairing: async (): Promise<RemotePairingResponse> => {
      throw new Error("EasyTier is unavailable in the browser test client");
    },
    renameRemoteDevice: getRemoteStatus,
    revokeRemoteDevice: getRemoteStatus,
    getScheduledTasks: async () => scheduledSnapshot,
    createScheduledTask,
    updateScheduledTask: async (input) => {
      const existing = scheduledSnapshot.tasks.find(
        (task) => task.id === input.taskId,
      );
      if (!existing) throw new Error("Scheduled task not found");
      return createScheduledTask({ ...input, taskId: existing.id });
    },
    setScheduledTaskStatus: async ({ taskId, status }) => {
      const task = scheduledSnapshot.tasks.find((item) => item.id === taskId);
      if (!task) throw new Error("Scheduled task not found");
      const updated = { ...task, status, updatedAt: new Date().toISOString() };
      scheduledSnapshot = {
        ...scheduledSnapshot,
        tasks: scheduledSnapshot.tasks.map((item) =>
          item.id === taskId ? updated : item,
        ),
      };
      emitScheduled();
      return updated;
    },
    deleteScheduledTask: async (taskId) => {
      scheduledSnapshot = {
        ...scheduledSnapshot,
        tasks: scheduledSnapshot.tasks.filter((task) => task.id !== taskId),
      };
      emitScheduled();
    },
    runScheduledTask: async (taskId) => {
      const task = scheduledSnapshot.tasks.find((item) => item.id === taskId);
      if (!task) throw new Error("Scheduled task not found");
      const timestamp = new Date().toISOString();
      const existingExecutions =
        scheduledSnapshot.executions as unknown as Record<
          string,
          ScheduledExecution[]
        >;
      const execution: ScheduledExecution = {
        id: `e2e-execution-${Date.now()}` as never,
        taskId: task.id,
        status: "succeeded",
        startedAt: timestamp,
        finishedAt: timestamp,
      };
      scheduledSnapshot = {
        tasks: scheduledSnapshot.tasks.map((item) =>
          item.id === taskId
            ? {
                ...item,
                lastRunAt: timestamp,
                lastExecutionStatus: "succeeded",
                updatedAt: timestamp,
              }
            : item,
        ),
        executions: {
          ...scheduledSnapshot.executions,
          [String(task.id)]: [
            execution,
            ...(existingExecutions[String(task.id)] ?? []),
          ],
        } as never,
      };
      for (const listener of scheduledExecutionListeners) listener(execution);
      emitScheduled();
      return execution;
    },
    triggerScheduledTasks: async (trigger) => {
      const executions: ScheduledExecution[] = [];
      for (const task of scheduledSnapshot.tasks.filter(
        (item) =>
          item.status === "active" &&
          item.schedule.kind === "trigger" &&
          item.schedule.trigger === trigger,
      )) {
        executions.push(
          await (async () => {
            const timestamp = new Date().toISOString();
            const execution: ScheduledExecution = {
              id: `e2e-execution-${Date.now()}-${executions.length}` as never,
              taskId: task.id,
              status: "succeeded",
              startedAt: timestamp,
              finishedAt: timestamp,
            };
            const existingExecutions =
              scheduledSnapshot.executions as unknown as Record<
                string,
                ScheduledExecution[]
              >;
            scheduledSnapshot = {
              tasks: scheduledSnapshot.tasks.map((item) =>
                item.id === task.id
                  ? {
                      ...item,
                      lastRunAt: timestamp,
                      lastExecutionStatus: "succeeded",
                      updatedAt: timestamp,
                    }
                  : item,
              ),
              executions: {
                ...scheduledSnapshot.executions,
                [String(task.id)]: [
                  execution,
                  ...(existingExecutions[String(task.id)] ?? []),
                ],
              } as never,
            };
            for (const listener of scheduledExecutionListeners)
              listener(execution);
            emitScheduled();
            return execution;
          })(),
        );
      }
      return executions;
    },
    subscribeScheduledTasks: (listener) => {
      scheduledTaskListeners.add(listener);
      return () => scheduledTaskListeners.delete(listener);
    },
    subscribeScheduledExecutions: (listener) => {
      scheduledExecutionListeners.add(listener);
      return () => scheduledExecutionListeners.delete(listener);
    },
    getContextSnapshot,
    saveAgentsFile: async ({ content }) => {
      contextSnapshot = {
        ...contextSnapshot,
        agentsFile: {
          path: contextSnapshot.agentsFile.path,
          exists: true,
          content,
        },
      };
      return contextSnapshot;
    },
    savePromptModule: async ({ moduleId, content }) => {
      contextSnapshot = {
        ...contextSnapshot,
        promptAssembly: {
          ...contextSnapshot.promptAssembly,
          modules: contextSnapshot.promptAssembly.modules.map((module) =>
            module.id === moduleId
              ? {
                  ...module,
                  content,
                  customContent: content,
                  status: content.trim() ? "custom" : "default",
                }
              : module,
          ),
        },
      };
      return contextSnapshot;
    },
    restorePromptModule: async (moduleId) => {
      contextSnapshot = {
        ...contextSnapshot,
        promptAssembly: {
          ...contextSnapshot.promptAssembly,
          modules: contextSnapshot.promptAssembly.modules.map((module) =>
            module.id === moduleId
              ? {
                  ...module,
                  content: module.defaultContent,
                  customContent: undefined,
                  status: module.generated ? "readonly" : "default",
                }
              : module,
          ),
        },
      };
      return contextSnapshot;
    },
    restoreAllPromptModules: async () => contextSnapshot,
    getSkillCatalog: async () => skillCatalog,
    getMcpSnapshot: async () => mcpSnapshot,
    replaceMcpServerJson: async ({ json, serverName }) => {
      const parsed = JSON.parse(json) as Record<string, unknown>;
      const container =
        parsed.mcpServers &&
        typeof parsed.mcpServers === "object" &&
        !Array.isArray(parsed.mcpServers)
          ? (parsed.mcpServers as Record<string, unknown>)
          : parsed;
      const entries = Object.entries(container);
      if (
        entries.length !== 1 ||
        !entries[0] ||
        !entries[0][1] ||
        typeof entries[0][1] !== "object"
      )
        throw new Error("MCP server JSON must contain exactly one server");
      const [name, rawConfig] = entries[0];
      const config = rawConfig as Record<string, unknown>;
      const existing = mcpSnapshot.servers.find(
        (server) => server.name === name,
      );
      const server: McpServerSnapshot = {
        name,
        configJson: JSON.stringify({ [name]: config }, null, 2),
        transport: typeof config.url === "string" ? "streamable-http" : "stdio",
        enabled: config.disabled !== true,
        lifecycle:
          config.lifecycle === "keep-alive" ||
          config.lifecycle === "lazy-keep-alive" ||
          config.lifecycle === "eager"
            ? config.lifecycle
            : "lazy",
        status: config.disabled === true ? "disabled" : "not-connected",
        auth:
          config.auth === false || config.auth === "none"
            ? "none"
            : config.auth === "bearer" || config.auth === "oauth"
              ? config.auth
              : "auto",
        authStatus:
          config.auth === false || config.auth === "none"
            ? "not-required"
            : "unavailable",
        toolCount: existing?.toolCount ?? 0,
        resourceCount: existing?.resourceCount ?? 0,
        ...(typeof config.command === "string"
          ? { command: config.command }
          : {}),
        ...(Array.isArray(config.args)
          ? {
              args: config.args.filter(
                (item): item is string => typeof item === "string",
              ),
            }
          : {}),
        ...(typeof config.cwd === "string" ? { cwd: config.cwd } : {}),
        ...(typeof config.url === "string" ? { url: config.url } : {}),
        headerNames:
          config.headers && typeof config.headers === "object"
            ? Object.keys(config.headers)
            : [],
        envKeys:
          config.env && typeof config.env === "object"
            ? Object.keys(config.env)
            : [],
        hasBearerToken: existing?.hasBearerToken ?? false,
        directTools:
          typeof config.directTools === "boolean" ||
          Array.isArray(config.directTools)
            ? config.directTools
            : false,
        includeTools: Array.isArray(config.includeTools)
          ? config.includeTools.filter(
              (item): item is string => typeof item === "string",
            )
          : [],
        excludeTools: Array.isArray(config.excludeTools)
          ? config.excludeTools.filter(
              (item): item is string => typeof item === "string",
            )
          : [],
        tools: existing?.tools ?? [],
      };
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: [
          ...mcpSnapshot.servers.filter(
            (item) => item.name !== serverName && item.name !== name,
          ),
          server,
        ],
      };
      emitMcp();
      return mcpSnapshot;
    },
    upsertMcpServer: async (config: McpServerConfig) => {
      const existing = mcpSnapshot.servers.find(
        (server) => server.name === config.name,
      );
      const server = {
        name: config.name,
        transport: config.transport,
        enabled: config.enabled,
        lifecycle: config.lifecycle ?? "lazy",
        status: config.enabled
          ? ("not-connected" as const)
          : ("disabled" as const),
        auth: config.auth ?? "auto",
        authStatus:
          config.auth === "none"
            ? ("not-required" as const)
            : ("unavailable" as const),
        toolCount: existing?.toolCount ?? 0,
        resourceCount: existing?.resourceCount ?? 0,
        ...(config.command ? { command: config.command } : {}),
        ...(config.args ? { args: config.args } : {}),
        ...(config.cwd ? { cwd: config.cwd } : {}),
        ...(config.url ? { url: config.url } : {}),
        headerNames: Object.keys(config.headers ?? {}),
        envKeys: Object.keys(config.env ?? {}),
        hasBearerToken: existing?.hasBearerToken ?? false,
        directTools: config.directTools ?? false,
        includeTools: config.includeTools ?? [],
        excludeTools: config.excludeTools ?? [],
        tools: existing?.tools ?? [],
      };
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: [
          ...mcpSnapshot.servers.filter((item) => item.name !== config.name),
          server,
        ],
      };
      emitMcp();
      return mcpSnapshot;
    },
    removeMcpServer: async (serverName: string) => {
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: mcpSnapshot.servers.filter(
          (server) => server.name !== serverName,
        ),
      };
      emitMcp();
      return mcpSnapshot;
    },
    setMcpServerEnabled: async ({ serverName, enabled }) => {
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: mcpSnapshot.servers.map((server) =>
          server.name === serverName
            ? {
                ...server,
                enabled,
                status: enabled ? "not-connected" : "disabled",
              }
            : server,
        ),
      };
      emitMcp();
      return mcpSnapshot;
    },
    reconnectMcpServer: async () => mcpSnapshot,
    setMcpToolExposure: async ({
      serverName,
      toolName,
      exposure,
    }: {
      serverName: string;
      toolName: string;
      exposure: McpToolExposure;
    }) => {
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: mcpSnapshot.servers.map((server) =>
          server.name !== serverName
            ? server
            : {
                ...server,
                tools: server.tools.map((tool) =>
                  tool.originalName === toolName
                    ? { ...tool, enabled: exposure !== "disabled", exposure }
                    : tool,
                ),
              },
        ),
      };
      emitMcp();
      return mcpSnapshot;
    },
    startMcpAuth: async () => mcpSnapshot,
    completeMcpAuth: async () => mcpSnapshot,
    logoutMcpAuth: async () => mcpSnapshot,
    setMcpBearerToken: async ({ serverName }) => {
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: mcpSnapshot.servers.map((server) =>
          server.name === serverName
            ? { ...server, hasBearerToken: true, authStatus: "authenticated" }
            : server,
        ),
      };
      emitMcp();
      return mcpSnapshot;
    },
    removeMcpBearerToken: async (serverName: string) => {
      mcpSnapshot = {
        ...mcpSnapshot,
        servers: mcpSnapshot.servers.map((server) =>
          server.name === serverName
            ? { ...server, hasBearerToken: false, authStatus: "missing" }
            : server,
        ),
      };
      emitMcp();
      return mcpSnapshot;
    },
    respondMcpApproval: async () => mcpSnapshot,
    subscribeMcpSnapshot: (listener: (snapshot: McpSnapshot) => void) => {
      mcpSnapshotListeners.add(listener);
      return () => mcpSnapshotListeners.delete(listener);
    },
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
