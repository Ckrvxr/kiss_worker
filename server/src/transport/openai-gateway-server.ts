import {
  createServer,
  type IncomingMessage,
  type Server as NodeServer,
  type ServerResponse,
} from "node:http";
import { randomUUID } from "node:crypto";
import type {
  AgentModel,
  AgentModelCatalog,
  SessionId,
  SessionSnapshot,
} from "@kiss-worker/protocol";
import type { ContextSettingsStore } from "../application/storage-ports.js";
import type { ModelManagementPort } from "../application/model-management-port.js";
import type {
  SessionApplicationPort,
  SessionCreationTarget,
} from "../application/session-ports.js";

const DEFAULT_URL = "http://127.0.0.1:4010";
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGES = 200;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

type GatewayMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: unknown;
};

type GatewayRequest = {
  model?: unknown;
  messages?: unknown;
  stream?: unknown;
};

type GatewayError = {
  error: { message: string; type: string; code: string };
};

export interface ModelGatewayServerOptions {
  settings: Pick<ContextSettingsStore, "getSetting">;
  sessions: SessionCreationTarget &
    Pick<SessionApplicationPort, "getSessionSnapshot">;
  models: Pick<ModelManagementPort, "catalog">;
  cwd: string;
}

function settingUrl(
  settings: Pick<ContextSettingsStore, "getSetting">,
): string {
  const value = settings.getSetting("proxy-url");
  return typeof value === "string" && value.trim() ? value.trim() : DEFAULT_URL;
}

function isEnabled(
  settings: Pick<ContextSettingsStore, "getSetting">,
): boolean {
  return settings.getSetting("proxy-enabled") === true;
}

function writeJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  if (response.headersSent) return;
  const data = JSON.stringify(body);
  response.statusCode = status;
  response.setHeader("content-type", "application/json");
  response.setHeader("content-length", Buffer.byteLength(data));
  response.end(data);
}

function writeError(
  response: ServerResponse,
  status: number,
  message: string,
  type = "invalid_request_error",
): void {
  const body: GatewayError = {
    error: { message: message.slice(0, 512), type, code: String(status) },
  };
  writeJson(response, status, body);
}

async function readJson(request: IncomingMessage): Promise<GatewayRequest> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("Request body too large");
    chunks.push(buffer);
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Request body must be a JSON object");
  }
  return parsed as GatewayRequest;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return typeof part.text === "string" ? part.text : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function parseMessages(value: unknown): GatewayMessage[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_MESSAGES
  ) {
    throw new Error("messages must contain between 1 and 200 items");
  }
  return value.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Each message must be an object");
    }
    const record = item as Record<string, unknown>;
    if (
      record.role !== "system" &&
      record.role !== "user" &&
      record.role !== "assistant" &&
      record.role !== "tool"
    ) {
      throw new Error("Message role is invalid");
    }
    const content = messageText(record.content);
    if (!content && record.role !== "assistant") {
      throw new Error("Message content is required");
    }
    return { role: record.role, content };
  });
}

function promptFromMessages(messages: readonly GatewayMessage[]): string {
  return messages
    .map((message) => `[${message.role}]\n${messageText(message.content)}`)
    .join("\n\n")
    .slice(0, 1_000_000);
}

function modelForRequest(
  catalog: AgentModelCatalog,
  requested: unknown,
): AgentModel {
  const models = catalog.availableModels;
  if (models.length === 0)
    throw new Error("No authenticated model is available");
  if (requested === undefined) return models[0]!;
  if (typeof requested !== "string" || !requested.trim()) {
    throw new Error("model must be a non-empty string");
  }
  const normalized = requested.trim();
  const match = models.find(
    (model) =>
      model.id === normalized ||
      `${model.providerId}/${model.id}` === normalized ||
      model.alias === normalized,
  );
  if (!match) throw new Error(`Model is unavailable: ${normalized}`);
  return match;
}

function assistantContent(session: unknown): string {
  if (!session || typeof session !== "object") return "";
  const history = (session as { history?: unknown }).history;
  if (!history || typeof history !== "object") return "";
  const messages = (history as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) return "";
  const assistant = [...messages]
    .reverse()
    .find(
      (message) =>
        message &&
        typeof message === "object" &&
        (message as { role?: unknown }).role === "assistant",
    ) as { content?: unknown; errorMessage?: unknown } | undefined;
  if (!assistant) return "";
  if (typeof assistant.errorMessage === "string" && assistant.errorMessage) {
    throw new Error(assistant.errorMessage);
  }
  return typeof assistant.content === "string" ? assistant.content : "";
}

async function waitForAssistant(
  sessions: Pick<SessionApplicationPort, "getSessionSnapshot">,
  sessionId: SessionId,
): Promise<SessionSnapshot> {
  const deadline = Date.now() + 10 * 60_000;
  let observedRunning = false;
  while (Date.now() < deadline) {
    const snapshot = await sessions.getSessionSnapshot(sessionId);
    observedRunning ||= snapshot.isStreaming;
    if (
      observedRunning &&
      !snapshot.isStreaming &&
      (snapshot.attentionState === "completed" ||
        snapshot.attentionState === "error" ||
        snapshot.attentionState === "interrupted")
    ) {
      if (snapshot.attentionState === "error") {
        throw new Error(
          snapshot.history.messages.at(-1)?.errorMessage ??
            "Model request failed",
        );
      }
      if (snapshot.attentionState === "interrupted") {
        throw new Error("Model request was interrupted");
      }
      return snapshot;
    }
    await new Promise<void>((resolve) =>
      setTimeout(resolve, observedRunning ? 100 : 10),
    );
  }
  throw new Error("Model request timed out");
}

export class ModelGatewayServer {
  readonly #options: ModelGatewayServerOptions;
  #server: NodeServer | undefined;
  #url: string | undefined;
  #error: string | undefined;

  constructor(options: ModelGatewayServerOptions) {
    this.#options = options;
  }

  isListening(): boolean {
    return this.#server?.listening === true;
  }

  get error(): string | undefined {
    return this.#error;
  }

  get url(): string | undefined {
    return this.#url;
  }

  async syncFromSettings(): Promise<void> {
    this.#error = undefined;
    if (!isEnabled(this.#options.settings)) {
      await this.stop();
      return;
    }
    const configured = settingUrl(this.#options.settings);
    let parsed: URL;
    try {
      parsed = new URL(configured);
    } catch {
      this.#error = "Reverse proxy URL is invalid";
      await this.stop();
      return;
    }
    if (parsed.protocol !== "http:" || !LOOPBACK_HOSTS.has(parsed.hostname)) {
      this.#error = "Reverse proxy must listen on loopback HTTP";
      await this.stop();
      return;
    }
    const normalized = `http://${parsed.hostname}:${parsed.port || "80"}`;
    if (this.isListening() && this.#url === normalized) return;
    await this.stop();
    const server = createServer((request, response) => {
      void this.#handle(request, response);
    });
    this.#server = server;
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(Number(parsed.port || 80), parsed.hostname);
      });
      const address = server.address();
      const listeningPort =
        address && typeof address === "object"
          ? address.port
          : Number(parsed.port || 80);
      this.#url = `http://${parsed.hostname}:${listeningPort}`;
    } catch (error: unknown) {
      this.#server = undefined;
      this.#url = undefined;
      this.#error =
        error instanceof Error
          ? error.message
          : "Reverse proxy failed to start";
      throw error;
    }
  }

  async stop(): Promise<void> {
    const server = this.#server;
    this.#server = undefined;
    this.#url = undefined;
    if (!server) return;
    await new Promise<void>((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  }

  async #handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (request.method === "GET" && request.url === "/v1/models") {
      try {
        const catalog = await this.#options.models.catalog();
        writeJson(response, 200, {
          object: "list",
          data: catalog.availableModels.map((model) => ({
            id: `${model.providerId}/${model.id}`,
            object: "model",
            created: 0,
            owned_by: model.providerId,
          })),
        });
      } catch (error: unknown) {
        writeError(
          response,
          503,
          error instanceof Error ? error.message : "Model catalog unavailable",
          "server_error",
        );
      }
      return;
    }
    if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
      writeError(response, 404, "Resource not found");
      return;
    }
    try {
      const body = await readJson(request);
      const messages = parseMessages(body.messages);
      const catalog = await this.#options.models.catalog();
      const model = modelForRequest(catalog, body.model);
      const createdSession = await this.#options.sessions.createSession({
        title: `[API] ${model.id}`,
        cwd: this.#options.cwd,
        provider: model.providerId,
        model: model.id,
        prompt: promptFromMessages(messages),
      });
      if (
        !createdSession ||
        typeof createdSession !== "object" ||
        typeof (createdSession as { id?: unknown }).id !== "string"
      ) {
        throw new Error("Session was not created");
      }
      const completed = await waitForAssistant(
        this.#options.sessions,
        (createdSession as { id: string }).id as SessionId,
      );
      const content = assistantContent(completed) || "";
      const id = `chatcmpl-${randomUUID().replaceAll("-", "")}`;
      const created = Math.floor(Date.now() / 1000);
      if (body.stream === true) {
        response.statusCode = 200;
        response.setHeader("content-type", "text/event-stream");
        response.setHeader("cache-control", "no-cache");
        response.setHeader("connection", "keep-alive");
        response.write(
          `data: ${JSON.stringify({
            id,
            object: "chat.completion.chunk",
            created,
            model: `${model.providerId}/${model.id}`,
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content },
                finish_reason: "stop",
              },
            ],
          })}\n\n`,
        );
        response.end("data: [DONE]\n\n");
        return;
      }
      writeJson(response, 200, {
        id,
        object: "chat.completion",
        created,
        model: `${model.providerId}/${model.id}`,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content },
            finish_reason: "stop",
          },
        ],
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Gateway request failed";
      writeError(
        response,
        message === "Request body too large" ? 413 : 400,
        message,
      );
    }
  }
}
