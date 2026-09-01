import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  createAgentSession,
  createEventBus,
  DefaultResourceLoader,
  loadSkills,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type {
  ExtensionAPI,
  ExtensionFactory,
  Skill as PiSkill,
} from "@earendil-works/pi-coding-agent";
import {
  getEnabledPiBuiltinTools,
  PI_BUILTIN_TOOLS,
} from "@kiss-worker/protocol";
import type {
  AgentEvent,
  AgentSettings,
  Brand,
  EventId,
  MessageId,
  ModelInput,
  SessionHistory,
  SessionId,
  SessionMessage,
  SessionSelectedModel,
  SessionTimelineItem,
  SessionToolCall,
  ThinkingLevel,
  TurnId,
} from "@kiss-worker/protocol";
import type { PromptModuleConfiguration } from "../application/context-service.js";
import {
  applyPiPromptModuleOverrides,
  buildPiPromptAssembly,
} from "./pi-prompt-modules.js";
import { ModelController } from "./model-controller.js";
import type {
  ManagedRuntime,
  ManagedRuntimeFactory,
  ManagedSession,
  OpenSessionInput,
} from "./session-registry.js";
import {
  KISS_MCP_APPROVAL_EVENT,
  KISS_MCP_STATUS_EVENT,
} from "../application/mcp-runtime-state.js";

interface PiMcpRuntimeBridge {
  acceptStatus(sessionId: SessionId, raw: unknown): void;
  acceptApproval(sessionId: SessionId, raw: unknown): void;
  removeSession(sessionId: SessionId): void;
}

let turnSequence = 0;
let eventSequence = 0;

export interface TurnContext {
  sessionId: SessionId;
  turnId: TurnId;
  assistantSegment: number;
  messageId: MessageId;
  assistantMessageEnded: boolean;
  settled: boolean;
  aborted: boolean;
  lastErrorMessage?: string;
  lastErrorCode?: string;
}

export function createTurnContext(
  sessionId: SessionId,
  requestedTurnId?: string,
): TurnContext {
  const turnId = (
    typeof requestedTurnId === "string" &&
    /^[^/\\\0]{1,128}$/.test(requestedTurnId) &&
    requestedTurnId.trim().length > 0
      ? requestedTurnId
      : `turn-${++turnSequence}`
  ) as TurnId;

  return {
    sessionId,
    turnId,
    assistantSegment: 0,
    messageId: `${turnId}-assistant-0` as MessageId,
    assistantMessageEnded: false,
    settled: false,
    aborted: false,
  };
}

export async function switchPiSessionModel(
  session: { setModel(model: any): void | Promise<void> },
  modelRuntime: { getModel(provider: string, modelId: string): any },
  provider: string,
  modelId: string,
): Promise<void> {
  const model = modelRuntime.getModel(provider, modelId);
  if (!model) throw new Error("Pi model is unavailable");
  await session.setModel(model);
}

function textValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => (typeof item?.text === "string" ? item.text : ""))
    .filter(Boolean)
    .join("\n\n");
}

export function serializeToolValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return String(value);
  }
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "";
}

function serializeToolResult(message: any): string {
  const content = hasValue(message.content) ? message.content : message.output;
  if (message.details !== undefined) {
    return serializeToolValue({
      ...(content !== undefined ? { content } : {}),
      details: message.details,
    });
  }
  return serializeToolValue(content);
}

function isoTimestamp(value: unknown): string | undefined {
  const milliseconds =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Date.parse(value)
        : Number.NaN;
  if (!Number.isFinite(milliseconds)) return undefined;
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

type MutableToolCall = {
  id: string;
  name: string;
  arguments?: string;
  output: string;
  isError: boolean;
};

type MutableMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  tools?: MutableToolCall[];
  timeline?: SessionTimelineItem[];
  stopReason?: string;
  errorMessage?: string;
};

function appendTimelineText(
  timeline: SessionTimelineItem[],
  type: "thinking" | "text",
  content: string,
): SessionTimelineItem[] {
  if (!content) return timeline;
  const last = timeline[timeline.length - 1];
  if (last?.type === type) {
    return [
      ...timeline.slice(0, -1),
      { ...last, content: last.content + content },
    ];
  }
  return [...timeline, { type, content }];
}

function upsertTimelineTool(
  timeline: SessionTimelineItem[],
  tool: MutableToolCall,
): SessionTimelineItem[] {
  const index = timeline.findIndex(
    (item) => item.type === "tool" && item.tool.id === tool.id,
  );
  if (index < 0) return [...timeline, { type: "tool", tool }];
  return timeline.map((item, itemIndex) =>
    itemIndex === index && item.type === "tool"
      ? { ...item, tool: { ...item.tool, ...tool } }
      : item,
  );
}

export function serializeHistory(rawMessages: any[]): SessionHistory {
  const normalized: MutableMessage[] = [];
  let currentAssistant: MutableMessage | null = null;
  const toolMap = new Map<string, MutableToolCall>();

  for (const message of rawMessages) {
    if (!message || typeof message.role !== "string") continue;

    if (message.role === "user") {
      currentAssistant = null;
      const createdAt = isoTimestamp(message.timestamp);
      normalized.push({
        role: "user",
        content: textValue(message.content),
        ...(createdAt ? { createdAt } : {}),
      });
    } else if (message.role === "assistant") {
      const createdAt = isoTimestamp(message.timestamp);
      if (!currentAssistant) {
        currentAssistant = {
          role: "assistant",
          content: "",
          tools: [],
          timeline: [],
          ...(createdAt ? { createdAt } : {}),
          ...(message.errorMessage
            ? { errorMessage: message.errorMessage }
            : {}),
        };
        normalized.push(currentAssistant);
      } else if (!currentAssistant.createdAt && createdAt) {
        currentAssistant.createdAt = createdAt;
      }

      const text = textValue(message.content).trim();
      if (text) {
        currentAssistant.content = currentAssistant.content
          ? `${currentAssistant.content}\n\n${text}`
          : text;
      }

      if (Array.isArray(message.content)) {
        for (const item of message.content) {
          if (item?.type === "thinking" && typeof item.thinking === "string") {
            currentAssistant.timeline = appendTimelineText(
              currentAssistant.timeline ?? [],
              "thinking",
              item.thinking,
            );
          } else if (item?.type === "text" && typeof item.text === "string") {
            currentAssistant.timeline = appendTimelineText(
              currentAssistant.timeline ?? [],
              "text",
              item.text,
            );
          } else if (
            item?.type === "toolCall" ||
            item?.type === "tool_call" ||
            item?.type === "tool_use"
          ) {
            const tool: MutableToolCall = {
              id:
                item.id || `tool-${(currentAssistant.tools?.length ?? 0) + 1}`,
              name: item.name || "tool",
              ...(item.arguments !== undefined
                ? { arguments: serializeToolValue(item.arguments) }
                : {}),
              output: "",
              isError: false,
            };
            if (!currentAssistant.tools) currentAssistant.tools = [];
            currentAssistant.tools.push(tool);
            toolMap.set(tool.id, tool);
            currentAssistant.timeline = upsertTimelineTool(
              currentAssistant.timeline ?? [],
              tool,
            );
          }
        }
      } else if (text) {
        currentAssistant.timeline = appendTimelineText(
          currentAssistant.timeline ?? [],
          "text",
          text,
        );
      }
      if (typeof message.thinking === "string" && message.thinking) {
        currentAssistant.timeline = appendTimelineText(
          currentAssistant.timeline ?? [],
          "thinking",
          message.thinking,
        );
      }
      if (message.errorMessage) {
        currentAssistant.errorMessage = message.errorMessage;
      } else if (currentAssistant.errorMessage) {
        delete currentAssistant.errorMessage;
      }
      if (message.stopReason) {
        currentAssistant.stopReason = message.stopReason;
      }
    } else if (
      message.role === "toolResult" ||
      message.role === "tool_result" ||
      message.role === "tool" ||
      message.role === "bash"
    ) {
      const toolCallId = message.toolCallId;
      const targetTool = toolCallId ? toolMap.get(toolCallId) : null;
      const output = serializeToolResult(message);
      const isError =
        Boolean(message.isError) ||
        Boolean(message.cancelled) ||
        (typeof message.exitCode === "number" && message.exitCode !== 0);

      if (targetTool) {
        targetTool.output = output;
        targetTool.isError = isError;
        currentAssistant?.timeline &&
          (currentAssistant.timeline = upsertTimelineTool(
            currentAssistant.timeline,
            targetTool,
          ));
      } else if (currentAssistant) {
        const tool: MutableToolCall = {
          id: toolCallId || `tool-${(currentAssistant.tools?.length ?? 0) + 1}`,
          name: message.toolName || message.role || "tool",
          output,
          isError,
        };
        if (!currentAssistant.tools) currentAssistant.tools = [];
        currentAssistant.tools.push(tool);
        if (toolCallId) toolMap.set(toolCallId, tool);
        currentAssistant.timeline = upsertTimelineTool(
          currentAssistant.timeline ?? [],
          tool,
        );
      }
    }
  }
  for (const message of normalized) {
    if (
      message.role === "assistant" &&
      message.timeline?.length === 1 &&
      message.timeline[0]?.type === "text"
    ) {
      delete message.timeline;
    }
  }
  return { messages: normalized as SessionMessage[] };
}

export function serializeAgentEvent(
  event: any,
  sessionId: SessionId,
  context?: TurnContext,
): AgentEvent | null {
  if (!event || typeof event.type !== "string" || !context) return null;
  const eventId =
    `${sessionId}:${context.turnId}:event-${++eventSequence}` as EventId;
  const turnId = context.turnId;
  const messageId = context.messageId;

  switch (event.type) {
    case "message_update": {
      const messageEvent = event.assistantMessageEvent;
      if (
        !messageEvent ||
        (messageEvent.type !== "text_delta" &&
          messageEvent.type !== "thinking_delta") ||
        typeof messageEvent.delta !== "string"
      ) {
        return null;
      }
      if (context.assistantMessageEnded) {
        context.assistantSegment += 1;
        context.messageId =
          `${context.turnId}-assistant-${context.assistantSegment}` as MessageId;
        context.assistantMessageEnded = false;
      }
      return {
        type: "message_update",
        sessionId,
        turnId,
        messageId: context.messageId,
        eventId,
        assistantMessageEvent: {
          type: messageEvent.type,
          delta: messageEvent.delta,
        },
      };
    }
    case "message_end": {
      const message = event.message;
      if (!message || message.role !== "assistant") return null;
      context.assistantMessageEnded = true;
      if (message.errorMessage) {
        context.lastErrorMessage = message.errorMessage;
        context.lastErrorCode = "MODEL_ERROR";
        return null;
      }
      delete context.lastErrorMessage;
      delete context.lastErrorCode;
      return {
        type: "assistant_message_end",
        sessionId,
        turnId,
        messageId,
        eventId,
        content: textValue(message.content),
        stopReason: message.stopReason ?? "",
      };
    }
    case "auto_retry_end": {
      if (!event.success && event.finalError) {
        context.lastErrorMessage = event.finalError;
        context.lastErrorCode = "MODEL_RETRY_EXHAUSTED";
      }
      return null;
    }
    case "auto_retry_start": {
      return {
        type: "agent_retry",
        sessionId,
        turnId,
        messageId,
        eventId,
        attempt: event.attempt ?? 1,
        maxAttempts: event.maxAttempts ?? 3,
        delayMs: event.delayMs ?? 2000,
        errorMessage: event.errorMessage ?? "",
      };
    }
    case "tool_execution_start":
      return {
        type: "tool_execution_start",
        sessionId,
        turnId,
        messageId,
        eventId,
        toolCallId: event.toolCallId ?? "",
        toolName: event.toolName ?? "",
        ...(event.args !== undefined
          ? { arguments: serializeToolValue(event.args) }
          : {}),
      };
    case "tool_execution_update":
      return {
        type: "tool_execution_update",
        sessionId,
        turnId,
        messageId,
        eventId,
        toolCallId: event.toolCallId ?? "",
        toolName: event.toolName ?? "",
        ...(event.args !== undefined
          ? { arguments: serializeToolValue(event.args) }
          : {}),
        partialResult: serializeToolValue(event.partialResult),
      };
    case "tool_execution_end":
      return {
        type: "tool_execution_end",
        sessionId,
        turnId,
        messageId,
        eventId,
        toolCallId: event.toolCallId ?? "",
        toolName: event.toolName ?? "",
        ...(event.args !== undefined
          ? { arguments: serializeToolValue(event.args) }
          : {}),
        result: serializeToolValue(event.result),
        isError: Boolean(event.isError),
      };
    case "agent_start":
      return {
        type: "agent_start",
        sessionId,
        turnId,
        eventId,
      };
    case "agent_end":
      return null;
    case "agent_settled": {
      if (context.settled) return null;
      context.settled = true;
      if (context.aborted) {
        return {
          type: "agent_end",
          sessionId,
          turnId,
          eventId,
        };
      }
      if (context.lastErrorMessage) {
        return {
          type: "agent_error",
          sessionId,
          turnId,
          messageId,
          eventId,
          code: context.lastErrorCode ?? "MODEL_ERROR",
          message: context.lastErrorMessage,
        };
      }
      return {
        type: "agent_end",
        sessionId,
        turnId,
        eventId,
      };
    }
    default:
      return null;
  }
}

export interface PiRuntimeOptions {
  agentDir: string;
  sessionDir: string;
  skillPaths: readonly string[];
  getInstalledSkillPaths: () => ReadonlySet<string>;
  getEnabledSkillPaths: () => ReadonlySet<string>;
  getSettings?: () => AgentSettings;
  getPromptConfiguration?: () => PromptModuleConfiguration;
  globalAgentsFilePath?: string;
  mcpRuntime?: PiMcpRuntimeBridge;
}

export function filterPiSkills(
  skills: readonly PiSkill[],
  enabledSkillPaths: ReadonlySet<string>,
): PiSkill[] {
  return skills.filter((skill) =>
    enabledSkillPaths.has(path.resolve(skill.filePath)),
  );
}

export function applyPiSkillPreferences(
  result: ReturnType<typeof loadSkills>,
  options: {
    cwd: string;
    agentDir: string;
    installedSkillPaths: ReadonlySet<string>;
    enabledSkillPaths: ReadonlySet<string>;
  },
): ReturnType<typeof loadSkills> {
  const installedPaths = new Set(
    [...options.installedSkillPaths].map((filePath) => path.resolve(filePath)),
  );
  const enabledPaths = [...options.enabledSkillPaths].filter((filePath) =>
    installedPaths.has(path.resolve(filePath)),
  );
  const managedResult = loadSkills({
    cwd: options.cwd,
    agentDir: options.agentDir,
    skillPaths: enabledPaths,
    includeDefaults: false,
  });

  return {
    ...result,
    skills: [
      ...result.skills.filter(
        (skill) => !installedPaths.has(path.resolve(skill.filePath)),
      ),
      ...managedResult.skills,
    ],
    diagnostics: [...result.diagnostics, ...managedResult.diagnostics],
  };
}

export function getPiSettingsOverrides(
  settings: Readonly<Record<string, unknown>>,
): { defaultTools: ReturnType<typeof getEnabledPiBuiltinTools> } {
  return { defaultTools: getEnabledPiBuiltinTools(settings) };
}

export function applyPiSystemPromptOverride(
  base: string | undefined,
  customPrompt: string,
): string | undefined {
  return customPrompt.trim() ? customPrompt : base;
}

function readGlobalAgentsFile(
  filePath: string | undefined,
): { path: string; content: string } | undefined {
  if (!filePath || !existsSync(filePath)) return undefined;
  try {
    if (!statSync(filePath).isFile()) return undefined;
    return {
      path: filePath,
      content: readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""),
    };
  } catch {
    return undefined;
  }
}

function needsPromptModulePostProcessing(
  configuration: PromptModuleConfiguration,
): boolean {
  return Object.values(configuration.overrides).some((content) =>
    content.trim(),
  );
}

export function applyPiGlobalAgentsFileOverride(
  base: { agentsFiles: Array<{ path: string; content: string }> },
  globalAgentsFilePath: string | undefined,
): { agentsFiles: Array<{ path: string; content: string }> } {
  const globalAgentsFile = readGlobalAgentsFile(globalAgentsFilePath);
  if (!globalAgentsFile) return base;
  return {
    agentsFiles: [
      globalAgentsFile,
      ...base.agentsFiles.filter((file) => file.path !== globalAgentsFile.path),
    ],
  };
}

const piBuiltinToolNames: ReadonlySet<string> = new Set<string>(
  PI_BUILTIN_TOOLS.map(({ name }) => name),
);

type PiToolSession = {
  getActiveToolNames(): string[];
  setActiveToolsByName(toolNames: string[]): void;
};

export function mergePiBuiltinTools(
  activeToolNames: readonly string[],
  enabledBuiltinToolNames: readonly string[],
): string[] {
  const enabled = new Set(
    enabledBuiltinToolNames.filter((name) => piBuiltinToolNames.has(name)),
  );
  const merged = activeToolNames.filter(
    (name) => !piBuiltinToolNames.has(name) || enabled.has(name),
  );

  for (const name of enabledBuiltinToolNames) {
    if (piBuiltinToolNames.has(name) && !merged.includes(name)) {
      merged.push(name);
    }
  }
  return merged;
}

export function applyPiBuiltinTools(
  session: PiToolSession,
  enabledBuiltinToolNames: readonly string[],
): void {
  session.setActiveToolsByName(
    mergePiBuiltinTools(session.getActiveToolNames(), enabledBuiltinToolNames),
  );
}

async function executeMcpAction(
  session: any,
  params:
    | { action: "auth-start"; server: string }
    | { action: "auth-complete"; server: string; input: string },
): Promise<{ ok: boolean; message?: string; authorizationUrl?: string }> {
  const tool = session.getToolDefinition("mcp");
  if (!tool)
    return { ok: false, message: "MCP adapter is not loaded in this session" };
  const result = await tool.execute(
    `kiss-worker-mcp-${params.action}-${params.server}`,
    {
      ...params,
      ...(params.action === "auth-complete"
        ? { args: { redirectUrl: params.input } }
        : {}),
    },
    undefined,
    undefined,
    session.extensionRunner.createContext(),
  );
  const details = result?.details as Record<string, unknown> | undefined;
  const message = Array.isArray(result?.content)
    ? result.content
        .map((item: unknown) =>
          item &&
          typeof item === "object" &&
          typeof (item as { text?: unknown }).text === "string"
            ? (item as { text: string }).text
            : "",
        )
        .filter(Boolean)
        .join("\n")
    : undefined;
  if (details?.authenticated === true)
    return { ok: true, ...(message ? { message } : {}) };
  return {
    ok: false,
    ...(message ? { message } : {}),
    ...(typeof details?.authorizationUrl === "string"
      ? { authorizationUrl: details.authorizationUrl }
      : {}),
  };
}

export class PiSdkAdapter implements ManagedRuntimeFactory<AgentEvent> {
  readonly #runtime: any;
  readonly #controller: ModelController;
  readonly #agentDir: string;
  readonly #sessionDir: string;
  readonly #getSettings: () => AgentSettings;
  readonly #getPromptConfiguration: () => PromptModuleConfiguration;
  readonly #globalAgentsFilePath: string | undefined;
  readonly #skillPaths: readonly string[];
  readonly #getInstalledSkillPaths: () => ReadonlySet<string>;
  readonly #getEnabledSkillPaths: () => ReadonlySet<string>;
  readonly #mcpRuntime: PiMcpRuntimeBridge | undefined;

  private constructor(
    runtime: any,
    controller: ModelController,
    agentDir: string,
    sessionDir: string,
    getSettings: () => AgentSettings,
    getPromptConfiguration: () => PromptModuleConfiguration,
    globalAgentsFilePath: string | undefined,
    skillPaths: readonly string[],
    getInstalledSkillPaths: () => ReadonlySet<string>,
    getEnabledSkillPaths: () => ReadonlySet<string>,
    mcpRuntime: PiMcpRuntimeBridge | undefined,
  ) {
    this.#runtime = runtime;
    this.#controller = controller;
    this.#agentDir = agentDir;
    this.#sessionDir = sessionDir;
    this.#getSettings = getSettings;
    this.#getPromptConfiguration = getPromptConfiguration;
    this.#globalAgentsFilePath = globalAgentsFilePath;
    this.#skillPaths = skillPaths;
    this.#getInstalledSkillPaths = getInstalledSkillPaths;
    this.#getEnabledSkillPaths = getEnabledSkillPaths;
    this.#mcpRuntime = mcpRuntime;
  }

  static async create(options: PiRuntimeOptions): Promise<PiSdkAdapter> {
    const runtime = await ModelRuntime.create({
      authPath: path.join(options.agentDir, "auth.json"),
      modelsPath: path.join(options.agentDir, "models.json"),
      modelsStorePath: path.join(options.agentDir, "models-store.json"),
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    const controller = new ModelController(runtime, options.agentDir);
    await controller.initialize();
    return new PiSdkAdapter(
      runtime,
      controller,
      options.agentDir,
      options.sessionDir,
      options.getSettings ?? (() => ({})),
      options.getPromptConfiguration ??
        (() => ({
          customBase: "",
          overrides: {},
          append: "",
        })),
      options.globalAgentsFilePath,
      options.skillPaths,
      options.getInstalledSkillPaths,
      options.getEnabledSkillPaths,
      options.mcpRuntime,
    );
  }

  get controller(): ModelController {
    return this.#controller;
  }

  get runtime(): any {
    return this.#runtime;
  }

  async getPromptAssembly(
    configuration: PromptModuleConfiguration,
    cwd = process.cwd(),
  ) {
    const previewConfiguration = { ...configuration, append: "" };
    const settingsManager = SettingsManager.create(cwd, this.#agentDir);
    const resourceLoader = this.#createResourceLoader(
      cwd,
      settingsManager,
      createEventBus(),
      true,
      previewConfiguration,
    );
    await resourceLoader.reload();
    settingsManager.applyOverrides(getPiSettingsOverrides(this.#getSettings()));

    const created = await createAgentSession({
      cwd,
      agentDir: this.#agentDir,
      modelRuntime: this.#runtime,
      sessionManager: SessionManager.inMemory(cwd),
      settingsManager,
      resourceLoader,
    });
    try {
      const commandContext =
        created.session.extensionRunner.createCommandContext();
      return buildPiPromptAssembly(commandContext.getSystemPromptOptions(), {
        overrides: {
          ...configuration.overrides,
          ...(configuration.append.trim()
            ? { append: configuration.append }
            : {}),
        },
        nativePrompt: created.session.systemPrompt,
      });
    } finally {
      created.session.dispose();
    }
  }

  #createResourceLoader(
    cwd: string,
    settingsManager: SettingsManager,
    eventBus: ReturnType<typeof createEventBus>,
    includeCustomSystemPrompt: boolean,
    promptConfiguration = this.#getPromptConfiguration(),
  ): DefaultResourceLoader {
    const mcpExtensionPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "mcp-extension.ts",
    );
    const promptModuleExtension: ExtensionFactory | undefined =
      needsPromptModulePostProcessing(promptConfiguration)
        ? (pi: ExtensionAPI) => {
            pi.on("before_agent_start", (event) => ({
              systemPrompt: applyPiPromptModuleOverrides(
                event.systemPrompt,
                event.systemPromptOptions,
                promptConfiguration,
              ),
            }));
          }
        : undefined;

    return new DefaultResourceLoader({
      cwd,
      agentDir: this.#agentDir,
      settingsManager,
      eventBus,
      additionalExtensionPaths: [mcpExtensionPath],
      additionalSkillPaths: [...this.#skillPaths],
      skillsOverride: (result) =>
        applyPiSkillPreferences(result, {
          cwd,
          agentDir: this.#agentDir,
          installedSkillPaths: this.#getInstalledSkillPaths(),
          enabledSkillPaths: this.#getEnabledSkillPaths(),
        }),
      agentsFilesOverride: (result) =>
        applyPiGlobalAgentsFileOverride(result, this.#globalAgentsFilePath),
      ...(includeCustomSystemPrompt
        ? {
            systemPromptOverride: (base: string | undefined) =>
              applyPiSystemPromptOverride(base, promptConfiguration.customBase),
          }
        : {
            systemPromptOverride: () => undefined,
          }),
      appendSystemPromptOverride: (base) =>
        promptConfiguration.append.trim() ? [promptConfiguration.append] : base,
      ...(promptModuleExtension
        ? { extensionFactories: [promptModuleExtension] }
        : {}),
    });
  }

  async create(
    input: OpenSessionInput & {
      provider?: string;
      model?: string;
      thinkingLevel?: ThinkingLevel;
    },
  ): Promise<ManagedRuntime<AgentEvent>> {
    const selectedModel =
      input.provider && input.model
        ? this.#runtime.getModel(input.provider, input.model)
        : undefined;

    const sessionManager =
      input.sessionFile && existsSync(input.sessionFile)
        ? SessionManager.open(input.sessionFile, this.#sessionDir, input.cwd)
        : SessionManager.create(input.cwd, this.#sessionDir, {
            id: input.sessionId,
          });

    const settingsManager = SettingsManager.create(input.cwd, this.#agentDir);
    const mcpRuntime = this.#mcpRuntime;
    const eventBus = createEventBus();
    const mcpUnsubscribers = [
      eventBus.on(KISS_MCP_STATUS_EVENT, (raw) =>
        this.#mcpRuntime?.acceptStatus(input.sessionId, raw),
      ),
      eventBus.on(KISS_MCP_APPROVAL_EVENT, (raw) =>
        this.#mcpRuntime?.acceptApproval(input.sessionId, raw),
      ),
    ];
    const resourceLoader = this.#createResourceLoader(
      input.cwd,
      settingsManager,
      eventBus,
      true,
    );
    await resourceLoader.reload();
    settingsManager.applyOverrides(getPiSettingsOverrides(this.#getSettings()));

    const created = await createAgentSession({
      cwd: input.cwd,
      agentDir: this.#agentDir,
      modelRuntime: this.#runtime,
      model: selectedModel,
      ...(input.thinkingLevel && input.thinkingLevel !== "off"
        ? { thinkingLevel: input.thinkingLevel }
        : {}),
      sessionManager,
      settingsManager,
      resourceLoader,
    });

    const session = created.session;
    const modelRuntime = this.#runtime;
    let activeTurn: TurnContext | undefined;
    const listeners = new Set<(event: AgentEvent) => void>();

    const unsubscribe = session.subscribe((rawEvent: any) => {
      const serialized = serializeAgentEvent(
        rawEvent,
        input.sessionId,
        activeTurn,
      );
      if (serialized) {
        for (const listener of listeners) listener(serialized);
      }
    });

    const managedSession: ManagedSession<AgentEvent> & {
      rawSession: any;
      prompt(message: string, turnId?: string): Promise<void>;
      abort(): Promise<void>;
      setModel(provider: string, model: string): Promise<void>;
      setThinkingLevel(level: ThinkingLevel): Promise<void>;
      getHistory(): SessionHistory;
      getSelectedModel(): SessionSelectedModel | null;
      getThinkingLevel(): ThinkingLevel | null;
    } = {
      sessionId: input.sessionId,
      sessionFile: sessionManager.getSessionFile(),
      rawSession: session,
      async bindExtensions() {},
      async reloadSkills() {
        await session.reload();
      },
      async mcpAuthenticate(serverName: string) {
        return executeMcpAction(session, {
          action: "auth-start",
          server: serverName,
        });
      },
      async mcpAuthenticateComplete(serverName: string, input: string) {
        return executeMcpAction(session, {
          action: "auth-complete",
          server: serverName,
          input,
        });
      },
      async mcpLogout(serverName: string) {
        const command = session.extensionRunner.getCommand("mcp");
        if (!command)
          throw new Error("MCP adapter is not loaded in this session");
        await command.handler(
          `logout ${serverName}`,
          session.extensionRunner.createCommandContext(),
        );
      },
      setBuiltinTools(toolNames: readonly string[]) {
        applyPiBuiltinTools(session, toolNames);
      },
      subscribe(listener: (event: AgentEvent) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      async prompt(message: string, turnId?: string) {
        const context = createTurnContext(input.sessionId, turnId);
        activeTurn = context;
        try {
          await session.prompt(message);
        } catch (error) {
          const eventId =
            `${input.sessionId}:${context.turnId}:event-${++eventSequence}` as EventId;
          if (!context.aborted) {
            const agentError: AgentEvent = {
              type: "agent_error",
              sessionId: input.sessionId,
              turnId: context.turnId,
              messageId: context.messageId,
              eventId,
              code: "PI_AGENT_ERROR",
              message:
                error instanceof Error ? error.message : "Pi prompt failed",
            };
            for (const listener of listeners) listener(agentError);
          }
          throw error;
        } finally {
          if (activeTurn === context) activeTurn = undefined;
        }
      },
      async abort() {
        if (activeTurn) activeTurn.aborted = true;
        await session.abort();
      },
      async setModel(provider: string, modelId: string) {
        await switchPiSessionModel(session, modelRuntime, provider, modelId);
      },
      async setThinkingLevel(level: ThinkingLevel) {
        session.setThinkingLevel(level);
      },
      getHistory(): SessionHistory {
        return serializeHistory(session.messages);
      },
      getSelectedModel(): SessionSelectedModel | null {
        const m = session.model;
        if (!m) return null;
        return {
          provider: m.provider,
          id: m.id,
          name: m.name || m.id,
          reasoning: Boolean(m.reasoning),
          thinkingLevels: (m.thinkingLevelMap
            ? Object.keys(m.thinkingLevelMap)
            : []) as ThinkingLevel[],
          input: Array.isArray(m.input) ? (m.input as ModelInput[]) : ["text"],
        };
      },
      getThinkingLevel(): ThinkingLevel | null {
        return (session.thinkingLevel ?? null) as ThinkingLevel | null;
      },
    };

    return {
      session: managedSession,
      async dispose() {
        for (const unsubscribe of mcpUnsubscribers) unsubscribe();
        mcpRuntime?.removeSession(input.sessionId);
        unsubscribe();
        listeners.clear();
        await session.dispose();
      },
    };
  }
}
