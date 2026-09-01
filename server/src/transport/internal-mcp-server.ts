import {
  createServer,
  type IncomingMessage,
  type Server as NodeServer,
  type ServerResponse,
} from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { SystemOperationsPort } from "../application/transport-ports.js";
import type {
  ScheduledCommand,
  ScheduledCommandPort,
} from "../application/command-ports.js";
import type {
  ScheduledTaskId,
  ScheduledTaskSchedule,
  ScheduledTasksResponse,
  SystemCommandResult,
} from "@kiss-worker/protocol";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 0;
const MCP_PATH = "/mcp";
const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_RESULT_CHARS = 100_000;

type McpEntry = {
  server: Server;
  transport: StreamableHTTPServerTransport;
};

export interface InternalMcpServerOptions {
  system: SystemOperationsPort & {
    execute(input: {
      executable: string;
      args: readonly string[];
      cwd?: string;
      timeoutMs?: number;
      maxOutputBytes?: number;
    }): Promise<SystemCommandResult>;
  };
  scheduled: ScheduledCommandPort & {
    snapshot(): ScheduledTasksResponse;
  };
  host?: string;
  port?: number;
  token?: string;
}

export type InternalMcpReady = {
  host: string;
  port: number;
  url: string;
  token: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function argsOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function textArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${key} is required`);
  }
  return value;
}

function requiredStringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string") throw new Error(`${key} must be a string`);
  return value;
}

function optionalTextArg(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`${key} must be a string`);
  return value;
}

function stringArrayArg(args: Record<string, unknown>, key: string): string[] {
  const value = args[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${key} must be an array of strings`);
  }
  return value as string[];
}

function optionalIntegerArg(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`${key} must be an integer`);
  }
  return value;
}

function resultText(value: unknown): string {
  let text: string;
  if (typeof value === "string") text = value;
  else {
    try {
      text = JSON.stringify(value, null, 2) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  return text.length > MAX_RESULT_CHARS
    ? `${text.slice(0, MAX_RESULT_CHARS)}\n[truncated]`
    : text;
}

function textResult(
  value: unknown,
  isError = false,
): {
  content: [{ type: "text"; text: string }];
  isError?: boolean;
} {
  return {
    content: [{ type: "text", text: resultText(value) }],
    ...(isError ? { isError: true } : {}),
  };
}

function authMatches(request: IncomingMessage, token: string): boolean {
  const header = request.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  const received = Buffer.from(header.slice("Bearer ".length), "utf8");
  const expected = Buffer.from(token, "utf8");
  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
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

function createMcpServer(options: InternalMcpServerOptions): Server {
  const server = new Server(
    { name: "kiss-worker-internal", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "kiss_worker_system_status",
        description: "Read the current macOS host and Node runtime status.",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_list_directory",
        description: "List entries in an absolute directory path.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "Absolute directory path" },
            limit: { type: "integer", minimum: 1, maximum: 2000 },
          },
          required: ["path"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_read_file",
        description: "Read a bounded UTF-8 slice from an absolute file path.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "Absolute file path" },
            maxBytes: { type: "integer", minimum: 1, maximum: 1_000_000 },
          },
          required: ["path"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_execute",
        description:
          "Execute one program without a shell; pass shell explicitly when required.",
        inputSchema: {
          type: "object",
          properties: {
            executable: {
              type: "string",
              description: "Executable name or absolute path",
            },
            args: { type: "array", items: { type: "string" }, maxItems: 256 },
            cwd: {
              type: "string",
              description: "Optional absolute working directory",
            },
            timeoutMs: { type: "integer", minimum: 100, maximum: 86_400_000 },
            maxOutputBytes: {
              type: "integer",
              minimum: 1024,
              maximum: 4_000_000,
            },
          },
          required: ["executable"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_write_file",
        description: "Write UTF-8 content to an absolute file path.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "Absolute file path" },
            content: { type: "string", maxLength: 10_000_000 },
          },
          required: ["path", "content"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_open",
        description:
          "Open a path, application, or URL with the macOS open command.",
        inputSchema: {
          type: "object",
          properties: { target: { type: "string" } },
          required: ["target"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_list_scheduled_tasks",
        description:
          "List scheduled natural-language tasks and recent executions.",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_create_scheduled_task",
        description:
          "Create a scheduled natural-language instruction in the Node Core scheduler.",
        inputSchema: {
          type: "object",
          properties: {
            taskId: { type: "string" },
            title: { type: "string", maxLength: 500 },
            instruction: { type: "string", maxLength: 1_000_000 },
            cwd: { type: "string" },
            schedule: { type: "object", additionalProperties: true },
          },
          required: ["title", "instruction", "cwd", "schedule"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_run_scheduled_task",
        description: "Run one saved scheduled task immediately.",
        inputSchema: {
          type: "object",
          properties: { taskId: { type: "string" } },
          required: ["taskId"],
          additionalProperties: false,
        },
      },
      {
        name: "kiss_worker_trigger_scheduled_tasks",
        description:
          "Trigger all active scheduled tasks bound to an exact trigger name.",
        inputSchema: {
          type: "object",
          properties: {
            trigger: { type: "string", minLength: 1, maxLength: 256 },
          },
          required: ["trigger"],
          additionalProperties: false,
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
      const args = argsOf(request.params.arguments);
      switch (request.params.name) {
        case "kiss_worker_system_status":
          return textResult(options.system.status());
        case "kiss_worker_list_directory":
          return textResult(
            await options.system.listDirectory(
              textArg(args, "path"),
              optionalIntegerArg(args, "limit"),
            ),
          );
        case "kiss_worker_read_file":
          return textResult(
            await options.system.readFile(
              textArg(args, "path"),
              optionalIntegerArg(args, "maxBytes"),
            ),
          );
        case "kiss_worker_execute": {
          const input: Parameters<
            InternalMcpServerOptions["system"]["execute"]
          >[0] = {
            executable: textArg(args, "executable"),
            args: stringArrayArg(args, "args"),
          };
          const cwd = optionalTextArg(args, "cwd");
          const timeoutMs = optionalIntegerArg(args, "timeoutMs");
          const maxOutputBytes = optionalIntegerArg(args, "maxOutputBytes");
          if (cwd !== undefined) input.cwd = cwd;
          if (timeoutMs !== undefined) input.timeoutMs = timeoutMs;
          if (maxOutputBytes !== undefined)
            input.maxOutputBytes = maxOutputBytes;
          return textResult(await options.system.execute(input));
        }
        case "kiss_worker_write_file":
          await options.system.writeFile(
            textArg(args, "path"),
            requiredStringArg(args, "content"),
          );
          return textResult({ ok: true });
        case "kiss_worker_open":
          return textResult(await options.system.open(textArg(args, "target")));
        case "kiss_worker_list_scheduled_tasks":
          return textResult(options.scheduled.snapshot());
        case "kiss_worker_create_scheduled_task": {
          const schedule = args.schedule;
          if (!isRecord(schedule)) throw new Error("schedule is required");
          const command = {
            type: "scheduled-task.create" as const,
            ...(optionalTextArg(args, "taskId")
              ? { taskId: optionalTextArg(args, "taskId") as ScheduledTaskId }
              : {}),
            title: textArg(args, "title"),
            instruction: textArg(args, "instruction"),
            cwd: textArg(args, "cwd"),
            schedule: schedule as ScheduledTaskSchedule,
          };
          return textResult(
            await options.scheduled.dispatch(command as ScheduledCommand),
          );
        }
        case "kiss_worker_run_scheduled_task":
          return textResult(
            await options.scheduled.dispatch({
              type: "scheduled-task.run-now",
              taskId: textArg(args, "taskId") as ScheduledTaskId,
            } as ScheduledCommand),
          );
        case "kiss_worker_trigger_scheduled_tasks":
          return textResult(
            await options.scheduled.dispatch({
              type: "scheduled-task.trigger",
              trigger: textArg(args, "trigger"),
            } as ScheduledCommand),
          );
        default:
          throw new Error(`Unknown internal tool: ${request.params.name}`);
      }
    } catch (error: unknown) {
      return textResult(
        error instanceof Error ? error.message : String(error),
        true,
      );
    }
  });
  return server;
}

export class InternalMcpServer {
  readonly #options: Required<Pick<InternalMcpServerOptions, "host" | "port">> &
    Omit<InternalMcpServerOptions, "host" | "port">;
  readonly #token: string;
  readonly #entries = new Map<string, McpEntry>();
  #httpServer: NodeServer | undefined;
  #ready: InternalMcpReady | undefined;

  constructor(options: InternalMcpServerOptions) {
    this.#options = {
      ...options,
      host: options.host ?? DEFAULT_HOST,
      port: options.port ?? DEFAULT_PORT,
    };
    this.#token = options.token ?? randomBytes(32).toString("base64url");
  }

  get token(): string {
    return this.#token;
  }

  get ready(): InternalMcpReady | undefined {
    return this.#ready;
  }

  async start(): Promise<InternalMcpReady> {
    if (this.#httpServer && this.#ready) return this.#ready;
    const httpServer = createServer((request, response) => {
      void this.#handle(request, response);
    });
    this.#httpServer = httpServer;
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        httpServer.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        httpServer.off("error", onError);
        resolve();
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(this.#options.port, this.#options.host);
    });
    const address = httpServer.address();
    if (!address || typeof address === "string")
      throw new Error("Internal MCP address unavailable");
    this.#ready = {
      host: this.#options.host,
      port: address.port,
      url: `http://${this.#options.host}:${address.port}${MCP_PATH}`,
      token: this.#token,
    };
    return this.#ready;
  }

  async stop(): Promise<void> {
    for (const { server, transport } of this.#entries.values()) {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
    this.#entries.clear();
    const httpServer = this.#httpServer;
    this.#httpServer = undefined;
    this.#ready = undefined;
    if (!httpServer) return;
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }

  async #handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (
      request.url !== MCP_PATH ||
      (request.method !== "POST" &&
        request.method !== "GET" &&
        request.method !== "DELETE")
    ) {
      writeJson(response, 404, { error: "Not found" });
      return;
    }
    if (!authMatches(request, this.#token)) {
      writeJson(response, 401, { error: "Unauthorized" });
      return;
    }
    const contentLength = Number(request.headers["content-length"]);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      writeJson(response, 413, { error: "Request body too large" });
      request.resume();
      return;
    }
    let entry = this.#entries.get(
      String(request.headers["mcp-session-id"] ?? ""),
    );
    if (!entry) {
      const server = createMcpServer(this.#options);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableJsonResponse: true,
        onsessioninitialized: (sessionId) => {
          this.#entries.set(sessionId, { server, transport });
        },
        onsessionclosed: (sessionId) => {
          this.#entries.delete(sessionId);
        },
      });
      entry = { server, transport };
      await server.connect(
        transport as unknown as Parameters<Server["connect"]>[0],
      );
    }
    try {
      await entry.transport.handleRequest(request, response);
    } catch (error: unknown) {
      writeJson(response, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
