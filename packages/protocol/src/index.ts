import { Type, type Static } from "typebox";

declare const brand: unique symbol;

export type Brand<Value, Name extends string> = Value & {
  readonly [brand]: Name;
};

export type ServerInstanceId = Brand<string, "ServerInstanceId">;
export type SessionId = Brand<string, "SessionId">;
export type TurnId = Brand<string, "TurnId">;
export type MessageId = Brand<string, "MessageId">;
export type EventId = Brand<string, "EventId">;
export type RequestId = Brand<string, "RequestId">;

const identifier = <Identifier extends string>() =>
  Type.Unsafe<Brand<string, Identifier>>(
    Type.String({
      minLength: 1,
      maxLength: 128,
      pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
    }),
  );

export const ServerInstanceIdSchema = identifier<"ServerInstanceId">();
export const SessionIdSchema = identifier<"SessionId">();
export const TurnIdSchema = identifier<"TurnId">();
export const MessageIdSchema = identifier<"MessageId">();
export const EventIdSchema = identifier<"EventId">();
export const RequestIdSchema = identifier<"RequestId">();

const revision = () =>
  Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const strictObject = <
  const Properties extends Parameters<typeof Type.Object>[0],
>(
  properties: Properties,
) => Type.Object(properties, { additionalProperties: false });

export const ThinkingLevelSchema = Type.Union([
  Type.Literal("off"),
  Type.Literal("minimal"),
  Type.Literal("low"),
  Type.Literal("medium"),
  Type.Literal("high"),
  Type.Literal("xhigh"),
  Type.Literal("max"),
]);

export const ModelInputSchema = Type.Union([
  Type.Literal("text"),
  Type.Literal("image"),
  Type.Literal("video"),
]);

export const ApiFormatSchema = Type.Union([
  Type.Literal("anthropic-messages"),
  Type.Literal("openai-completions"),
  Type.Literal("openai-responses"),
]);

export const HealthResponseSchema = strictObject({
  status: Type.Literal("ok"),
  serverInstanceId: ServerInstanceIdSchema,
  version: Type.String({ minLength: 1, maxLength: 64 }),
  uptimeSeconds: Type.Number({ minimum: 0 }),
});

export const SessionExecutionStateSchema = Type.Union([
  Type.Literal("idle"),
  Type.Literal("running"),
  Type.Literal("aborting"),
]);

export const SessionAttentionStateSchema = Type.Union([
  Type.Literal("none"),
  Type.Literal("completed"),
  Type.Literal("error"),
  Type.Literal("interrupted"),
  Type.Literal("unknown"),
]);

export const SessionPromptModeSchema = Type.Union([
  Type.Literal("queue"),
  Type.Literal("interrupt"),
]);

export const SessionPromptDispatchSchema = Type.Union([
  Type.Literal("direct"),
  Type.Literal("queued"),
]);

export const SessionPromptQueueStatusSchema = Type.Union([
  Type.Literal("queued"),
  Type.Literal("running"),
  Type.Literal("completed"),
  Type.Literal("failed"),
  Type.Literal("interrupted"),
  Type.Literal("unknown"),
]);

export const SessionPromptQueueItemSchema = strictObject({
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  message: Type.String({ minLength: 1, maxLength: 1_000_000 }),
  mode: SessionPromptModeSchema,
  status: SessionPromptQueueStatusSchema,
  createdAt: Type.String({ minLength: 1, maxLength: 64 }),
  updatedAt: Type.String({ minLength: 1, maxLength: 64 }),
  errorMessage: Type.Optional(Type.String({ maxLength: 4096 })),
});

export const SessionQueueUpdatedPayloadSchema = strictObject({
  sessionId: SessionIdSchema,
  items: Type.Array(SessionPromptQueueItemSchema, { maxItems: 1000 }),
});

export const SessionSummarySchema = strictObject({
  id: SessionIdSchema,
  title: Type.String({ minLength: 1, maxLength: 500 }),
  cwd: Type.String({ minLength: 1, maxLength: 4096 }),
  updatedAt: Type.String({ minLength: 1, maxLength: 64 }),
  isStreaming: Type.Boolean(),
  executionState: Type.Optional(SessionExecutionStateSchema),
  attentionState: Type.Optional(SessionAttentionStateSchema),
  activeTurnId: Type.Optional(TurnIdSchema),
  attentionTurnId: Type.Optional(TurnIdSchema),
});

export const SkillScopeSchema = Type.Union([
  Type.Literal("user"),
  Type.Literal("application"),
]);

export const SkillDescriptorSchema = strictObject({
  id: Type.String({
    minLength: 1,
    maxLength: 256,
    pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
  }),
  scope: SkillScopeSchema,
  name: Type.String({ minLength: 1, maxLength: 128 }),
  description: Type.String({ minLength: 1, maxLength: 4096 }),
  filePath: Type.String({ minLength: 1, maxLength: 4096 }),
  enabled: Type.Boolean(),
});

export const SkillGroupSchema = strictObject({
  scope: SkillScopeSchema,
  rootPath: Type.String({ minLength: 1, maxLength: 4096 }),
  skills: Type.Array(SkillDescriptorSchema, { maxItems: 1000 }),
});

export const SkillCatalogSchema = strictObject({
  groups: Type.Array(SkillGroupSchema, { minItems: 2, maxItems: 2 }),
});

export const PaginatedSessionSummarySchema = strictObject({
  items: Type.Array(SessionSummarySchema, { maxItems: 100 }),
  nextCursor: Type.Union([
    Type.String({ minLength: 1, maxLength: 512 }),
    Type.Null(),
  ]),
});

export const FolderSuggestionSchema = strictObject({
  suggestedFolder: Type.String({ minLength: 1, maxLength: 4096 }),
});

export const AgentSettingsSchema = Type.Record(
  Type.String({ minLength: 1, maxLength: 256 }),
  Type.Union([Type.Boolean(), Type.String({ maxLength: 4096 })]),
);

export const EnvironmentCheckIdSchema = Type.Union([
  Type.Literal("node"),
  Type.Literal("pi"),
  Type.Literal("rg"),
  Type.Literal("fd"),
]);

export const EnvironmentCheckFailureCodeSchema = Type.Union([
  Type.Literal("not-found"),
  Type.Literal("non-zero-exit"),
  Type.Literal("timeout"),
  Type.Literal("version-too-old"),
  Type.Literal("invalid-version"),
  Type.Literal("execution-error"),
]);

export const EnvironmentCheckResultSchema = Type.Union([
  strictObject({
    id: EnvironmentCheckIdSchema,
    status: Type.Literal("available"),
    version: Type.String({ minLength: 1, maxLength: 64 }),
  }),
  strictObject({
    id: EnvironmentCheckIdSchema,
    status: Type.Literal("invalid"),
    reasonCode: EnvironmentCheckFailureCodeSchema,
    version: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  }),
]);

export const EnvironmentIntegrityResponseSchema = strictObject({
  checkedAt: Type.String({ minLength: 1, maxLength: 64 }),
  items: Type.Array(EnvironmentCheckResultSchema, {
    minItems: 4,
    maxItems: 4,
  }),
});

export const PI_BUILTIN_TOOLS = [
  { name: "read", settingKey: "pi-tool-read", defaultEnabled: true },
  { name: "bash", settingKey: "pi-tool-bash", defaultEnabled: true },
  {
    name: "powershell",
    settingKey: "pi-tool-powershell",
    defaultEnabled: false,
  },
  { name: "edit", settingKey: "pi-tool-edit", defaultEnabled: true },
  { name: "write", settingKey: "pi-tool-write", defaultEnabled: true },
  { name: "grep", settingKey: "pi-tool-grep", defaultEnabled: false },
  { name: "find", settingKey: "pi-tool-find", defaultEnabled: false },
  { name: "ls", settingKey: "pi-tool-ls", defaultEnabled: false },
] as const;

export type PiBuiltinToolName = (typeof PI_BUILTIN_TOOLS)[number]["name"];

function readBooleanSetting(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

export function getEnabledPiBuiltinTools(
  settings: Readonly<Record<string, unknown>>,
): PiBuiltinToolName[] {
  return PI_BUILTIN_TOOLS.filter(({ settingKey, defaultEnabled }) => {
    return readBooleanSetting(settings[settingKey], defaultEnabled);
  }).map(({ name }) => name);
}

export const AgentProviderAuthSchema = strictObject({
  apiKey: Type.Boolean(),
  oauth: Type.Boolean(),
});

export const AgentProviderConfigSchema = strictObject({
  baseUrl: Type.String({ minLength: 1, maxLength: 2048 }),
  modelsUrl: Type.String({ minLength: 1, maxLength: 2048 }),
  apiFormat: ApiFormatSchema,
  authHeaderName: Type.String({ minLength: 1, maxLength: 256 }),
});

export const AgentProviderPresetSchema = strictObject({
  id: Type.String({ minLength: 1, maxLength: 128 }),
  name: Type.String({ minLength: 1, maxLength: 256 }),
  auth: AgentProviderAuthSchema,
});

export const AgentProviderSchema = strictObject({
  id: Type.String({ minLength: 1, maxLength: 128 }),
  name: Type.String({ minLength: 1, maxLength: 256 }),
  alias: Type.String({ maxLength: 256 }),
  isBuiltin: Type.Boolean(),
  enabled: Type.Boolean(),
  auth: AgentProviderAuthSchema,
  status: Type.Union([
    Type.Literal("ready"),
    Type.Literal("not_configured"),
    Type.Literal("error"),
    Type.Literal("disabled"),
  ]),
  credentialType: Type.Union([
    Type.Literal("api_key"),
    Type.Literal("oauth"),
    Type.Null(),
  ]),
  modelCount: Type.Integer({ minimum: 0 }),
  availableModelCount: Type.Integer({ minimum: 0 }),
  enabledModelCount: Type.Integer({ minimum: 0 }),
  config: Type.Optional(AgentProviderConfigSchema),
  refreshError: Type.Optional(Type.String({ maxLength: 4096 })),
  lastRefreshAt: Type.Optional(Type.Integer({ minimum: 0 })),
});

export const AgentModelSchema = strictObject({
  providerId: Type.String({ minLength: 1, maxLength: 128 }),
  id: Type.String({ minLength: 1, maxLength: 256 }),
  name: Type.String({ minLength: 1, maxLength: 256 }),
  alias: Type.String({ maxLength: 256 }),
  api: Type.String({ minLength: 1, maxLength: 128 }),
  reasoning: Type.Boolean(),
  thinkingLevels: Type.Array(ThinkingLevelSchema),
  defaultThinking: ThinkingLevelSchema,
  input: Type.Array(ModelInputSchema),
  contextWindow: Type.Integer({ minimum: 1 }),
  maxTokens: Type.Integer({ minimum: 1 }),
  source: Type.Union([
    Type.Literal("builtin"),
    Type.Literal("remote"),
    Type.Literal("manual"),
  ]),
  enabled: Type.Boolean(),
  unavailable: Type.Boolean(),
});

export const ModelOrderModeSchema = Type.Union([
  Type.Literal("manual"),
  Type.Literal("automatic"),
]);

export const AgentModelOrderSchema = strictObject({
  mode: ModelOrderModeSchema,
  manual: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
    uniqueItems: true,
    maxItems: 1000,
  }),
  automatic: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
    uniqueItems: true,
    maxItems: 1000,
  }),
});

export const AgentModelCatalogSchema = strictObject({
  providers: Type.Array(AgentProviderSchema),
  providerPresets: Type.Array(AgentProviderPresetSchema),
  models: Type.Array(AgentModelSchema),
  availableModels: Type.Array(AgentModelSchema),
  modelOrderByProvider: Type.Optional(
    Type.Record(
      Type.String({ minLength: 1, maxLength: 128 }),
      AgentModelOrderSchema,
    ),
  ),
});

export const RuntimeSnapshotSchema = strictObject({
  activeSessionIds: Type.Array(SessionIdSchema, { uniqueItems: true }),
});

export const AuthSessionResponseSchema = strictObject({
  authenticated: Type.Literal(true),
  sessionToken: Type.Optional(Type.String()),
});

export const AppSnapshotSchema = strictObject({
  serverInstanceId: ServerInstanceIdSchema,
  stateRevision: revision(),
  eventSequence: revision(),
  recentSessions: PaginatedSessionSummarySchema,
  settings: AgentSettingsSchema,
  modelCatalog: AgentModelCatalogSchema,
  runtime: RuntimeSnapshotSchema,
});

export const SessionToolCallSchema = strictObject({
  id: Type.String({ maxLength: 256 }),
  name: Type.String({ maxLength: 256 }),
  arguments: Type.Optional(Type.String({ maxLength: 10_000_000 })),
  output: Type.String({ maxLength: 10_000_000 }),
  isError: Type.Boolean(),
});

export const SessionTimelineItemSchema = Type.Union([
  strictObject({
    type: Type.Literal("thinking"),
    content: Type.String({ maxLength: 10_000_000 }),
  }),
  strictObject({
    type: Type.Literal("text"),
    content: Type.String({ maxLength: 10_000_000 }),
  }),
  strictObject({
    type: Type.Literal("tool"),
    tool: SessionToolCallSchema,
  }),
]);

export const SessionLiveTurnStatusSchema = Type.Union([
  Type.Literal("running"),
  Type.Literal("completed"),
  Type.Literal("error"),
  Type.Literal("interrupted"),
  Type.Literal("unknown"),
]);

export const SessionLiveTurnSchema = strictObject({
  turnId: TurnIdSchema,
  prompt: Type.String({ maxLength: 1_000_000 }),
  status: SessionLiveTurnStatusSchema,
  content: Type.String({ maxLength: 10_000_000 }),
  thinking: Type.String({ maxLength: 10_000_000 }),
  tools: Type.Array(SessionToolCallSchema),
  timeline: Type.Optional(Type.Array(SessionTimelineItemSchema)),
  error: Type.Optional(Type.String({ maxLength: 4096 })),
});

export const SessionMessageSchema = strictObject({
  role: Type.Union([Type.Literal("user"), Type.Literal("assistant")]),
  content: Type.String({ maxLength: 10_000_000 }),
  createdAt: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  tools: Type.Optional(Type.Array(SessionToolCallSchema)),
  timeline: Type.Optional(Type.Array(SessionTimelineItemSchema)),
  stopReason: Type.Optional(Type.String({ maxLength: 128 })),
  errorMessage: Type.Optional(Type.String({ maxLength: 4096 })),
});

export const SessionHistorySchema = strictObject({
  messages: Type.Array(SessionMessageSchema),
});

export const SessionSelectedModelSchema = strictObject({
  provider: Type.String({ minLength: 1, maxLength: 128 }),
  id: Type.String({ minLength: 1, maxLength: 256 }),
  name: Type.String({ minLength: 1, maxLength: 256 }),
  reasoning: Type.Boolean(),
  thinkingLevels: Type.Array(ThinkingLevelSchema),
  input: Type.Array(ModelInputSchema),
});

export const SessionSnapshotSchema = strictObject({
  id: SessionIdSchema,
  title: Type.String({ minLength: 1, maxLength: 500 }),
  cwd: Type.String({ minLength: 1, maxLength: 4096 }),
  history: SessionHistorySchema,
  model: Type.Union([SessionSelectedModelSchema, Type.Null()]),
  thinkingLevel: Type.Union([
    ThinkingLevelSchema,
    Type.Literal(""),
    Type.Null(),
  ]),
  isStreaming: Type.Boolean(),
  updatedAt: Type.String({ minLength: 1, maxLength: 64 }),
  executionState: Type.Optional(SessionExecutionStateSchema),
  attentionState: Type.Optional(SessionAttentionStateSchema),
  activeTurnId: Type.Optional(TurnIdSchema),
  attentionTurnId: Type.Optional(TurnIdSchema),
  queue: Type.Array(SessionPromptQueueItemSchema, { maxItems: 1000 }),
  liveTurn: Type.Optional(SessionLiveTurnSchema),
});

export const AgentMessageUpdateSchema = strictObject({
  type: Type.Literal("message_update"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: MessageIdSchema,
  eventId: EventIdSchema,
  assistantMessageEvent: strictObject({
    type: Type.Union([
      Type.Literal("text_delta"),
      Type.Literal("thinking_delta"),
    ]),
    delta: Type.String({ maxLength: 1_000_000 }),
  }),
});

export const AgentAssistantMessageEndSchema = strictObject({
  type: Type.Literal("assistant_message_end"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: MessageIdSchema,
  eventId: EventIdSchema,
  content: Type.String({ maxLength: 10_000_000 }),
  stopReason: Type.String({ maxLength: 128 }),
  errorMessage: Type.Optional(Type.String({ maxLength: 4096 })),
});

export const AgentToolExecutionStartSchema = strictObject({
  type: Type.Literal("tool_execution_start"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: MessageIdSchema,
  eventId: EventIdSchema,
  toolCallId: Type.String({ maxLength: 256 }),
  toolName: Type.String({ maxLength: 256 }),
  arguments: Type.Optional(Type.String({ maxLength: 10_000_000 })),
});

export const AgentToolExecutionUpdateSchema = strictObject({
  type: Type.Literal("tool_execution_update"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: MessageIdSchema,
  eventId: EventIdSchema,
  toolCallId: Type.String({ maxLength: 256 }),
  toolName: Type.String({ maxLength: 256 }),
  arguments: Type.Optional(Type.String({ maxLength: 10_000_000 })),
  partialResult: Type.String({ maxLength: 10_000_000 }),
});

export const AgentToolExecutionEndSchema = strictObject({
  type: Type.Literal("tool_execution_end"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: MessageIdSchema,
  eventId: EventIdSchema,
  toolCallId: Type.String({ maxLength: 256 }),
  toolName: Type.String({ maxLength: 256 }),
  arguments: Type.Optional(Type.String({ maxLength: 10_000_000 })),
  result: Type.String({ maxLength: 10_000_000 }),
  isError: Type.Boolean(),
});

export const AgentStartSchema = strictObject({
  type: Type.Literal("agent_start"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  eventId: EventIdSchema,
});

export const AgentEndSchema = strictObject({
  type: Type.Literal("agent_end"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  eventId: EventIdSchema,
});

export const AgentRetrySchema = strictObject({
  type: Type.Literal("agent_retry"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: Type.Optional(MessageIdSchema),
  eventId: EventIdSchema,
  attempt: Type.Integer({ minimum: 1, maximum: 100 }),
  maxAttempts: Type.Integer({ minimum: 1, maximum: 100 }),
  delayMs: Type.Integer({ minimum: 0, maximum: 60000 }),
  errorMessage: Type.String({ maxLength: 4096 }),
});

export const AgentErrorSchema = strictObject({
  type: Type.Literal("agent_error"),
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  messageId: Type.Optional(MessageIdSchema),
  eventId: EventIdSchema,
  code: Type.String({ minLength: 1, maxLength: 128 }),
  message: Type.String({ minLength: 1, maxLength: 4096 }),
});

export const AgentEventSchema = Type.Union([
  AgentMessageUpdateSchema,
  AgentAssistantMessageEndSchema,
  AgentToolExecutionStartSchema,
  AgentToolExecutionUpdateSchema,
  AgentToolExecutionEndSchema,
  AgentStartSchema,
  AgentEndSchema,
  AgentErrorSchema,
  AgentRetrySchema,
]);

const eventMetadata = {
  serverInstanceId: ServerInstanceIdSchema,
  sequence: revision(),
  stateRevision: revision(),
  eventId: EventIdSchema,
};

export const ServerEventSchema = Type.Union([
  strictObject({
    ...eventMetadata,
    type: Type.Literal("session.updated"),
    payload: SessionSummarySchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("session.queue.updated"),
    payload: SessionQueueUpdatedPayloadSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("runtime.updated"),
    payload: RuntimeSnapshotSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("agent.event"),
    payload: AgentEventSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("model.catalog.updated"),
    payload: AgentModelCatalogSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("settings.updated"),
    payload: AgentSettingsSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("skills.updated"),
    payload: SkillCatalogSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("model.auth_prompt"),
    payload: strictObject({
      requestId: Type.String({ minLength: 1, maxLength: 128 }),
      promptId: Type.String({ minLength: 1, maxLength: 128 }),
      prompt: strictObject({
        type: Type.String({ minLength: 1, maxLength: 64 }),
        message: Type.String({ minLength: 1, maxLength: 4096 }),
        placeholder: Type.Optional(Type.String({ maxLength: 1024 })),
        options: Type.Optional(
          Type.Array(
            strictObject({
              value: Type.String({ minLength: 1, maxLength: 256 }),
              label: Type.String({ minLength: 1, maxLength: 256 }),
            }),
          ),
        ),
      }),
    }),
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("model.auth_event"),
    payload: strictObject({
      requestId: Type.String({ minLength: 1, maxLength: 128 }),
      event: Type.Unknown(),
    }),
  }),
]);

export const RecentEventsResponseSchema = strictObject({
  serverInstanceId: ServerInstanceIdSchema,
  replayable: Type.Boolean(),
  events: Type.Array(ServerEventSchema, { maxItems: 500 }),
});

export const OfficialCommandSchema = Type.Union([
  strictObject({
    type: Type.Literal("session.create"),
    sessionId: Type.Optional(SessionIdSchema),
    title: Type.String({ minLength: 1, maxLength: 500 }),
    cwd: Type.String({ minLength: 1, maxLength: 4096 }),
    prompt: Type.Optional(Type.String({ maxLength: 1_000_000 })),
    provider: Type.Optional(Type.String({ maxLength: 128 })),
    model: Type.Optional(Type.String({ maxLength: 256 })),
    thinkingLevel: Type.Optional(ThinkingLevelSchema),
  }),
  strictObject({
    type: Type.Literal("session.open"),
    sessionId: SessionIdSchema,
    cwd: Type.String({ minLength: 1, maxLength: 4096 }),
    provider: Type.Optional(Type.String({ maxLength: 128 })),
    model: Type.Optional(Type.String({ maxLength: 256 })),
    thinkingLevel: Type.Optional(ThinkingLevelSchema),
  }),
  strictObject({
    type: Type.Literal("session.prompt.enqueue"),
    sessionId: SessionIdSchema,
    turnId: TurnIdSchema,
    message: Type.String({ minLength: 1, maxLength: 1_000_000 }),
    mode: Type.Optional(SessionPromptModeSchema),
  }),
  strictObject({
    type: Type.Literal("session.prompt.delete"),
    sessionId: SessionIdSchema,
    turnId: TurnIdSchema,
  }),
  strictObject({
    type: Type.Literal("session.abort"),
    sessionId: SessionIdSchema,
  }),
  strictObject({
    type: Type.Literal("session.mark-read"),
    sessionId: SessionIdSchema,
    turnId: Type.Optional(TurnIdSchema),
  }),
  strictObject({
    type: Type.Literal("session.delete"),
    sessionId: SessionIdSchema,
  }),
  strictObject({
    type: Type.Literal("session.runtime.update"),
    sessionId: SessionIdSchema,
    provider: Type.Optional(Type.String({ maxLength: 128 })),
    model: Type.Optional(Type.String({ maxLength: 256 })),
    thinkingLevel: Type.Optional(ThinkingLevelSchema),
  }),
  strictObject({
    type: Type.Literal("settings.update"),
    settings: AgentSettingsSchema,
  }),
  strictObject({
    type: Type.Literal("skill.set-enabled"),
    skillId: Type.String({
      minLength: 1,
      maxLength: 256,
      pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
    }),
    enabled: Type.Boolean(),
  }),
  strictObject({
    type: Type.Literal("model.catalog.refresh"),
    providerId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  }),
  strictObject({
    type: Type.Literal("model.provider.add_builtin"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.delete_builtin"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.set_api_key"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
    apiKey: Type.String({ minLength: 1, maxLength: 8192 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.get_api_key"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.get_api_key_length"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.login"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.logout"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.save_custom"),
    config: strictObject({
      providerId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
      name: Type.String({ minLength: 1, maxLength: 256 }),
      alias: Type.Optional(Type.String({ maxLength: 256 })),
      baseUrl: Type.String({ minLength: 1, maxLength: 2048 }),
      modelsUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
      apiFormat: ApiFormatSchema,
      authHeaderName: Type.Optional(Type.String({ maxLength: 256 })),
    }),
  }),
  strictObject({
    type: Type.Literal("model.provider.delete_custom"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("model.provider.set_enabled"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
    enabled: Type.Boolean(),
  }),
  strictObject({
    type: Type.Literal("model.provider.set_order"),
    providerIds: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
      uniqueItems: true,
      maxItems: 1000,
    }),
  }),
  strictObject({
    type: Type.Literal("model.provider.set_model_order"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
    mode: ModelOrderModeSchema,
    manual: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
      uniqueItems: true,
      maxItems: 1000,
    }),
    automatic: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
      uniqueItems: true,
      maxItems: 1000,
    }),
  }),
  strictObject({
    type: Type.Literal("model.save_model"),
    config: strictObject({
      providerId: Type.String({ minLength: 1, maxLength: 128 }),
      id: Type.String({ minLength: 1, maxLength: 256 }),
      name: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
      alias: Type.Optional(Type.String({ maxLength: 256 })),
      api: Type.Optional(Type.String({ maxLength: 128 })),
      reasoning: Type.Optional(Type.Boolean()),
      thinkingLevels: Type.Optional(Type.Array(ThinkingLevelSchema)),
      defaultThinking: Type.Optional(ThinkingLevelSchema),
      input: Type.Optional(Type.Array(ModelInputSchema)),
      contextWindow: Type.Optional(Type.Integer({ minimum: 1 })),
      maxTokens: Type.Optional(Type.Integer({ minimum: 1 })),
      enabled: Type.Optional(Type.Boolean()),
    }),
  }),
  strictObject({
    type: Type.Literal("model.delete_model"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
    modelId: Type.String({ minLength: 1, maxLength: 256 }),
  }),
  strictObject({
    type: Type.Literal("model.set_model_enabled"),
    providerId: Type.String({ minLength: 1, maxLength: 128 }),
    modelId: Type.String({ minLength: 1, maxLength: 256 }),
    enabled: Type.Boolean(),
  }),
  strictObject({
    type: Type.Literal("model.auth_prompt_response"),
    promptId: Type.String({ minLength: 1, maxLength: 128 }),
    value: Type.Optional(Type.String({ maxLength: 8192 })),
    cancelled: Type.Optional(Type.Boolean()),
  }),
]);

export const CommandEnvelopeSchema = strictObject({
  clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
  command: OfficialCommandSchema,
});

export const CommandReceiptSchema = Type.Union([
  strictObject({
    clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
    state: Type.Literal("accepted"),
    acceptedRevision: revision(),
  }),
  strictObject({
    clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
    state: Type.Literal("succeeded"),
    acceptedRevision: revision(),
    result: Type.Optional(Type.Unknown()),
  }),
  strictObject({
    clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
    state: Type.Union([Type.Literal("failed"), Type.Literal("unknown")]),
    acceptedRevision: revision(),
    error: strictObject({
      code: Type.String({ minLength: 1, maxLength: 128 }),
      message: Type.String({ minLength: 1, maxLength: 4096 }),
    }),
  }),
]);

export const PublicErrorCodeSchema = Type.Union([
  Type.Literal("UNAUTHORIZED"),
  Type.Literal("NOT_FOUND"),
  Type.Literal("VALIDATION_ERROR"),
  Type.Literal("CONFLICT"),
  Type.Literal("RATE_LIMITED"),
  Type.Literal("PAYLOAD_TOO_LARGE"),
  Type.Literal("INTERNAL_ERROR"),
]);

export const ErrorEnvelopeSchema = strictObject({
  error: strictObject({
    code: PublicErrorCodeSchema,
    message: Type.String({ minLength: 1, maxLength: 500 }),
    requestId: RequestIdSchema,
  }),
});

export type ThinkingLevel = Static<typeof ThinkingLevelSchema>;
export type ModelInput = Static<typeof ModelInputSchema>;
export type ApiFormat = Static<typeof ApiFormatSchema>;
export type HealthResponse = Static<typeof HealthResponseSchema>;
export type SessionSummary = Static<typeof SessionSummarySchema>;
export type SkillScope = Static<typeof SkillScopeSchema>;
export type SkillDescriptor = Static<typeof SkillDescriptorSchema>;
export type SkillGroup = Static<typeof SkillGroupSchema>;
export type SkillCatalog = Static<typeof SkillCatalogSchema>;
export type PaginatedSessionSummary = Static<
  typeof PaginatedSessionSummarySchema
>;
export type FolderSuggestion = Static<typeof FolderSuggestionSchema>;
export type AgentSettings = Static<typeof AgentSettingsSchema>;
export type EnvironmentCheckId = Static<typeof EnvironmentCheckIdSchema>;
export type EnvironmentCheckFailureCode = Static<
  typeof EnvironmentCheckFailureCodeSchema
>;
export type EnvironmentCheckResult = Static<
  typeof EnvironmentCheckResultSchema
>;
export type EnvironmentIntegrityResponse = Static<
  typeof EnvironmentIntegrityResponseSchema
>;
export type AgentProviderAuth = Static<typeof AgentProviderAuthSchema>;
export type AgentProviderConfig = Static<typeof AgentProviderConfigSchema>;
export type AgentProviderPreset = Static<typeof AgentProviderPresetSchema>;
export type AgentProvider = Static<typeof AgentProviderSchema>;
export type AgentModel = Static<typeof AgentModelSchema>;
export type ModelOrderMode = Static<typeof ModelOrderModeSchema>;
export type AgentModelOrder = Static<typeof AgentModelOrderSchema>;
export type AgentModelCatalog = Static<typeof AgentModelCatalogSchema>;
export type RuntimeSnapshot = Static<typeof RuntimeSnapshotSchema>;
export type AuthSessionResponse = Static<typeof AuthSessionResponseSchema>;
export type AppSnapshot = Static<typeof AppSnapshotSchema>;
export type SessionToolCall = Static<typeof SessionToolCallSchema>;
export type SessionTimelineItem = Static<typeof SessionTimelineItemSchema>;
export type SessionExecutionState = Static<typeof SessionExecutionStateSchema>;
export type SessionAttentionState = Static<typeof SessionAttentionStateSchema>;
export type SessionPromptMode = Static<typeof SessionPromptModeSchema>;
export type SessionPromptDispatch = Static<typeof SessionPromptDispatchSchema>;
export type SessionPromptQueueStatus = Static<
  typeof SessionPromptQueueStatusSchema
>;
export type SessionPromptQueueItem = Static<
  typeof SessionPromptQueueItemSchema
>;
export type SessionQueueUpdatedPayload = Static<
  typeof SessionQueueUpdatedPayloadSchema
>;
export type SessionLiveTurnStatus = Static<typeof SessionLiveTurnStatusSchema>;
export type SessionLiveTurn = Static<typeof SessionLiveTurnSchema>;
export type SessionMessage = Static<typeof SessionMessageSchema>;
export type SessionHistory = Static<typeof SessionHistorySchema>;
export type SessionSelectedModel = Static<typeof SessionSelectedModelSchema>;
export type SessionSnapshot = Static<typeof SessionSnapshotSchema>;
export type AgentEvent = Static<typeof AgentEventSchema>;
export type ServerEvent = Static<typeof ServerEventSchema>;
export type RecentEventsResponse = Static<typeof RecentEventsResponseSchema>;
export type OfficialCommand = Static<typeof OfficialCommandSchema>;
export type CommandEnvelope = Static<typeof CommandEnvelopeSchema>;
export type CommandReceipt = Static<typeof CommandReceiptSchema>;
export type PublicErrorCode = Static<typeof PublicErrorCodeSchema>;
export type ErrorEnvelope = Static<typeof ErrorEnvelopeSchema>;
