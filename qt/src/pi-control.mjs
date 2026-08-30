import { createInterface } from "node:readline";
import { existsSync, realpathSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createModelAccessController } from "./model-access.mjs";

const modulePath = process.env.KISS_WORKER_PI_MODULE;
const configuredAgentDir = process.env.KISS_WORKER_PI_AGENT_DIR;
const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const pendingPrompts = new Map();
let promptSequence = 0;
let turnSequence = 0;
let eventSequence = 0;
let runtime;
let modelAccess;
let createAgentSession;
let SessionManager;
let activeLogin = false;
let activeSession;
let activeSessionId = "";
let activeUnsubscribe;
let activeTurn;
let activePrompt;
let operationQueue = Promise.resolve();

function write(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function failure(id, message, scope = "model", command = "", extra = {}) {
  write({
    type: "response",
    scope,
    id,
    command,
    success: false,
    error: message,
    ...extra,
  });
}

function success(id, data, scope = "model", command = "") {
  write({ type: "response", scope, id, command, success: true, data });
}

function safeMessage(command) {
  switch (command) {
    case "set_api_key":
      return "Pi 未接受该 API Key 或供应商。";
    case "login":
      return "Pi OAuth 登录未完成。";
    case "logout":
      return "Pi 登出未完成。";
    case "check":
      return "Pi 连接检查失败。";
    case "save_provider":
      return "自定义供应商保存失败。";
    case "add_builtin_provider":
      return "Pi 内置供应商添加失败。";
    case "delete_provider":
      return "供应商删除失败。";
    case "save_model":
      return "模型配置保存失败。";
    case "set_provider_enabled":
    case "set_provider_order":
    case "set_model_enabled":
      return "模型接入状态更新失败。";
    case "open_session":
      return "Pi 会话暂时无法打开。";
    case "set_model":
      return "Pi 未接受该模型。";
    case "set_thinking_level":
      return "Pi 未接受该思考强度。";
    case "prompt":
      return "Pi 无法处理这条消息。";
    default:
      return "Pi Node sidecar 操作失败。";
  }
}

function serializeModel(model) {
  if (!model) return null;
  const thinkingLevels = model.reasoning
    ? levels.filter((level) => model.thinkingLevelMap?.[level] !== null)
    : [];
  return {
    provider: model.provider,
    id: model.id,
    name: model.name,
    reasoning: Boolean(model.reasoning),
    thinkingLevels,
    input: Array.isArray(model.input) ? model.input : ["text"],
  };
}

function textValue(value) {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    return value
      .map((part) =>
        typeof part === "string"
          ? part
          : part?.type === "text"
            ? (part.text ?? "")
            : "",
      )
      .join("");
  }
  if (typeof value === "object" && value.type === "text")
    return value.text ?? "";
  return JSON.stringify(value);
}

function isoTimestamp(value) {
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

function serializeHistory(messages) {
  const normalized = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const role = message?.role;
    if (role === "user") {
      const createdAt = isoTimestamp(message.timestamp);
      normalized.push({
        role,
        content: textValue(message.content),
        ...(createdAt ? { createdAt } : {}),
      });
      continue;
    }
    if (role === "assistant") {
      const blocks = Array.isArray(message.content) ? message.content : [];
      const tools = blocks
        .filter((block) => block?.type === "toolCall")
        .map((block) => ({
          id: block.id ?? "",
          name: block.name ?? "",
          output: "",
          isError: false,
        }));
      const stopReason = message.stopReason ?? "";
      const createdAt = isoTimestamp(message.timestamp);
      const normalizedMessage = {
        role,
        content: textValue(message.content),
        tools,
        stopReason,
        ...(createdAt ? { createdAt } : {}),
      };
      if (message.errorMessage)
        normalizedMessage.errorMessage = message.errorMessage;
      normalized.push(normalizedMessage);
      continue;
    }
    if (role === "toolResult") {
      const previous = normalized.at(-1);
      const tool = {
        id: message.toolCallId ?? "",
        name: message.toolName ?? "",
        output: textValue(message.content),
        isError: Boolean(message.isError),
      };
      if (previous?.role === "assistant" && Array.isArray(previous.tools)) {
        const existing = previous.tools.findIndex(
          (item) => item.id === tool.id,
        );
        if (existing >= 0) previous.tools[existing] = tool;
        else previous.tools.push(tool);
      }
      continue;
    }
    if (role === "bashExecution") {
      const previous = normalized.at(-1);
      if (previous?.role === "assistant" && Array.isArray(previous.tools)) {
        previous.tools.push({
          id: `bash-${index}`,
          name: "bash",
          output: message.output ?? "",
          isError: Boolean(message.cancelled) || message.exitCode !== 0,
        });
      }
    }
  }
  return { messages: normalized };
}

function createTurnContext(sessionId, requestedTurnId) {
  const turnId =
    typeof requestedTurnId === "string" &&
    /^[^/\\\0]{1,128}$/.test(requestedTurnId) &&
    requestedTurnId.trim().length > 0
      ? requestedTurnId
      : `turn-${++turnSequence}`;
  return {
    sessionId,
    turnId,
    assistantSegment: 0,
    messageId: `${turnId}-assistant-0`,
    assistantMessageEnded: false,
    ended: false,
  };
}

function eventIdentity(context, includeMessage = false) {
  if (!context) return {};
  return {
    eventId: `${context.sessionId}:${context.turnId}:event-${++eventSequence}`,
    turnId: context.turnId,
    ...(includeMessage ? { messageId: context.messageId } : {}),
  };
}

function nextAssistantSegment(context) {
  if (!context) return;
  if (context.assistantMessageEnded) {
    context.assistantSegment += 1;
    context.messageId = `${context.turnId}-assistant-${context.assistantSegment}`;
    context.assistantMessageEnded = false;
  }
}

function serializeAgentEvent(event, sessionId, context = activeTurn) {
  if (!event || typeof event.type !== "string") return null;
  const identity = eventIdentity(context);
  const messageIdentity = () =>
    context ? { messageId: context.messageId } : {};
  const base = { type: event.type, sessionId, ...identity };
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
      nextAssistantSegment(context);
      return {
        ...base,
        ...messageIdentity(),
        assistantMessageEvent: {
          type: messageEvent.type,
          delta: messageEvent.delta,
        },
      };
    }
    case "message_end": {
      const message = event.message;
      if (!message || message.role !== "assistant") return null;
      if (context) context.assistantMessageEnded = true;
      return {
        type: "assistant_message_end",
        sessionId,
        ...identity,
        ...messageIdentity(),
        content: textValue(message.content),
        stopReason: message.stopReason ?? "",
        ...(message.errorMessage
          ? { errorMessage: message.errorMessage }
          : {}),
      };
    }
    case "turn_end": {
      const message = event.message;
      if (
        !message ||
        (message.stopReason !== "error" && message.stopReason !== "aborted")
      ) {
        return null;
      }
      return {
        ...base,
        ...messageIdentity(),
        message: {
          stopReason: message.stopReason,
          errorMessage: message.errorMessage ?? "",
        },
      };
    }
    case "tool_execution_start":
      return {
        ...base,
        ...messageIdentity(),
        toolCallId: event.toolCallId ?? "",
        toolName: event.toolName ?? "",
      };
    case "tool_execution_update":
      return {
        ...base,
        ...messageIdentity(),
        toolCallId: event.toolCallId ?? "",
        toolName: event.toolName ?? "",
        partialResult: textValue(event.partialResult),
      };
    case "tool_execution_end":
      return {
        ...base,
        ...messageIdentity(),
        toolCallId: event.toolCallId ?? "",
        toolName: event.toolName ?? "",
        result: textValue(event.result),
        isError: Boolean(event.isError),
      };
    case "agent_start":
      return base;
    case "agent_end":
    case "agent_settled":
      if (context?.ended) return null;
      if (context) context.ended = true;
      return { ...base, type: "agent_end" };
    default:
      return null;
  }
}

function emitAgentEvent(event) {
  const serialized = serializeAgentEvent(event, activeSessionId, activeTurn);
  if (serialized) write(serialized);
}

function assertDirectory(value, label) {
  if (typeof value !== "string" || !path.isAbsolute(value)) {
    throw new Error(`Invalid ${label} directory`);
  }
  const resolved = path.resolve(value);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new Error(`Invalid ${label} directory`);
  }
  return resolved;
}

function assertSessionFile(value, sessionDir) {
  if (typeof value !== "string" || !path.isAbsolute(value)) return undefined;
  const resolved = path.resolve(value);
  const relative = path.relative(sessionDir, resolved);
  if (
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !existsSync(resolved)
  ) {
    throw new Error("Invalid Pi session file");
  }
  return resolved;
}

async function disposeActiveSession() {
  if (activeUnsubscribe) activeUnsubscribe();
  activeUnsubscribe = undefined;
  if (activeSession) activeSession.dispose();
  activeSession = undefined;
  activeSessionId = "";
  activeTurn = undefined;
  activePrompt = undefined;
}

async function openSession(command) {
  const projectPath = assertDirectory(command.projectPath, "project");
  const agentDir = assertDirectory(command.agentDir, "agent data");
  const sessionDir = assertDirectory(command.sessionDir, "session");
  const sessionId = command.sessionId;
  if (typeof sessionId !== "string" || !/^[^/\\\0]{1,128}$/.test(sessionId)) {
    throw new Error("Invalid session ID");
  }
  if (realpathSync(agentDir) !== realpathSync(configuredAgentDir)) {
    throw new Error("Pi agent data directory does not match the sidecar root");
  }
  const sessionFile = assertSessionFile(command.sessionFile, sessionDir);
  const provider = command.provider ?? "";
  const modelId = command.modelId ?? "";
  if ((provider && !modelId) || (!provider && modelId)) {
    throw new Error("Pi model configuration is incomplete");
  }
  const selectedModel =
    provider && modelId ? runtime.getModel(provider, modelId) : undefined;
  if (provider && modelId && !selectedModel)
    throw new Error("Pi model is unavailable");
  const thinkingLevel = command.thinkingLevel ?? "";
  if (thinkingLevel && !levels.includes(thinkingLevel)) {
    throw new Error("Pi thinking level is invalid");
  }

  await disposeActiveSession();
  const sessionManager = sessionFile
    ? SessionManager.open(sessionFile, sessionDir, projectPath)
    : SessionManager.create(projectPath, sessionDir, { id: sessionId });
  if (sessionManager.getSessionId() !== sessionId) {
    throw new Error("Pi session ID does not match the requested session");
  }
  const created = await createAgentSession({
    cwd: projectPath,
    agentDir,
    modelRuntime: runtime,
    model: selectedModel,
    thinkingLevel: thinkingLevel || undefined,
    sessionManager,
  });
  activeSession = created.session;
  activeSessionId = sessionId;
  activeUnsubscribe = activeSession.subscribe(emitAgentEvent);
  write({
    type: "session_ready",
    sessionId,
    projectPath,
    history: serializeHistory(activeSession.messages),
    model: serializeModel(activeSession.model),
    thinkingLevel: activeSession.thinkingLevel,
  });
  success(command.id ?? "", undefined, "session", "open_session");
}

async function closeSession(command) {
  if (command.sessionId && command.sessionId !== activeSessionId) return;
  await disposeActiveSession();
  success(command.id ?? "", undefined, "session", "close_session");
}

async function setModel(command) {
  if (!activeSession || command.sessionId !== activeSessionId) {
    failure(
      command.id ?? "",
      "Pi session is not open.",
      "session",
      "set_model",
    );
    return;
  }
  const model = runtime.getModel(command.provider, command.modelId);
  if (!model) {
    failure(
      command.id ?? "",
      "Pi model is unavailable.",
      "session",
      "set_model",
    );
    return;
  }
  await activeSession.setModel(model);
  success(command.id ?? "", undefined, "session", "set_model");
}

async function setThinkingLevel(command) {
  if (!activeSession || command.sessionId !== activeSessionId) {
    failure(
      command.id ?? "",
      "Pi session is not open.",
      "session",
      "set_thinking_level",
    );
    return;
  }
  if (!levels.includes(command.level)) {
    failure(
      command.id ?? "",
      "Pi thinking level is invalid.",
      "session",
      "set_thinking_level",
    );
    return;
  }
  activeSession.setThinkingLevel(command.level);
  success(command.id ?? "", undefined, "session", "set_thinking_level");
}

function prompt(command) {
  if (!activeSession || command.sessionId !== activeSessionId) {
    failure(command.id ?? "", "Pi session is not open.", "session", "prompt");
    return;
  }
  if (typeof command.message !== "string" || !command.message.trim()) {
    failure(
      command.id ?? "",
      "Prompt must not be empty.",
      "session",
      "prompt",
      typeof command.turnId === "string" ? { turnId: command.turnId } : {},
    );
    return;
  }
  if (activePrompt) {
    failure(
      command.id ?? "",
      "Pi prompt is already running.",
      "session",
      "prompt",
      typeof command.turnId === "string" ? { turnId: command.turnId } : {},
    );
    return;
  }
  const session = activeSession;
  const sessionId = activeSessionId;
  const context = createTurnContext(sessionId, command.turnId);
  activeTurn = context;
  success(command.id ?? "", undefined, "session", "prompt");
  const promptPromise = Promise.resolve().then(() => session.prompt(command.message));
  activePrompt = promptPromise;
  void promptPromise
    .catch((error) => {
      if (activeSession !== session || activeSessionId !== sessionId || activeTurn !== context) {
        return;
      }
      write({
        type: "agent_error",
        sessionId,
        ...eventIdentity(context, true),
        code: "PI_AGENT_ERROR",
        message: error instanceof Error ? error.message : safeMessage("prompt"),
      });
    })
    .finally(() => {
      if (activePrompt === promptPromise) activePrompt = undefined;
    });
}

async function abort(command) {
  if (!activeSession || command.sessionId !== activeSessionId) {
    failure(command.id ?? "", "Pi session is not open.", "session", "abort");
    return;
  }
  await activeSession.abort();
  success(command.id ?? "", undefined, "session", "abort");
}

async function serializeCatalog() {
  return modelAccess.catalog();
}

async function handleModelCommand(command) {
  const id = typeof command.id === "string" ? command.id : "";
  const name = typeof command.type === "string" ? command.type : "";
  if (name === "catalog" || name === "check") {
    const providerId = command.providerId;
    if (name === "check") {
      if (typeof providerId !== "string" || !runtime.getProvider(providerId)) {
        failure(id, "未知的 Pi 供应商。");
        return;
      }
      await runtime.checkAuth(providerId);
    }
    success(
      id,
      await modelAccess.refresh(
        typeof providerId === "string" ? providerId : undefined,
      ),
    );
    return;
  }
  if (name === "set_api_key") {
    const providerId = command.providerId;
    const apiKey = command.apiKey;
    if (
      typeof providerId !== "string" ||
      !runtime.getProvider(providerId)?.auth?.apiKey ||
      typeof apiKey !== "string" ||
      apiKey.length === 0 ||
      apiKey.length > 8192 ||
      apiKey.includes("\u0000")
    ) {
      failure(id, "API Key 无效。");
      return;
    }
    await runtime.login(providerId, "api_key", {
      prompt() {
        return apiKey;
      },
      notify() {},
    });
    success(id, await modelAccess.refresh(providerId));
    return;
  }
  if (name === "logout") {
    const providerId = command.providerId;
    if (typeof providerId !== "string" || !runtime.getProvider(providerId)) {
      failure(id, "未知的 Pi 供应商。");
      return;
    }
    await runtime.logout(providerId);
    success(id, await modelAccess.refresh(providerId));
    return;
  }
  if (name === "login") {
    const providerId = command.providerId;
    if (
      activeLogin ||
      typeof providerId !== "string" ||
      !runtime.getProvider(providerId)
    ) {
      failure(
        id,
        activeLogin ? "已有 Pi 登录流程正在进行。" : "未知的 Pi 供应商。",
      );
      return;
    }
    const provider = runtime.getProvider(providerId);
    if (!provider.auth?.oauth) {
      failure(id, "该 Pi 供应商不支持 OAuth。");
      return;
    }
    activeLogin = true;
    try {
      await runtime.login(providerId, "oauth", {
        prompt(promptValue) {
          const promptId = `prompt-${++promptSequence}`;
          write({
            type: "auth_prompt",
            scope: "model",
            requestId: id,
            promptId,
            prompt: {
              type: promptValue.type,
              message: promptValue.message,
              placeholder: promptValue.placeholder,
              options:
                promptValue.type === "select" ? promptValue.options : undefined,
            },
          });
          return new Promise((resolve, reject) => {
            pendingPrompts.set(promptId, { resolve, reject });
          });
        },
        notify(event) {
          write({ type: "auth_event", scope: "model", requestId: id, event });
        },
      });
      success(id, await modelAccess.refresh(providerId));
    } finally {
      activeLogin = false;
    }
    return;
  }
  if (name === "save_provider") {
    success(id, await modelAccess.saveProvider(command.config));
    return;
  }
  if (name === "add_builtin_provider") {
    const providerId = command.providerId;
    if (typeof providerId !== "string") {
      failure(id, "Pi 内置供应商 ID 无效。");
      return;
    }
    success(id, await modelAccess.addBuiltinProvider(providerId));
    return;
  }
  if (name === "delete_provider") {
    const providerId = command.providerId;
    if (typeof providerId !== "string") {
      failure(id, "供应商 ID 无效。");
      return;
    }
    success(id, await modelAccess.deleteProvider(providerId));
    return;
  }
  if (name === "set_provider_enabled") {
    const providerId = command.providerId;
    if (
      typeof providerId !== "string" ||
      typeof command.enabled !== "boolean"
    ) {
      failure(id, "供应商状态无效。");
      return;
    }
    success(
      id,
      await modelAccess.setProviderEnabled(providerId, command.enabled),
    );
    return;
  }
  if (name === "set_provider_order") {
    if (
      !Array.isArray(command.providerIds) ||
      command.providerIds.some((providerId) => typeof providerId !== "string")
    ) {
      failure(id, "供应商排序无效。");
      return;
    }
    success(id, await modelAccess.setProviderOrder(command.providerIds));
    return;
  }
  if (name === "save_model") {
    success(id, await modelAccess.saveModel(command.config));
    return;
  }
  if (name === "set_model_enabled") {
    if (
      typeof command.providerId !== "string" ||
      typeof command.modelId !== "string" ||
      typeof command.enabled !== "boolean"
    ) {
      failure(id, "模型状态无效。");
      return;
    }
    success(
      id,
      await modelAccess.setModelEnabled(
        command.providerId,
        command.modelId,
        command.enabled,
      ),
    );
    return;
  }
  failure(id, "未知的 Pi 模型操作。");
}

async function handle(command) {
  const id = typeof command.id === "string" ? command.id : "";
  const name = typeof command.type === "string" ? command.type : "";
  try {
    if (name === "auth_prompt_response") {
      const pending = pendingPrompts.get(command.promptId);
      if (!pending) return;
      pendingPrompts.delete(command.promptId);
      if (command.cancelled) pending.reject(new Error("cancelled"));
      else
        pending.resolve(typeof command.value === "string" ? command.value : "");
      return;
    }
    if (name === "open_session") {
      await openSession(command);
      return;
    }
    if (name === "close_session") {
      await closeSession(command);
      return;
    }
    if (name === "prompt") {
      prompt(command);
      return;
    }
    if (name === "abort") {
      await abort(command);
      return;
    }
    if (name === "set_model") {
      await setModel(command);
      return;
    }
    if (name === "set_thinking_level") {
      await setThinkingLevel(command);
      return;
    }
    await handleModelCommand(command);
  } catch (error) {
    const message = error instanceof Error ? error.message : safeMessage(name);
    const scope = [
      "open_session",
      "close_session",
      "prompt",
      "abort",
      "set_model",
      "set_thinking_level",
    ].includes(name)
      ? "session"
      : "model";
    failure(id, message || safeMessage(name), scope, name);
  }
}

try {
  if (!modulePath || !configuredAgentDir)
    throw new Error("Pi SDK path is not configured");
  const sdk = await import(pathToFileURL(path.resolve(modulePath)).href);
  const { ModelRuntime } = sdk;
  const piAiRoot = path.resolve(
    path.dirname(path.resolve(modulePath)),
    "../node_modules/@earendil-works/pi-ai/dist",
  );
  const piAi = await import(
    pathToFileURL(path.join(piAiRoot, "index.js")).href
  );
  const anthropicApi = await import(
    pathToFileURL(path.join(piAiRoot, "api/anthropic-messages.lazy.js")).href
  );
  const openaiCompletionsApi = await import(
    pathToFileURL(path.join(piAiRoot, "api/openai-completions.lazy.js")).href
  );
  const openaiResponsesApi = await import(
    pathToFileURL(path.join(piAiRoot, "api/openai-responses.lazy.js")).href
  );
  ({ createAgentSession, SessionManager } = sdk);
  runtime = await ModelRuntime.create({
    authPath: path.join(configuredAgentDir, "auth.json"),
    modelsPath: path.join(configuredAgentDir, "models.json"),
    modelsStorePath: path.join(configuredAgentDir, "models-store.json"),
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  modelAccess = createModelAccessController({
    runtime,
    agentDir: configuredAgentDir,
    piAi,
    apiFactories: {
      "anthropic-messages": anthropicApi.anthropicMessagesApi,
      "openai-completions": openaiCompletionsApi.openAICompletionsApi,
      "openai-responses": openaiResponsesApi.openAIResponsesApi,
    },
  });
  await modelAccess.initialize();
  write({ type: "ready" });
} catch {
  write({
    type: "fatal",
    code: "PI_SDK_UNAVAILABLE",
    message: "Pi SDK 不可用，请确认已安装 Node 版 Pi。",
  });
  process.exitCode = 1;
}

if (runtime) {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on("line", (line) => {
    if (!line.trim()) return;
    try {
      const command = JSON.parse(line);
      if (command.type === "auth_prompt_response") void handle(command);
      else operationQueue = operationQueue.then(() => handle(command));
    } catch {
      failure("", "Pi Node sidecar 请求格式无效。");
    }
  });
}
