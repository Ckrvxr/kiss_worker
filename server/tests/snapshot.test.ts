import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AppSnapshotSchema } from "@kiss-worker/protocol";
import { Value } from "typebox/value";
import { afterEach, describe, expect, it } from "vitest";

import { createBootstrapAuthority } from "../src/transport/auth.js";
import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { AppDatabase } from "../src/storage/database.js";
import type {
  McpSnapshot,
  ServerInstanceId,
  TurnId,
} from "@kiss-worker/protocol";
import { createTestServer } from "./support/create-test-server.js";

const HOST = "127.0.0.1:4173";
const ORIGIN = `http://${HOST}`;
const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function authenticatedApp(
  database: AppDatabase,
  webRoot?: string,
  broadcaster?: EventBroadcaster,
  mcpSnapshot?: McpSnapshot,
) {
  const credential = createBootstrapAuthority();
  const app = await createTestServer({
    bootstrapAuthority: credential.authority,
    database,
    logger: false,
    requestId: () => "request-snapshot",
    serverInstanceId: "server-snapshot",
    ...(broadcaster ? { broadcaster } : {}),
    ...(mcpSnapshot
      ? { mcpManagement: { snapshot: async () => mcpSnapshot } }
      : {}),
    ...(webRoot === undefined ? {} : { webRoot }),
  });
  apps.push(app);

  const exchange = await app.inject({
    method: "POST",
    url: "/api/auth/bootstrap",
    headers: { host: HOST, origin: ORIGIN, "content-type": "application/json" },
    payload: { token: credential.token },
  });
  const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];
  return { app, cookie };
}

describe("application snapshot transport", () => {
  it("returns session summaries through a cursor-paginated endpoint", async () => {
    const database = new AppDatabase(":memory:");
    for (const [id, hour] of [
      ["session-1", "01"],
      ["session-2", "02"],
      ["session-3", "03"],
    ] as const) {
      database.upsertTask({
        id,
        title: id,
        cwd: "/tmp/project",
        piSessionFile: null,
        createdAt: `2026-08-31T00:00:00.000Z`,
        updatedAt: `2026-08-31T${hour}:00:00.000Z`,
      });
    }
    const { app, cookie } = await authenticatedApp(database);

    const firstPage = await app.inject({
      method: "GET",
      url: "/api/sessions?pageSize=2",
      headers: { host: HOST, cookie },
    });
    const firstBody = firstPage.json().data;

    expect(firstPage.statusCode).toBe(200);
    expect(firstBody.items.map((item: { id: string }) => item.id)).toEqual([
      "session-3",
      "session-2",
    ]);
    expect(firstBody.nextCursor).toEqual(expect.any(String));

    const secondPage = await app.inject({
      method: "GET",
      url: `/api/sessions?pageSize=2&cursor=${encodeURIComponent(firstBody.nextCursor)}`,
      headers: { host: HOST, cookie },
    });

    expect(secondPage.statusCode).toBe(200);
    expect(
      secondPage.json().data.items.map((item: { id: string }) => item.id),
    ).toEqual(["session-1"]);
    expect(secondPage.json().data.nextCursor).toBeNull();
  });

  it("rejects an invalid session cursor as a validation error", async () => {
    const { app, cookie } = await authenticatedApp(new AppDatabase(":memory:"));

    const response = await app.inject({
      method: "GET",
      url: "/api/sessions?cursor=not-a-valid-cursor",
      headers: { host: HOST, cookie },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().error).toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("requires authentication", async () => {
    const app = await createTestServer({
      logger: false,
      serverInstanceId: "server-snapshot",
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/snapshot",
      headers: { host: HOST },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHORIZED");
  });

  it("projects SQLite task metadata into a schema-valid authoritative snapshot", async () => {
    const database = new AppDatabase(":memory:");
    database.upsertTask({
      id: "session-1",
      title: "Node Core",
      cwd: "/tmp/project",
      piSessionFile: "/tmp/pi/session.jsonl",
      createdAt: "2026-08-29T00:00:00.000Z",
      updatedAt: "2026-08-29T01:00:00.000Z",
    });
    const { app, cookie } = await authenticatedApp(database);

    const response = await app.inject({
      method: "GET",
      url: "/api/snapshot",
      headers: { host: HOST, cookie },
    });
    const snapshot: unknown = response.json().data;

    expect(response.statusCode).toBe(200);
    expect(Value.Check(AppSnapshotSchema, snapshot)).toBe(true);
    expect(snapshot).toMatchObject({
      serverInstanceId: "server-snapshot",
      stateRevision: 0,
      eventSequence: 0,
      recentSessions: {
        items: [
          {
            id: "session-1",
            title: "Node Core",
            cwd: "/tmp/project",
            updatedAt: "2026-08-29T01:00:00.000Z",
            isStreaming: false,
          },
        ],
        nextCursor: null,
      },
    });
  });

  it("includes MCP state in the initial application snapshot when available", async () => {
    const mcp: McpSnapshot = {
      version: 1,
      configPath: "/tmp/kiss-worker/mcp.json",
      servers: [],
      pendingApprovals: [],
      totalTools: 0,
      totalResources: 0,
      connectedServers: 0,
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const { app, cookie } = await authenticatedApp(
      new AppDatabase(":memory:"),
      undefined,
      undefined,
      mcp,
    );

    const response = await app.inject({
      method: "GET",
      url: "/api/snapshot",
      headers: { host: HOST, cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.mcp).toEqual(mcp);
  });

  it("exposes persisted attention through list and session snapshots and clears it by turn", async () => {
    const database = new AppDatabase(":memory:");
    database.upsertTask({
      id: "session-attention",
      title: "Attention session",
      cwd: "/tmp/project",
      piSessionFile: null,
      createdAt: "2026-08-31T00:00:00.000Z",
      updatedAt: "2026-08-31T01:00:00.000Z",
    });
    database.upsertSessionRuntime({
      sessionId: "session-attention",
      executionState: "idle",
      attentionState: "completed",
      activeTurnId: null,
      attentionTurnId: "turn-1",
      attentionOccurredAt: "2026-08-31T01:00:00.000Z",
      liveTurn: {
        turnId: "turn-1" as TurnId,
        prompt: "Finish the task",
        status: "completed",
        content: "Done",
        thinking: "",
        tools: [],
      },
      updatedAt: "2026-08-31T01:00:00.000Z",
    });
    const { app, cookie } = await authenticatedApp(database);

    const sessions = await app.inject({
      method: "GET",
      url: "/api/sessions",
      headers: { host: HOST, cookie },
    });
    const snapshot = await app.inject({
      method: "GET",
      url: "/api/sessions/session-attention",
      headers: { host: HOST, cookie },
    });

    expect(sessions.statusCode).toBe(200);
    expect(sessions.json().data.items[0]).toMatchObject({
      id: "session-attention",
      executionState: "idle",
      attentionState: "completed",
      attentionTurnId: "turn-1",
    });
    expect(snapshot.statusCode).toBe(200);
    expect(snapshot.json().data).toMatchObject({
      executionState: "idle",
      attentionState: "completed",
      attentionTurnId: "turn-1",
      liveTurn: { content: "Done", status: "completed" },
    });

    const markRead = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        host: HOST,
        origin: ORIGIN,
        cookie,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "attention-mark-read",
        command: {
          type: "session.mark-read",
          sessionId: "session-attention",
          turnId: "turn-1",
        },
      },
    });

    expect(markRead.statusCode).toBe(200);
    expect(markRead.json().data.status).toBe("succeeded");
    expect(database.getSessionRuntime("session-attention")).toMatchObject({
      attentionState: "none",
    });
    expect(
      database.getSessionRuntime("session-attention")?.attentionTurnId,
    ).toBeUndefined();
  });

  it("replays recent events after a sequence gap when the buffer still covers it", async () => {
    const broadcaster = new EventBroadcaster(
      "server-snapshot" as ServerInstanceId,
      3,
    );
    const { app, cookie } = await authenticatedApp(
      new AppDatabase(":memory:"),
      undefined,
      broadcaster,
    );
    broadcaster.broadcast({
      type: "settings.updated",
      payload: { "ui.theme": "dark" },
    });
    broadcaster.broadcast({
      type: "settings.updated",
      payload: { "ui.theme": "light" },
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/events/recent/0",
      headers: { host: HOST, cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      serverInstanceId: "server-snapshot",
      replayable: true,
      events: [
        { sequence: 1, type: "settings.updated" },
        { sequence: 2, type: "settings.updated" },
      ],
    });
  });

  it("reports when the recent event buffer cannot fill a gap", async () => {
    const broadcaster = new EventBroadcaster(
      "server-snapshot" as ServerInstanceId,
      1,
    );
    const { app, cookie } = await authenticatedApp(
      new AppDatabase(":memory:"),
      undefined,
      broadcaster,
    );
    broadcaster.broadcast({
      type: "settings.updated",
      payload: { "ui.theme": "dark" },
    });
    broadcaster.broadcast({
      type: "settings.updated",
      payload: { "ui.theme": "light" },
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/events/recent/0",
      headers: { host: HOST, cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      replayable: false,
      events: [{ sequence: 2, type: "settings.updated" }],
    });
  });

  it("preserves boolean settings through the command transport", async () => {
    const { app, cookie } = await authenticatedApp(new AppDatabase(":memory:"));

    const update = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        host: HOST,
        origin: ORIGIN,
        cookie,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "settings-bool-1",
        command: {
          type: "settings.update",
          settings: { "pi-tool-grep": true },
        },
      },
    });

    const snapshot = await app.inject({
      method: "GET",
      url: "/api/snapshot",
      headers: { host: HOST, cookie },
    });

    expect(update.statusCode).toBe(200);
    expect(snapshot.json().data.settings["pi-tool-grep"]).toBe(true);
  });

  it("serves the built official Web entry without exposing the filesystem", async () => {
    const webRoot = await mkdtemp(join(tmpdir(), "kiss-worker-web-"));
    await writeFile(
      join(webRoot, "index.html"),
      "<!doctype html><title>Kiss Worker</title>",
      "utf8",
    );
    const { app } = await authenticatedApp(
      new AppDatabase(":memory:"),
      webRoot,
    );

    const index = await app.inject({
      method: "GET",
      url: "/",
      headers: { host: HOST },
    });
    const traversal = await app.inject({
      method: "GET",
      url: "/..%2F..%2Fetc%2Fpasswd",
      headers: { host: HOST },
    });

    expect(index.statusCode).toBe(200);
    expect(index.headers["content-type"]).toContain("text/html");
    expect(index.body).toContain("Kiss Worker");
    expect(traversal.statusCode).toBe(404);
    expect(traversal.body).not.toContain("root:");
  });
});
