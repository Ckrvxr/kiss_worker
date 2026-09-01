import type {
  EnvironmentCheckFailureCode,
  EnvironmentCheckId,
  EnvironmentCheckResult,
  EnvironmentIntegrityResponse,
  EnvironmentMaintenanceStatus,
  ContextSnapshot,
  ContextPromptModuleId,
  McpAuthMode,
  McpAuthStatus,
  McpLifecycle,
  McpServerConfig,
  McpServerSnapshot,
  McpServerStatus,
  McpSnapshot,
  McpTool,
  McpToolExposure,
  ReverseProxyStatus,
  RemoteDevice,
  RemotePairingResponse,
  RemoteStatus,
  SessionAttentionState,
  SessionExecutionState,
  SessionPromptDispatch,
  SessionLiveTurn,
  SessionPromptMode,
  SessionPromptQueueItem,
  SessionSelectedModel,
  SessionTimelineItem,
  ScheduledExecution,
  ScheduledTask,
  ScheduledTaskSchedule,
  ScheduledTaskStatus,
  ScheduledTasksResponse,
  SkillCatalog,
  StorageLocation,
  StorageLocationKind,
  StorageInfoResponse,
  StatisticsResponse,
  UpdateStatus,
} from "@kiss-worker/protocol";

export type {
  EnvironmentCheckFailureCode,
  EnvironmentCheckId,
  EnvironmentCheckResult,
  EnvironmentIntegrityResponse,
  EnvironmentMaintenanceStatus,
  ContextSnapshot,
  ContextPromptModuleId,
  McpAuthMode,
  McpAuthStatus,
  McpLifecycle,
  McpServerConfig,
  McpServerSnapshot,
  McpServerStatus,
  McpSnapshot,
  McpTool,
  McpToolExposure,
  ReverseProxyStatus,
  RemoteDevice,
  RemotePairingResponse,
  RemoteStatus,
  SessionAttentionState,
  SessionExecutionState,
  SessionPromptDispatch,
  SessionLiveTurn,
  SessionPromptMode,
  SessionPromptQueueItem,
  SessionSelectedModel,
  SessionTimelineItem,
  ScheduledExecution,
  ScheduledTask,
  ScheduledTaskSchedule,
  ScheduledTaskStatus,
  ScheduledTasksResponse,
  SkillCatalog,
  StorageLocation,
  StorageLocationKind,
  StorageInfoResponse,
  StatisticsResponse,
  UpdateStatus,
};

export type AgentSessionState = "ready" | "running" | "stopped" | "error";

export type AgentHistoryTool = {
  id: string;
  name: string;
  arguments?: string;
  output: string;
  isError: boolean;
};

export type AgentHistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  tools: AgentHistoryTool[];
  timeline?: SessionTimelineItem[];
  status: "completed" | "error" | "interrupted" | "unknown";
  error?: string;
};

export type AgentSessionHistory = {
  messages: AgentHistoryMessage[];
};

export type AgentSession = {
  sessionId: string;
  projectPath: string;
  state: AgentSessionState;
  history?: AgentSessionHistory;
  executionState?: SessionExecutionState;
  attentionState?: SessionAttentionState;
  activeTurnId?: string;
  attentionTurnId?: string;
  liveTurn?: SessionLiveTurn;
  queue?: SessionPromptQueueItem[];
  selectedModel?: SessionSelectedModel;
  thinkingLevel?: ThinkingLevel;
};

export type AgentSessionQueueUpdate = {
  sessionId: string;
  items: SessionPromptQueueItem[];
};

export type AgentSessionRecord = {
  id: string;
  title: string;
  prompt: string;
  folderPath: string;
  status: "recent";
  executionState?: SessionExecutionState;
  attentionState?: SessionAttentionState;
  activeTurnId?: string;
  attentionTurnId?: string;
};

export type AgentSettingsValue = string | boolean;
export type AgentSettings = Record<string, AgentSettingsValue>;

export type ThinkingLevel =
  "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type McpAuthStartResult = {
  requiresUserAction?: boolean;
  authorizationUrl?: string;
  message?: string;
  snapshot?: McpSnapshot;
};

export type ModelApiFormat =
  | "anthropic-messages"
  | "openai-completions"
  | "openai-responses"
  | (string & {});

export type AgentModelInput = "text" | "image" | "video";
export type AgentModelAvailability =
  "available" | "unauthenticated" | "not_found";
export type AgentModelSource = "builtin" | "remote" | "manual";

export type AgentModel = {
  providerId?: string;
  provider?: string;
  id: string;
  name: string;
  alias: string;
  api: ModelApiFormat;
  reasoning: boolean;
  thinkingLevels: ThinkingLevel[];
  defaultThinking: ThinkingLevel;
  input: AgentModelInput[];
  output?: "text"[];
  contextWindow: number;
  maxTokens: number;
  enabled: boolean;
  unavailable?: boolean;
  availability?: AgentModelAvailability;
  source: AgentModelSource;
};

export type AgentModelOrderMode = "manual" | "automatic";

export type AgentModelOrder = {
  mode: AgentModelOrderMode;
  manual: string[];
  automatic: string[];
};

export type AgentProviderConfig = {
  baseUrl: string;
  modelsUrl: string;
  apiFormat: ModelApiFormat;
  authHeaderName: string;
};

export type AgentProvider = {
  id: string;
  name: string;
  alias: string;
  isBuiltin: boolean;
  enabled: boolean;
  auth: { apiKey: boolean; oauth: boolean };
  status: "ready" | "not_configured" | "error" | "disabled";
  credentialType: "api_key" | "oauth" | null;
  modelCount: number;
  availableModelCount: number;
  enabledModelCount: number;
  config?: AgentProviderConfig;
  refreshError?: string;
  lastRefreshAt?: number;
};

export type AgentProviderPreset = {
  id: string;
  name: string;
  auth: { apiKey: boolean; oauth: boolean };
};

export type AgentModelCatalog = {
  providers: AgentProvider[];
  /** Built-in providers available for explicit, one-at-a-time activation. */
  providerPresets: AgentProviderPreset[];
  models: AgentModel[];
  availableModels: AgentModel[];
  modelOrderByProvider?: Record<string, AgentModelOrder>;
};

export type AgentProviderConfigInput = {
  providerId?: string;
  name: string;
  baseUrl: string;
  modelsUrl?: string;
  apiFormat: ModelApiFormat;
  authHeaderName?: string;
};

export type AgentModelConfigInput = {
  providerId: string;
  modelId: string;
  alias?: string;
  contextWindow: number;
  maxTokens: number;
  input: AgentModelInput[];
  reasoning: boolean;
  thinkingLevels?: ThinkingLevel[];
  defaultThinking?: ThinkingLevel;
  enabled?: boolean;
};

export type AgentEvent =
  | {
      type: "session_ready";
      sessionId: string;
      eventId?: string;
      turnId?: string;
    }
  | {
      type: "agent_start";
      sessionId: string;
      eventId?: string;
      turnId?: string;
    }
  | {
      type: "text_delta";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      delta: string;
    }
  | {
      type: "thinking_delta";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      delta: string;
    }
  | {
      type: "assistant_final";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      content: string;
    }
  | {
      type: "tool_start";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      toolCallId: string;
      toolName: string;
      arguments?: string;
    }
  | {
      type: "tool_update";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      toolCallId: string;
      toolName: string;
      arguments?: string;
      output: string;
    }
  | {
      type: "tool_end";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      toolCallId: string;
      toolName: string;
      arguments?: string;
      output: string;
      isError: boolean;
    }
  | {
      type: "agent_end";
      sessionId: string;
      eventId?: string;
      turnId?: string;
    }
  | {
      type: "agent_error";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      code: string;
      message: string;
    }
  | {
      type: "agent_retry";
      sessionId: string;
      eventId?: string;
      turnId?: string;
      messageId?: string;
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      errorMessage: string;
    };

export interface AgentClient {
  listSessions(): Promise<AgentSessionRecord[]>;
  suggestNewSessionFolder(): Promise<string>;
  saveSession(session: AgentSessionRecord): Promise<void>;
  loadSettings?(): Promise<AgentSettings>;
  saveSettings?(settings: AgentSettings): Promise<void>;
  getStatistics?(): Promise<StatisticsResponse>;
  getContextSnapshot?(): Promise<ContextSnapshot>;
  saveAgentsFile?(input: { content: string }): Promise<ContextSnapshot>;
  savePromptModule?(input: {
    moduleId: ContextPromptModuleId;
    content: string;
  }): Promise<ContextSnapshot>;
  restorePromptModule?(
    moduleId: ContextPromptModuleId,
  ): Promise<ContextSnapshot>;
  restoreAllPromptModules?(): Promise<ContextSnapshot>;
  getEnvironmentIntegrity?(): Promise<EnvironmentIntegrityResponse>;
  getStorageInfo?(): Promise<StorageInfoResponse>;
  getUpdateStatus?(): Promise<UpdateStatus>;
  getEnvironmentMaintenance?(): Promise<EnvironmentMaintenanceStatus>;
  repairEnvironment?(): Promise<EnvironmentMaintenanceStatus>;
  getReverseProxyStatus?(): Promise<ReverseProxyStatus>;
  getRemoteStatus?(): Promise<RemoteStatus>;
  createRemotePairing?(): Promise<RemotePairingResponse>;
  renameRemoteDevice?(input: {
    deviceId: string;
    name: string;
  }): Promise<RemoteStatus>;
  revokeRemoteDevice?(deviceId: string): Promise<RemoteStatus>;
  getScheduledTasks?(): Promise<ScheduledTasksResponse>;
  createScheduledTask?(input: {
    taskId?: string;
    title: string;
    instruction: string;
    cwd: string;
    schedule: ScheduledTaskSchedule;
  }): Promise<ScheduledTask>;
  updateScheduledTask?(input: {
    taskId: string;
    title: string;
    instruction: string;
    cwd: string;
    schedule: ScheduledTaskSchedule;
  }): Promise<ScheduledTask>;
  setScheduledTaskStatus?(input: {
    taskId: string;
    status: Extract<ScheduledTaskStatus, "active" | "paused">;
  }): Promise<ScheduledTask>;
  deleteScheduledTask?(taskId: string): Promise<void>;
  runScheduledTask?(taskId: string): Promise<ScheduledExecution>;
  triggerScheduledTasks?(trigger: string): Promise<ScheduledExecution[]>;
  subscribeScheduledTasks?(
    listener: (snapshot: ScheduledTasksResponse) => void,
  ): () => void;
  subscribeScheduledExecutions?(
    listener: (execution: ScheduledExecution) => void,
  ): () => void;
  getSkillCatalog?(): Promise<SkillCatalog>;
  getMcpSnapshot?(): Promise<McpSnapshot>;
  replaceMcpServerJson?(input: {
    json: string;
    serverName?: string;
  }): Promise<McpSnapshot>;
  upsertMcpServer?(config: McpServerConfig): Promise<McpSnapshot>;
  removeMcpServer?(serverName: string): Promise<McpSnapshot>;
  setMcpServerEnabled?(input: {
    serverName: string;
    enabled: boolean;
  }): Promise<McpSnapshot>;
  reconnectMcpServer?(serverName: string): Promise<McpSnapshot>;
  setMcpToolExposure?(input: {
    serverName: string;
    toolName: string;
    exposure: McpToolExposure;
  }): Promise<McpSnapshot>;
  startMcpAuth?(serverName: string): Promise<McpSnapshot | McpAuthStartResult>;
  completeMcpAuth?(input: {
    serverName: string;
    input: string;
  }): Promise<McpSnapshot>;
  logoutMcpAuth?(serverName: string): Promise<McpSnapshot>;
  setMcpBearerToken?(input: {
    serverName: string;
    token: string;
  }): Promise<McpSnapshot>;
  removeMcpBearerToken?(serverName: string): Promise<McpSnapshot>;
  respondMcpApproval?(input: {
    requestId: string;
    decision: "allow_once" | "allow_for_session" | "deny" | "abstain";
  }): Promise<McpSnapshot>;
  subscribeMcpSnapshot?(listener: (snapshot: McpSnapshot) => void): () => void;
  setSkillEnabled?(input: {
    skillId: string;
    enabled: boolean;
  }): Promise<SkillCatalog>;
  subscribeSkillCatalog?(listener: (catalog: SkillCatalog) => void): () => void;
  openUserSkillsDirectory?(): Promise<void>;
  openApplicationSkillsDirectory?(): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  openSession(input: {
    sessionId: string;
    projectPath: string;
    provider?: string;
    model?: string;
    thinkingLevel?: ThinkingLevel;
  }): Promise<AgentSession>;
  prompt(input: {
    sessionId: string;
    message: string;
    /** Client-generated identity that scopes one complete agent turn. */
    turnId?: string;
    mode?: SessionPromptMode;
  }): Promise<SessionPromptDispatch | void>;
  deleteQueuedPrompt(input: {
    sessionId: string;
    turnId: string;
  }): Promise<void>;
  setModel?(input: {
    sessionId: string;
    provider: string;
    model: string;
  }): Promise<void>;
  setThinkingLevel?(input: {
    sessionId: string;
    level: ThinkingLevel;
  }): Promise<void>;
  abort(input: { sessionId: string }): Promise<void>;
  close(input: { sessionId: string }): Promise<void>;
  markSessionRead?(input: {
    sessionId: string;
    turnId?: string;
  }): Promise<void>;
  subscribe(listener: (event: AgentEvent) => void): () => void;
  subscribeSessionUpdates?(
    listener: (session: AgentSessionRecord) => void,
  ): () => void;
  subscribeSessionQueueUpdates?(
    listener: (update: AgentSessionQueueUpdate) => void,
  ): () => void;
  subscribeModelCatalog?(
    listener: (catalog: AgentModelCatalog) => void,
  ): () => void;
  getModelCatalog?(providerId?: string): Promise<AgentModelCatalog>;
  /** Activates one built-in provider and returns its refreshed catalog. */
  addBuiltinProvider?(providerId: string): Promise<AgentModelCatalog>;
  /** Removes one built-in provider from the active provider list. */
  deleteBuiltinProvider?(providerId: string): Promise<AgentModelCatalog>;
  setProviderApiKey?(input: {
    providerId: string;
    apiKey: string;
  }): Promise<AgentModelCatalog>;
  getProviderApiKeyLength?(providerId: string): Promise<number | undefined>;
  getProviderApiKey?(providerId: string): Promise<string | undefined>;
  loginProvider?(providerId: string): Promise<AgentModelCatalog>;
  logoutProvider?(providerId: string): Promise<AgentModelCatalog>;
  saveCustomProvider?(
    input: AgentProviderConfigInput,
  ): Promise<AgentModelCatalog>;
  deleteCustomProvider?(providerId: string): Promise<AgentModelCatalog>;
  setProviderEnabled?(input: {
    providerId: string;
    enabled: boolean;
  }): Promise<AgentModelCatalog>;
  setProviderOrder?(providerIds: string[]): Promise<AgentModelCatalog>;
  setModelOrder?(input: {
    providerId: string;
    mode: AgentModelOrderMode;
    manual: string[];
    automatic: string[];
  }): Promise<AgentModelCatalog>;
  saveModel?(input: AgentModelConfigInput): Promise<AgentModelCatalog>;
  deleteModel?(input: {
    providerId: string;
    modelId: string;
  }): Promise<AgentModelCatalog>;
  setModelEnabled?(input: {
    providerId: string;
    modelId: string;
    enabled: boolean;
  }): Promise<AgentModelCatalog>;
}
