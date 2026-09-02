import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ScheduledTasksResponse,
  SystemCommandResult,
  SystemDirectoryResponse,
  SystemFileResponse,
  SystemStatus,
} from "@kiss-worker/protocol";
import { InternalMcpServer } from "../src/transport/internal-mcp-server.js";

const status: SystemStatus = {
  platform: "darwin",
  release: "test",
  arch: "arm64",
  hostname: "test-host",
  nodeVersion: "v24.0.0",
  homeDirectory: "/Users/test",
  uptimeSeconds: 1,
  cpuCount: 8,
  memoryBytes: 1024,
  freeMemoryBytes: 512,
};

const result: SystemCommandResult = {
  exitCode: 0,
  stdout: "ok",
  stderr: "",
  truncated: false,
  timedOut: false,
  durationMs: 1,
};

const system = {
  status: () => status,
  listDirectory: async (): Promise<SystemDirectoryResponse> => ({
    path: "/tmp",
    entries: [],
    truncated: false,
  }),
  readFile: async (): Promise<SystemFileResponse> => ({
    path: "/tmp/test",
    content: "content",
    truncated: false,
  }),
  execute: async (): Promise<SystemCommandResult> => result,
  writeFile: async () => undefined,
  open: async (): Promise<SystemCommandResult> => result,
};

const scheduled = {
  snapshot: (): ScheduledTasksResponse => ({ tasks: [], executions: {} }),
  dispatch: vi.fn(async (command: unknown) => ({ ok: true as const, command })),
};

const servers: InternalMcpServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
});

async function post(
  server: InternalMcpServer,
  body: unknown,
  token = server.token,
  sessionId?: string,
): Promise<Response> {
  const ready = server.ready;
  if (!ready) throw new Error("server is not started");
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  return fetch(ready.url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("InternalMcpServer", () => {
  it("requires its private bearer token", async () => {
    const server = new InternalMcpServer({ system, scheduled });
    servers.push(server);
    await server.start();

    const response = await post(server, {}, "wrong-token");
    expect(response.status).toBe(401);
  });

  it("serves tools over a stateful Streamable HTTP session", async () => {
    const server = new InternalMcpServer({ system, scheduled });
    servers.push(server);
    await server.start();

    const initialize = await post(server, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    });
    expect(initialize.status).toBe(200);
    const sessionId = initialize.headers.get("mcp-session-id");
    expect(sessionId).toBeTruthy();

    const initialized = await post(
      server,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      server.token,
      sessionId ?? undefined,
    );
    expect(initialized.status).toBe(202);

    const list = await post(
      server,
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      server.token,
      sessionId ?? undefined,
    );
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    expect(listBody.result?.tools?.map((tool) => tool.name)).toContain(
      "kiss_worker_system_status",
    );
    expect(listBody.result?.tools?.map((tool) => tool.name)).toContain(
      "kiss_worker_trigger_scheduled_tasks",
    );

    const call = await post(
      server,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "kiss_worker_system_status", arguments: {} },
      },
      server.token,
      sessionId ?? undefined,
    );
    expect(call.status).toBe(200);
    const callBody = (await call.json()) as {
      result?: { content?: Array<{ text?: string }> };
    };
    expect(callBody.result?.content?.[0]?.text).toContain("darwin");

    const triggerCall = await post(
      server,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "kiss_worker_trigger_scheduled_tasks",
          arguments: { trigger: "research.updated" },
        },
      },
      server.token,
      sessionId ?? undefined,
    );
    expect(triggerCall.status).toBe(200);
    expect(scheduled.dispatch).toHaveBeenCalledWith({
      type: "scheduled-task.trigger",
      trigger: "research.updated",
    });
  });
});
