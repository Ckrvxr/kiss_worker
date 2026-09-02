import { Type, type Static, type TSchema } from "typebox";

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
export type RemoteDeviceId = Brand<string, "RemoteDeviceId">;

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
export const RemoteDeviceIdSchema = identifier<"RemoteDeviceId">();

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

export const ApiMetaSchema = strictObject({
  requestId: RequestIdSchema,
});

export const ApiSuccessSchema = <Schema extends TSchema>(data: Schema) =>
  strictObject({
    data,
    meta: ApiMetaSchema,
  });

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

export const ContextFileSnapshotSchema = strictObject({
  path: Type.String({ minLength: 1, maxLength: 4096 }),
  exists: Type.Boolean(),
  content: Type.String({ maxLength: 1_000_000 }),
});

export const ContextPromptModuleIdSchema = Type.Union([
  Type.Literal("custom-base"),
  Type.Literal("identity"),
  Type.Literal("tools"),
  Type.Literal("guidelines"),
  Type.Literal("documentation"),
  Type.Literal("append"),
  Type.Literal("project-context"),
  Type.Literal("skills"),
  Type.Literal("cwd"),
]);

export const ContextPromptModuleStatusSchema = Type.Union([
  Type.Literal("default"),
  Type.Literal("custom"),
  Type.Literal("readonly"),
  Type.Literal("replaced"),
  Type.Literal("inactive"),
]);

export const ContextPromptModuleSchema = strictObject({
  id: ContextPromptModuleIdSchema,
  order: Type.Integer({ minimum: 0, maximum: 32 }),
  content: Type.String({ maxLength: 1_000_000 }),
  defaultContent: Type.String({ maxLength: 1_000_000 }),
  customContent: Type.Optional(Type.String({ maxLength: 1_000_000 })),
  editable: Type.Boolean(),
  generated: Type.Boolean(),
  active: Type.Boolean(),
  included: Type.Boolean(),
  status: ContextPromptModuleStatusSchema,
});

export const ContextPromptAssemblySchema = strictObject({
  mode: Type.Union([Type.Literal("default"), Type.Literal("custom")]),
  modules: Type.Array(ContextPromptModuleSchema, { minItems: 9, maxItems: 9 }),
});

export const ContextSnapshotSchema = strictObject({
  agentsFile: ContextFileSnapshotSchema,
  promptAssembly: ContextPromptAssemblySchema,
});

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

export const StorageLocationKindSchema = Type.Union([
  Type.Literal("database"),
  Type.Literal("pi-agent"),
  Type.Literal("sessions"),
  Type.Literal("context"),
]);

export const StorageLocationSchema = strictObject({
  kind: StorageLocationKindSchema,
  path: Type.String({ minLength: 1, maxLength: 4096 }),
  exists: Type.Boolean(),
  sizeBytes: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  fileCount: Type.Integer({ minimum: 0, maximum: 100_000 }),
  directoryCount: Type.Integer({ minimum: 0, maximum: 10_000 }),
  error: Type.Optional(Type.String({ maxLength: 512 })),
});

export const StorageInfoResponseSchema = strictObject({
  checkedAt: Type.String({ minLength: 1, maxLength: 64 }),
  locations: Type.Array(StorageLocationSchema, { minItems: 4, maxItems: 4 }),
});

export const UpdateStatusSchema = strictObject({
  currentVersion: Type.String({ minLength: 1, maxLength: 64 }),
  status: Type.Union([
    Type.Literal("unconfigured"),
    Type.Literal("up-to-date"),
    Type.Literal("available"),
    Type.Literal("error"),
  ]),
  checkedAt: Type.String({ minLength: 1, maxLength: 64 }),
  latestVersion: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  releaseUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  message: Type.Optional(Type.String({ maxLength: 512 })),
});

export const EnvironmentMaintenanceStatusSchema = strictObject({
  checkedAt: Type.String({ minLength: 1, maxLength: 64 }),
  status: Type.Union([Type.Literal("ready"), Type.Literal("error")]),
  schemaVersion: Type.Integer({ minimum: 0 }),
  expectedSchemaVersion: Type.Integer({ minimum: 0 }),
  integrity: Type.Union([Type.Literal("ok"), Type.Literal("error")]),
  message: Type.Optional(Type.String({ maxLength: 512 })),
});

export const ReverseProxyStatusSchema = strictObject({
  checkedAt: Type.String({ minLength: 1, maxLength: 64 }),
  enabled: Type.Boolean(),
  configured: Type.Boolean(),
  listening: Type.Boolean(),
  url: Type.String({ minLength: 1, maxLength: 2048 }),
  message: Type.Optional(Type.String({ maxLength: 512 })),
});

export const SystemCommandResultSchema = strictObject({
  exitCode: Type.Union([Type.Integer(), Type.Null()]),
  signal: Type.Optional(Type.String({ maxLength: 64 })),
  stdout: Type.String({ maxLength: 1_000_000 }),
  stderr: Type.String({ maxLength: 1_000_000 }),
  truncated: Type.Boolean(),
  timedOut: Type.Boolean(),
  durationMs: Type.Integer({ minimum: 0, maximum: 86_400_000 }),
});

export const SystemDirectoryEntrySchema = strictObject({
  name: Type.String({ minLength: 1, maxLength: 1024 }),
  type: Type.Union([
    Type.Literal("file"),
    Type.Literal("directory"),
    Type.Literal("symlink"),
    Type.Literal("other"),
  ]),
  sizeBytes: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
});

export const SystemDirectoryResponseSchema = strictObject({
  path: Type.String({ minLength: 1, maxLength: 4096 }),
  entries: Type.Array(SystemDirectoryEntrySchema, { maxItems: 2000 }),
  truncated: Type.Boolean(),
});

export const SystemFileResponseSchema = strictObject({
  path: Type.String({ minLength: 1, maxLength: 4096 }),
  content: Type.String({ maxLength: 1_000_000 }),
  truncated: Type.Boolean(),
});

export const SystemStatusSchema = strictObject({
  platform: Type.String({ minLength: 1, maxLength: 64 }),
  release: Type.String({ maxLength: 256 }),
  arch: Type.String({ minLength: 1, maxLength: 64 }),
  hostname: Type.String({ minLength: 1, maxLength: 256 }),
  nodeVersion: Type.String({ minLength: 1, maxLength: 64 }),
  homeDirectory: Type.String({ minLength: 1, maxLength: 4096 }),
  uptimeSeconds: Type.Number({ minimum: 0 }),
  cpuCount: Type.Integer({ minimum: 1, maximum: 4096 }),
  memoryBytes: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  freeMemoryBytes: Type.Integer({
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
});

export const RemoteNetworkStateSchema = Type.Union([
  Type.Literal("disabled"),
  Type.Literal("starting"),
  Type.Literal("online"),
  Type.Literal("offline"),
  Type.Literal("unavailable"),
  Type.Literal("error"),
]);

export const RemoteDeviceSchema = strictObject({
  id: RemoteDeviceIdSchema,
  name: Type.String({ minLength: 1, maxLength: 128 }),
  platform: Type.String({ minLength: 1, maxLength: 64 }),
  status: Type.Union([
    Type.Literal("online"),
    Type.Literal("offline"),
    Type.Literal("revoked"),
  ]),
  createdAt: Type.String({ minLength: 1, maxLength: 64 }),
  lastSeenAt: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
});

export const RemoteStatusSchema = strictObject({
  enabled: Type.Boolean(),
  state: RemoteNetworkStateSchema,
  easytierAvailable: Type.Boolean(),
  configured: Type.Boolean(),
  virtualIp: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  port: Type.Integer({ minimum: 1, maximum: 65535 }),
  endpoint: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  pairingAvailable: Type.Boolean(),
  checkedAt: Type.String({ minLength: 1, maxLength: 64 }),
  message: Type.Optional(Type.String({ maxLength: 512 })),
  devices: Type.Array(RemoteDeviceSchema, { maxItems: 1000 }),
});

export const RemotePairingResponseSchema = strictObject({
  pairingUrl: Type.String({ minLength: 1, maxLength: 4096 }),
  token: Type.String({ minLength: 43, maxLength: 128 }),
  expiresAt: Type.String({ minLength: 1, maxLength: 64 }),
  endpoint: Type.String({ minLength: 1, maxLength: 2048 }),
  virtualIp: Type.String({ minLength: 1, maxLength: 64 }),
  networkName: Type.String({ minLength: 1, maxLength: 128 }),
  peers: Type.Array(Type.String({ minLength: 1, maxLength: 2048 }), {
    maxItems: 64,
  }),
});

export const RemotePairingExchangeRequestSchema = strictObject({
  token: Type.String({ minLength: 43, maxLength: 128 }),
  deviceName: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  platform: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
});

export const RemotePairingExchangeResponseSchema = strictObject({
  authenticated: Type.Literal(true),
  deviceId: RemoteDeviceIdSchema,
  sessionToken: Type.String({ minLength: 43, maxLength: 128 }),
  sessionTtlSeconds: Type.Integer({ minimum: 60, maximum: 31_536_000 }),
});

export const RemoteDevicesResponseSchema = strictObject({
  devices: Type.Array(RemoteDeviceSchema, { maxItems: 1000 }),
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

export const ScheduledTaskIdSchema = identifier<"ScheduledTaskId">();

export const ScheduledTaskScheduleKindSchema = Type.Union([
  Type.Literal("once"),
  Type.Literal("interval"),
  Type.Literal("daily"),
  Type.Literal("weekly"),
  Type.Literal("trigger"),
]);

export const ScheduledTaskScheduleSchema = strictObject({
  kind: ScheduledTaskScheduleKindSchema,
  runAt: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  intervalMinutes: Type.Optional(
    Type.Integer({ minimum: 1, maximum: 525_600 }),
  ),
  timeOfDay: Type.Optional(
    Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }),
  ),
  weekday: Type.Optional(Type.Integer({ minimum: 0, maximum: 6 })),
  trigger: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
  timeZone: Type.String({ minLength: 1, maxLength: 128 }),
});

export const ScheduledTaskStatusSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("paused"),
  Type.Literal("completed"),
  Type.Literal("error"),
]);

export const ScheduledExecutionStatusSchema = Type.Union([
  Type.Literal("running"),
  Type.Literal("succeeded"),
  Type.Literal("failed"),
  Type.Literal("skipped"),
  Type.Literal("unknown"),
]);

export const ScheduledTaskSchema = strictObject({
  id: ScheduledTaskIdSchema,
  title: Type.String({ minLength: 1, maxLength: 500 }),
  instruction: Type.String({ minLength: 1, maxLength: 1_000_000 }),
  cwd: Type.String({ minLength: 1, maxLength: 4096 }),
  schedule: ScheduledTaskScheduleSchema,
  status: ScheduledTaskStatusSchema,
  nextRunAt: Type.Union([
    Type.String({ minLength: 1, maxLength: 64 }),
    Type.Null(),
  ]),
  lastRunAt: Type.Union([
    Type.String({ minLength: 1, maxLength: 64 }),
    Type.Null(),
  ]),
  lastExecutionStatus: Type.Optional(ScheduledExecutionStatusSchema),
  lastError: Type.Optional(Type.String({ maxLength: 4096 })),
  createdAt: Type.String({ minLength: 1, maxLength: 64 }),
  updatedAt: Type.String({ minLength: 1, maxLength: 64 }),
});

export const ScheduledExecutionSchema = strictObject({
  id: identifier<"ScheduledExecutionId">(),
  taskId: ScheduledTaskIdSchema,
  status: ScheduledExecutionStatusSchema,
  startedAt: Type.String({ minLength: 1, maxLength: 64 }),
  finishedAt: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  sessionId: Type.Optional(SessionIdSchema),
  error: Type.Optional(Type.String({ maxLength: 4096 })),
});

export const ScheduledTasksResponseSchema = strictObject({
  tasks: Type.Array(ScheduledTaskSchema, { maxItems: 1000 }),
  executions: Type.Record(
    ScheduledTaskIdSchema,
    Type.Array(ScheduledExecutionSchema, { maxItems: 100 }),
  ),
});

export const McpServerNameSchema = Type.String({
  minLength: 1,
  maxLength: 128,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
});

export const McpTransportSchema = Type.Union([
  Type.Literal("stdio"),
  Type.Literal("streamable-http"),
]);

export const McpLifecycleSchema = Type.Union([
  Type.Literal("keep-alive"),
  Type.Literal("lazy"),
  Type.Literal("lazy-keep-alive"),
  Type.Literal("eager"),
]);

export const McpServerStatusSchema = Type.Union([
  Type.Literal("connected"),
  Type.Literal("idle"),
  Type.Literal("failed"),
  Type.Literal("needs-auth"),
  Type.Literal("not-connected"),
  Type.Literal("disabled"),
]);

export const McpAuthModeSchema = Type.Union([
  Type.Literal("auto"),
  Type.Literal("none"),
  Type.Literal("bearer"),
  Type.Literal("oauth"),
]);

export const McpAuthStatusSchema = Type.Union([
  Type.Literal("not-required"),
  Type.Literal("missing"),
  Type.Literal("authenticated"),
  Type.Literal("needs-auth"),
  Type.Literal("unavailable"),
]);

export const McpToolExposureSchema = Type.Union([
  Type.Literal("disabled"),
  Type.Literal("proxy"),
  Type.Literal("direct"),
]);

const boundedStringRecord = (maxLength: number) =>
  Type.Record(
    Type.String({
      minLength: 1,
      maxLength: 256,
      pattern: "^[A-Za-z_][A-Za-z0-9_.-]*$",
    }),
    Type.String({ maxLength }),
  );

export const McpOAuthConfigSchema = strictObject({
  grantType: Type.Optional(
    Type.Union([
      Type.Literal("authorization_code"),
      Type.Literal("client_credentials"),
    ]),
  ),
  clientId: Type.Optional(Type.String({ maxLength: 1024 })),
  clientSecret: Type.Optional(Type.String({ maxLength: 8192 })),
  scope: Type.Optional(Type.String({ maxLength: 4096 })),
  authorizationParams: Type.Optional(boundedStringRecord(2048)),
  redirectUri: Type.Optional(Type.String({ maxLength: 2048 })),
  clientName: Type.Optional(Type.String({ maxLength: 256 })),
  clientUri: Type.Optional(Type.String({ maxLength: 2048 })),
  logoUri: Type.Optional(Type.String({ maxLength: 2048 })),
  authServerMetadataUrl: Type.Optional(Type.String({ maxLength: 2048 })),
  skipIssuerMetadataValidation: Type.Optional(Type.Boolean()),
});

export const McpOAuthSnapshotSchema = strictObject({
  grantType: Type.Optional(
    Type.Union([
      Type.Literal("authorization_code"),
      Type.Literal("client_credentials"),
    ]),
  ),
  clientId: Type.Optional(Type.String({ maxLength: 1024 })),
  scope: Type.Optional(Type.String({ maxLength: 4096 })),
  authorizationParams: Type.Optional(boundedStringRecord(2048)),
  redirectUri: Type.Optional(Type.String({ maxLength: 2048 })),
  clientName: Type.Optional(Type.String({ maxLength: 256 })),
  clientUri: Type.Optional(Type.String({ maxLength: 2048 })),
  logoUri: Type.Optional(Type.String({ maxLength: 2048 })),
  authServerMetadataUrl: Type.Optional(Type.String({ maxLength: 2048 })),
  skipIssuerMetadataValidation: Type.Optional(Type.Boolean()),
});

export const McpServerConfigSchema = strictObject({
  name: McpServerNameSchema,
  transport: McpTransportSchema,
  enabled: Type.Boolean(),
  lifecycle: Type.Optional(McpLifecycleSchema),
  command: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  args: Type.Optional(
    Type.Array(Type.String({ maxLength: 4096 }), { maxItems: 128 }),
  ),
  cwd: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
  url: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  headers: Type.Optional(boundedStringRecord(8192)),
  env: Type.Optional(boundedStringRecord(8192)),
  auth: Type.Optional(McpAuthModeSchema),
  oauth: Type.Optional(McpOAuthConfigSchema),
  exposeResources: Type.Optional(Type.Boolean()),
  directTools: Type.Optional(
    Type.Union([
      Type.Boolean(),
      Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
        uniqueItems: true,
        maxItems: 1000,
      }),
    ]),
  ),
  includeTools: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
      uniqueItems: true,
      maxItems: 1000,
    }),
  ),
  excludeTools: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
      uniqueItems: true,
      maxItems: 1000,
    }),
  ),
});

export const McpToolSchema = strictObject({
  serverName: McpServerNameSchema,
  name: Type.String({ minLength: 1, maxLength: 512 }),
  originalName: Type.String({ minLength: 1, maxLength: 256 }),
  description: Type.String({ maxLength: 16_384 }),
  inputSchema: Type.Optional(Type.Unknown()),
  enabled: Type.Boolean(),
  exposure: McpToolExposureSchema,
});

export const McpApprovalDecisionSchema = Type.Union([
  Type.Literal("allow_once"),
  Type.Literal("allow_for_session"),
  Type.Literal("deny"),
  Type.Literal("abstain"),
]);

export const McpPendingApprovalSchema = strictObject({
  requestId: Type.String({ minLength: 1, maxLength: 256 }),
  serverName: McpServerNameSchema,
  originalToolName: Type.String({ minLength: 1, maxLength: 256 }),
  prefixedToolName: Type.String({ minLength: 1, maxLength: 512 }),
  arguments: Type.Optional(Type.Unknown()),
  origin: Type.String({ minLength: 1, maxLength: 128 }),
  createdAt: Type.String({ minLength: 1, maxLength: 64 }),
});

export const McpServerSnapshotSchema = strictObject({
  name: McpServerNameSchema,
  configJson: Type.Optional(
    Type.String({ minLength: 2, maxLength: 1_000_000 }),
  ),
  transport: McpTransportSchema,
  enabled: Type.Boolean(),
  lifecycle: McpLifecycleSchema,
  status: McpServerStatusSchema,
  auth: McpAuthModeSchema,
  authStatus: McpAuthStatusSchema,
  toolCount: Type.Integer({ minimum: 0, maximum: 10000 }),
  resourceCount: Type.Integer({ minimum: 0, maximum: 10000 }),
  command: Type.Optional(Type.String({ maxLength: 2048 })),
  args: Type.Optional(
    Type.Array(Type.String({ maxLength: 4096 }), { maxItems: 128 }),
  ),
  cwd: Type.Optional(Type.String({ maxLength: 4096 })),
  url: Type.Optional(Type.String({ maxLength: 2048 })),
  oauth: Type.Optional(McpOAuthSnapshotSchema),
  headerNames: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
    uniqueItems: true,
    maxItems: 256,
  }),
  envKeys: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
    uniqueItems: true,
    maxItems: 256,
  }),
  hasBearerToken: Type.Boolean(),
  directTools: Type.Union([
    Type.Boolean(),
    Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
      uniqueItems: true,
      maxItems: 1000,
    }),
  ]),
  includeTools: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
    uniqueItems: true,
    maxItems: 1000,
  }),
  excludeTools: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), {
    uniqueItems: true,
    maxItems: 1000,
  }),
  tools: Type.Array(McpToolSchema, { maxItems: 10000 }),
  lastError: Type.Optional(Type.String({ maxLength: 4096 })),
});

export const McpSnapshotSchema = strictObject({
  version: Type.Literal(1),
  configPath: Type.String({ minLength: 1, maxLength: 4096 }),
  servers: Type.Array(McpServerSnapshotSchema, { maxItems: 1000 }),
  pendingApprovals: Type.Array(McpPendingApprovalSchema, { maxItems: 1000 }),
  totalTools: Type.Integer({ minimum: 0, maximum: 100000 }),
  totalResources: Type.Integer({ minimum: 0, maximum: 100000 }),
  connectedServers: Type.Integer({ minimum: 0, maximum: 1000 }),
  updatedAt: Type.String({ minLength: 1, maxLength: 64 }),
});

export const McpAuthStartResultSchema = strictObject({
  requiresUserAction: Type.Optional(Type.Boolean()),
  authorizationUrl: Type.Optional(
    Type.String({ minLength: 1, maxLength: 4096 }),
  ),
  message: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
  snapshot: Type.Optional(McpSnapshotSchema),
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
  mcp: Type.Optional(McpSnapshotSchema),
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

const StatisticsDateValueSchema = strictObject({
  date: Type.String({ minLength: 10, maxLength: 32 }),
  tokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
});

const StatisticsSummarySchema = strictObject({
  totalTokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  peakTokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  longestChatSeconds: Type.Integer({
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
  currentStreakDays: Type.Integer({ minimum: 0, maximum: 100_000 }),
  longestStreakDays: Type.Integer({ minimum: 0, maximum: 100_000 }),
});

const StatisticsModelUsageSchema = strictObject({
  name: Type.String({ minLength: 1, maxLength: 512 }),
  tokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
});

const StatisticsTrendSeriesSchema = strictObject({
  name: Type.String({ minLength: 1, maxLength: 512 }),
  points: Type.Array(StatisticsDateValueSchema, { maxItems: 31 }),
});

export const StatisticsResponseSchema = strictObject({
  summary: StatisticsSummarySchema,
  activity: Type.Array(StatisticsDateValueSchema, { maxItems: 371 }),
  models: Type.Array(StatisticsModelUsageSchema, { maxItems: 100 }),
  trends: strictObject({
    sevenDays: Type.Array(StatisticsTrendSeriesSchema, { maxItems: 100 }),
    thirtyDays: Type.Array(StatisticsTrendSeriesSchema, { maxItems: 100 }),
  }),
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
    type: Type.Literal("mcp.updated"),
    payload: McpSnapshotSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("scheduled.updated"),
    payload: ScheduledTasksResponseSchema,
  }),
  strictObject({
    ...eventMetadata,
    type: Type.Literal("scheduled.execution.updated"),
    payload: ScheduledExecutionSchema,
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
    type: Type.Literal("scheduled-task.create"),
    taskId: Type.Optional(ScheduledTaskIdSchema),
    title: Type.String({ minLength: 1, maxLength: 500 }),
    instruction: Type.String({ minLength: 1, maxLength: 1_000_000 }),
    cwd: Type.String({ minLength: 1, maxLength: 4096 }),
    schedule: ScheduledTaskScheduleSchema,
  }),
  strictObject({
    type: Type.Literal("scheduled-task.update"),
    taskId: ScheduledTaskIdSchema,
    title: Type.String({ minLength: 1, maxLength: 500 }),
    instruction: Type.String({ minLength: 1, maxLength: 1_000_000 }),
    cwd: Type.String({ minLength: 1, maxLength: 4096 }),
    schedule: ScheduledTaskScheduleSchema,
  }),
  strictObject({
    type: Type.Literal("scheduled-task.set-status"),
    taskId: ScheduledTaskIdSchema,
    status: Type.Union([Type.Literal("active"), Type.Literal("paused")]),
  }),
  strictObject({
    type: Type.Literal("scheduled-task.delete"),
    taskId: ScheduledTaskIdSchema,
  }),
  strictObject({
    type: Type.Literal("scheduled-task.run-now"),
    taskId: ScheduledTaskIdSchema,
  }),
  strictObject({
    type: Type.Literal("scheduled-task.trigger"),
    trigger: Type.String({ minLength: 1, maxLength: 256 }),
  }),
  strictObject({
    type: Type.Literal("system.execute"),
    executable: Type.String({ minLength: 1, maxLength: 2048 }),
    args: Type.Array(Type.String({ maxLength: 4096 }), { maxItems: 256 }),
    cwd: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
    timeoutMs: Type.Optional(
      Type.Integer({ minimum: 100, maximum: 86_400_000 }),
    ),
    maxOutputBytes: Type.Optional(
      Type.Integer({ minimum: 1024, maximum: 4_000_000 }),
    ),
  }),
  strictObject({
    type: Type.Literal("system.write-file"),
    path: Type.String({ minLength: 1, maxLength: 4096 }),
    content: Type.String({ maxLength: 10_000_000 }),
  }),
  strictObject({
    type: Type.Literal("system.open"),
    target: Type.String({ minLength: 1, maxLength: 4096 }),
  }),
  strictObject({
    type: Type.Literal("remote.device.rename"),
    deviceId: RemoteDeviceIdSchema,
    name: Type.String({ minLength: 1, maxLength: 128 }),
  }),
  strictObject({
    type: Type.Literal("remote.device.revoke"),
    deviceId: RemoteDeviceIdSchema,
  }),
  strictObject({
    type: Type.Literal("context.update-agents"),
    content: Type.String({ maxLength: 1_000_000 }),
  }),
  strictObject({
    type: Type.Literal("context.update-system-prompt"),
    content: Type.String({ maxLength: 1_000_000 }),
  }),
  strictObject({
    type: Type.Literal("context.update-prompt-module"),
    moduleId: ContextPromptModuleIdSchema,
    content: Type.String({ maxLength: 1_000_000 }),
  }),
  strictObject({
    type: Type.Literal("context.restore-prompt-module"),
    moduleId: ContextPromptModuleIdSchema,
  }),
  strictObject({
    type: Type.Literal("context.restore-all-prompt-modules"),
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
  strictObject({
    type: Type.Literal("mcp.server.upsert"),
    config: McpServerConfigSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.server.replace-json"),
    serverName: Type.Optional(McpServerNameSchema),
    json: Type.String({ minLength: 2, maxLength: 1_000_000 }),
  }),
  strictObject({
    type: Type.Literal("mcp.server.remove"),
    serverName: McpServerNameSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.server.set-enabled"),
    serverName: McpServerNameSchema,
    enabled: Type.Boolean(),
  }),
  strictObject({
    type: Type.Literal("mcp.server.reconnect"),
    serverName: McpServerNameSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.tool.set-exposure"),
    serverName: McpServerNameSchema,
    toolName: Type.String({ minLength: 1, maxLength: 256 }),
    exposure: McpToolExposureSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.auth.start"),
    serverName: McpServerNameSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.auth.complete"),
    serverName: McpServerNameSchema,
    input: Type.String({ minLength: 1, maxLength: 16384 }),
  }),
  strictObject({
    type: Type.Literal("mcp.auth.logout"),
    serverName: McpServerNameSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.bearer-token.set"),
    serverName: McpServerNameSchema,
    token: Type.String({ minLength: 1, maxLength: 8192 }),
  }),
  strictObject({
    type: Type.Literal("mcp.bearer-token.remove"),
    serverName: McpServerNameSchema,
  }),
  strictObject({
    type: Type.Literal("mcp.approval.respond"),
    requestId: Type.String({ minLength: 1, maxLength: 256 }),
    decision: McpApprovalDecisionSchema,
  }),
]);

export const CommandEnvelopeSchema = strictObject({
  clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
  command: OfficialCommandSchema,
});

export const CommandReceiptSchema = Type.Union([
  strictObject({
    clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
    status: Type.Literal("accepted"),
    stateRevision: revision(),
  }),
  strictObject({
    clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
    status: Type.Literal("succeeded"),
    stateRevision: revision(),
    result: Type.Optional(Type.Unknown()),
  }),
  strictObject({
    clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
    status: Type.Union([Type.Literal("failed"), Type.Literal("unknown")]),
    stateRevision: revision(),
    error: strictObject({
      code: Type.String({ minLength: 1, maxLength: 128 }),
      message: Type.String({ minLength: 1, maxLength: 4096 }),
    }),
  }),
]);

export const PublicErrorCodeSchema = Type.Union([
  Type.Literal("BAD_REQUEST"),
  Type.Literal("UNAUTHORIZED"),
  Type.Literal("FORBIDDEN"),
  Type.Literal("NOT_FOUND"),
  Type.Literal("VALIDATION_ERROR"),
  Type.Literal("CONFLICT"),
  Type.Literal("RATE_LIMITED"),
  Type.Literal("PAYLOAD_TOO_LARGE"),
  Type.Literal("INTERNAL_ERROR"),
  Type.Literal("SERVICE_UNAVAILABLE"),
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
export type ApiMeta = Static<typeof ApiMetaSchema>;
export type ApiSuccess<T> = {
  data: T;
  meta: ApiMeta;
};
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
export type ContextFileSnapshot = Static<typeof ContextFileSnapshotSchema>;
export type ContextPromptModuleId = Static<typeof ContextPromptModuleIdSchema>;
export type ContextPromptModuleStatus = Static<
  typeof ContextPromptModuleStatusSchema
>;
export type ContextPromptModule = Static<typeof ContextPromptModuleSchema>;
export type ContextPromptAssembly = Static<typeof ContextPromptAssemblySchema>;
export type ContextSnapshot = Static<typeof ContextSnapshotSchema>;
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
export type StorageLocationKind = Static<typeof StorageLocationKindSchema>;
export type StorageLocation = Static<typeof StorageLocationSchema>;
export type StorageInfoResponse = Static<typeof StorageInfoResponseSchema>;
export type UpdateStatus = Static<typeof UpdateStatusSchema>;
export type EnvironmentMaintenanceStatus = Static<
  typeof EnvironmentMaintenanceStatusSchema
>;
export type ReverseProxyStatus = Static<typeof ReverseProxyStatusSchema>;
export type SystemCommandResult = Static<typeof SystemCommandResultSchema>;
export type SystemDirectoryEntry = Static<typeof SystemDirectoryEntrySchema>;
export type SystemDirectoryResponse = Static<
  typeof SystemDirectoryResponseSchema
>;
export type SystemFileResponse = Static<typeof SystemFileResponseSchema>;
export type SystemStatus = Static<typeof SystemStatusSchema>;
export type RemoteNetworkState = Static<typeof RemoteNetworkStateSchema>;
export type RemoteDevice = Static<typeof RemoteDeviceSchema>;
export type RemoteStatus = Static<typeof RemoteStatusSchema>;
export type RemotePairingResponse = Static<typeof RemotePairingResponseSchema>;
export type RemotePairingExchangeRequest = Static<
  typeof RemotePairingExchangeRequestSchema
>;
export type RemotePairingExchangeResponse = Static<
  typeof RemotePairingExchangeResponseSchema
>;
export type RemoteDevicesResponse = Static<typeof RemoteDevicesResponseSchema>;
export type AgentProviderAuth = Static<typeof AgentProviderAuthSchema>;
export type AgentProviderConfig = Static<typeof AgentProviderConfigSchema>;
export type AgentProviderPreset = Static<typeof AgentProviderPresetSchema>;
export type AgentProvider = Static<typeof AgentProviderSchema>;
export type AgentModel = Static<typeof AgentModelSchema>;
export type ModelOrderMode = Static<typeof ModelOrderModeSchema>;
export type AgentModelOrder = Static<typeof AgentModelOrderSchema>;
export type AgentModelCatalog = Static<typeof AgentModelCatalogSchema>;
export type RuntimeSnapshot = Static<typeof RuntimeSnapshotSchema>;
export type ScheduledTaskId = Static<typeof ScheduledTaskIdSchema>;
export type ScheduledTaskScheduleKind = Static<
  typeof ScheduledTaskScheduleKindSchema
>;
export type ScheduledTaskSchedule = Static<typeof ScheduledTaskScheduleSchema>;
export type ScheduledTaskStatus = Static<typeof ScheduledTaskStatusSchema>;
export type ScheduledExecutionStatus = Static<
  typeof ScheduledExecutionStatusSchema
>;
export type ScheduledTask = Static<typeof ScheduledTaskSchema>;
export type ScheduledExecution = Static<typeof ScheduledExecutionSchema>;
export type ScheduledTasksResponse = Static<
  typeof ScheduledTasksResponseSchema
>;
export type AuthSessionResponse = Static<typeof AuthSessionResponseSchema>;
export type McpTransport = Static<typeof McpTransportSchema>;
export type McpLifecycle = Static<typeof McpLifecycleSchema>;
export type McpServerStatus = Static<typeof McpServerStatusSchema>;
export type McpAuthMode = Static<typeof McpAuthModeSchema>;
export type McpAuthStatus = Static<typeof McpAuthStatusSchema>;
export type McpToolExposure = Static<typeof McpToolExposureSchema>;
export type McpOAuthConfig = Static<typeof McpOAuthConfigSchema>;
export type McpOAuthSnapshot = Static<typeof McpOAuthSnapshotSchema>;
export type McpServerConfig = Static<typeof McpServerConfigSchema>;
export type McpTool = Static<typeof McpToolSchema>;
export type McpApprovalDecision = Static<typeof McpApprovalDecisionSchema>;
export type McpPendingApproval = Static<typeof McpPendingApprovalSchema>;
export type McpServerSnapshot = Static<typeof McpServerSnapshotSchema>;
export type McpSnapshot = Static<typeof McpSnapshotSchema>;
export type McpAuthStartResult = Static<typeof McpAuthStartResultSchema>;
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
export type StatisticsDateValue = Static<typeof StatisticsDateValueSchema>;
export type StatisticsSummary = Static<typeof StatisticsSummarySchema>;
export type StatisticsModelUsage = Static<typeof StatisticsModelUsageSchema>;
export type StatisticsTrendSeries = Static<typeof StatisticsTrendSeriesSchema>;
export type StatisticsResponse = Static<typeof StatisticsResponseSchema>;
export type AgentEvent = Static<typeof AgentEventSchema>;
export type ServerEvent = Static<typeof ServerEventSchema>;
export type RecentEventsResponse = Static<typeof RecentEventsResponseSchema>;
export type OfficialCommand = Static<typeof OfficialCommandSchema>;
export type CommandEnvelope = Static<typeof CommandEnvelopeSchema>;
export type CommandReceipt = Static<typeof CommandReceiptSchema>;

export interface CommandResultMap {
  "session.create": SessionSnapshot;
  "session.open": SessionSnapshot;
  "session.prompt.enqueue": { ok: true; dispatch: SessionPromptDispatch };
  "session.prompt.delete": { ok: true };
  "session.abort": { ok: true };
  "session.mark-read": { ok: true };
  "session.delete": { ok: true };
  "session.runtime.update": { ok: true };
  "settings.update": { ok: true };
  "skill.set-enabled": SkillCatalog;
  "scheduled-task.create": ScheduledTask;
  "scheduled-task.update": ScheduledTask;
  "scheduled-task.set-status": ScheduledTask;
  "scheduled-task.delete": { ok: true };
  "scheduled-task.run-now": ScheduledExecution;
  "scheduled-task.trigger": ScheduledExecution[];
  "system.execute": SystemCommandResult;
  "system.write-file": { ok: true };
  "system.open": SystemCommandResult;
  "remote.device.rename": RemoteStatus;
  "remote.device.revoke": RemoteStatus;
  "context.update-agents": { ok: true };
  "context.update-system-prompt": { ok: true };
  "context.update-prompt-module": { ok: true };
  "context.restore-prompt-module": { ok: true };
  "context.restore-all-prompt-modules": { ok: true };
  "model.catalog.refresh": AgentModelCatalog;
  "model.provider.add_builtin": AgentModelCatalog;
  "model.provider.delete_builtin": AgentModelCatalog;
  "model.provider.set_api_key": AgentModelCatalog;
  "model.provider.get_api_key": string | undefined;
  "model.provider.get_api_key_length": number | undefined;
  "model.provider.login": AgentModelCatalog;
  "model.provider.logout": AgentModelCatalog;
  "model.provider.save_custom": AgentModelCatalog;
  "model.provider.delete_custom": AgentModelCatalog;
  "model.provider.set_enabled": AgentModelCatalog;
  "model.provider.set_order": AgentModelCatalog;
  "model.provider.set_model_order": AgentModelCatalog;
  "model.save_model": AgentModelCatalog;
  "model.delete_model": AgentModelCatalog;
  "model.set_model_enabled": AgentModelCatalog;
  "model.auth_prompt_response": { ok: true };
  "mcp.server.upsert": McpSnapshot;
  "mcp.server.replace-json": McpSnapshot;
  "mcp.server.remove": McpSnapshot;
  "mcp.server.set-enabled": McpSnapshot;
  "mcp.server.reconnect": McpSnapshot;
  "mcp.tool.set-exposure": McpSnapshot;
  "mcp.auth.start": McpSnapshot | McpAuthStartResult;
  "mcp.auth.complete": McpSnapshot;
  "mcp.auth.logout": McpSnapshot;
  "mcp.bearer-token.set": McpSnapshot;
  "mcp.bearer-token.remove": McpSnapshot;
  "mcp.approval.respond": McpSnapshot;
}

export type CommandResult<C extends OfficialCommand> =
  C["type"] extends keyof CommandResultMap
    ? CommandResultMap[C["type"]]
    : never;

export type PublicErrorCode = Static<typeof PublicErrorCodeSchema>;
export type ErrorEnvelope = Static<typeof ErrorEnvelopeSchema>;
