import { readFileSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { TurnId } from "@kiss-worker/protocol";
import { afterEach, describe, expect, it } from "vitest";

import { AppDatabase } from "../src/storage/database.js";

const databases: AppDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

async function databasePath() {
  const directory = await mkdtemp(join(tmpdir(), "kiss-worker-db-"));
  return join(directory, "app.sqlite3");
}

describe("AppDatabase", () => {
  it("lists task pages with a stable cursor over updatedAt and id", () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);

    const tasks = [
      {
        id: "task-1",
        title: "First task",
        cwd: "/tmp/project",
        piSessionFile: null,
        createdAt: "2026-08-29T00:00:00.000Z",
        updatedAt: "2026-08-29T01:00:00.000Z",
      },
      {
        id: "task-2",
        title: "Second task",
        cwd: "/tmp/project",
        piSessionFile: null,
        createdAt: "2026-08-29T00:01:00.000Z",
        updatedAt: "2026-08-29T02:00:00.000Z",
      },
      {
        id: "task-3",
        title: "Third task",
        cwd: "/tmp/project",
        piSessionFile: null,
        createdAt: "2026-08-29T00:02:00.000Z",
        updatedAt: "2026-08-29T03:00:00.000Z",
      },
    ];
    for (const task of tasks) database.upsertTask(task);

    const firstPage = database.listTaskPage({ pageSize: 2 });
    expect(firstPage.items.map((task) => task.id)).toEqual([
      "task-3",
      "task-2",
    ]);
    expect(firstPage.nextCursor).toEqual(expect.any(String));

    const secondPage = database.listTaskPage({
      cursor: firstPage.nextCursor!,
      pageSize: 2,
    });
    expect(secondPage.items.map((task) => task.id)).toEqual(["task-1"]);
    expect(secondPage.nextCursor).toBeNull();
  });

  it("persists task metadata and JSON settings across a restart", async () => {
    const path = await databasePath();
    const first = new AppDatabase(path);
    first.upsertTask({
      id: "task-1",
      title: "First task",
      cwd: "/tmp/project",
      piSessionFile: "/tmp/pi/session.jsonl",
      createdAt: "2026-08-29T00:00:00.000Z",
      updatedAt: "2026-08-29T00:00:00.000Z",
    });
    first.setSetting("ui.locale", "zh-CN", "2026-08-29T00:00:00.000Z");
    first.close();

    const reopened = new AppDatabase(path);
    databases.push(reopened);

    expect(reopened.listTasks()).toEqual([
      {
        id: "task-1",
        title: "First task",
        cwd: "/tmp/project",
        piSessionFile: "/tmp/pi/session.jsonl",
        createdAt: "2026-08-29T00:00:00.000Z",
        updatedAt: "2026-08-29T00:00:00.000Z",
      },
    ]);
    expect(reopened.getSetting("ui.locale")).toBe("zh-CN");
  });

  it("repairs feature tables missing from an existing schema version", async () => {
    const path = await databasePath();
    const first = new AppDatabase(path);
    first.upsertTask({
      id: "task-before-repair",
      title: "Existing task",
      cwd: "/tmp/project",
      piSessionFile: null,
      createdAt: "2026-08-29T00:00:00.000Z",
      updatedAt: "2026-08-29T00:00:00.000Z",
    });
    first.setSetting("ui.locale", "zh-CN", "2026-08-29T00:00:00.000Z");
    first.close();

    const raw = new DatabaseSync(path);
    raw.exec(`
      DROP TABLE scheduled_executions;
      DROP TABLE scheduled_tasks;
      DROP TABLE remote_pairings;
      DROP TABLE remote_devices;
    `);
    raw.close();

    const reopened = new AppDatabase(path);
    databases.push(reopened);

    expect(reopened.listTasks()).toHaveLength(1);
    expect(reopened.getSetting("ui.locale")).toBe("zh-CN");
    expect(reopened.listScheduledTasks()).toEqual([]);
    expect(reopened.listRemoteDevices()).toEqual([]);
  });

  it("persists independent skill enabled preferences across a restart", async () => {
    const path = await databasePath();
    const first = new AppDatabase(path);
    first.setSkillPreference(
      "skill:user:interview-me",
      false,
      "2026-08-29T00:00:00.000Z",
    );
    first.setSkillPreference(
      "skill:application:frontend-ui",
      true,
      "2026-08-29T00:00:01.000Z",
    );
    expect(first.getSkillPreferences()).toEqual({
      "skill:user:interview-me": false,
      "skill:application:frontend-ui": true,
    });
    first.close();

    const reopened = new AppDatabase(path);
    databases.push(reopened);
    expect(reopened.getSkillPreferences()).toEqual({
      "skill:user:interview-me": false,
      "skill:application:frontend-ui": true,
    });
  });

  it("keeps prompt module settings out of the general settings snapshot", () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    database.setSetting("ui.locale", "zh-CN", "2026-08-29T00:00:00.000Z");
    database.setSetting(
      "context.prompt.identity",
      "A long identity override",
      "2026-08-29T00:00:00.000Z",
    );
    expect(database.getAllSettings()).toEqual({ "ui.locale": "zh-CN" });
  });

  it("persists live turn projections and attention state across a restart", async () => {
    const path = await databasePath();
    const first = new AppDatabase(path);
    first.upsertSessionRuntime({
      sessionId: "session-live",
      executionState: "running",
      attentionState: "none",
      activeTurnId: "turn-1",
      liveTurn: {
        turnId: "turn-1" as TurnId,
        prompt: "Keep going",
        status: "running",
        content: "Partial answer",
        thinking: "Thinking",
        tools: [
          {
            id: "tool-1",
            name: "read",
            output: "partial",
            isError: false,
          },
        ],
      },
      updatedAt: "2026-08-31T00:00:00.000Z",
    });
    first.close();

    const reopened = new AppDatabase(path);
    databases.push(reopened);

    expect(reopened.getSessionRuntime("session-live")).toEqual({
      sessionId: "session-live",
      executionState: "running",
      attentionState: "none",
      activeTurnId: "turn-1",
      liveTurn: {
        turnId: "turn-1",
        prompt: "Keep going",
        status: "running",
        content: "Partial answer",
        thinking: "Thinking",
        tools: [
          {
            id: "tool-1",
            name: "read",
            output: "partial",
            isError: false,
          },
        ],
      },
      updatedAt: "2026-08-31T00:00:00.000Z",
    });
  });

  it("marks a matching attention turn as read without clearing a newer result", async () => {
    const database = new AppDatabase(await databasePath());
    databases.push(database);
    database.upsertSessionRuntime({
      sessionId: "session-read",
      executionState: "idle",
      attentionState: "completed",
      activeTurnId: null,
      attentionTurnId: "turn-1",
      attentionOccurredAt: "2026-08-31T00:00:00.000Z",
      liveTurn: null,
      updatedAt: "2026-08-31T00:00:00.000Z",
    });

    expect(
      database.markSessionAttentionRead(
        "session-read",
        "turn-2",
        "2026-08-31T00:00:01.000Z",
      ),
    ).toBe(false);
    expect(database.getSessionRuntime("session-read")?.attentionState).toBe(
      "completed",
    );
    expect(
      database.markSessionAttentionRead(
        "session-read",
        "turn-1",
        "2026-08-31T00:00:02.000Z",
      ),
    ).toBe(true);
    expect(database.getSessionRuntime("session-read")?.attentionState).toBe(
      "none",
    );
  });

  it("rolls back every write when a transaction fails", async () => {
    const database = new AppDatabase(await databasePath());
    databases.push(database);

    expect(() =>
      database.transaction(() => {
        database.upsertTask({
          id: "task-rollback",
          title: "Must disappear",
          cwd: "/tmp/project",
          piSessionFile: null,
          createdAt: "2026-08-29T00:00:00.000Z",
          updatedAt: "2026-08-29T00:00:00.000Z",
        });
        throw new Error("force rollback");
      }),
    ).toThrow("force rollback");
    expect(database.listTasks()).toEqual([]);
  });

  it("atomically distinguishes a new command, a retry, and an ID conflict", async () => {
    const database = new AppDatabase(await databasePath());
    databases.push(database);

    expect(
      database.claimCommand("command-1", "hash-a", "2026-08-29T00:00:00.000Z"),
    ).toEqual({
      kind: "claimed",
      status: "accepted",
    });
    expect(
      database.claimCommand("command-1", "hash-a", "2026-08-29T00:00:01.000Z"),
    ).toEqual({
      kind: "duplicate",
      status: "accepted",
    });
    expect(
      database.claimCommand("command-1", "hash-b", "2026-08-29T00:00:02.000Z"),
    ).toEqual({
      kind: "conflict",
    });
  });

  it("rejects sensitive setting keys without writing their value", async () => {
    const path = await databasePath();
    const database = new AppDatabase(path);
    const secret = "sk-secret-must-not-be-stored";

    expect(() =>
      database.setSetting(
        "provider.apiKey",
        secret,
        "2026-08-29T00:00:00.000Z",
      ),
    ).toThrow("Sensitive settings must use the Pi credential store");
    database.close();

    const bytes = await readFile(path);
    expect(bytes.includes(Buffer.from(secret))).toBe(false);
  });

  it("rejects an unknown schema version instead of migrating it", async () => {
    const path = await databasePath();
    const raw = new DatabaseSync(path);
    raw.exec(`
      CREATE TABLE app_schema (singleton INTEGER PRIMARY KEY, version INTEGER NOT NULL);
      INSERT INTO app_schema (singleton, version) VALUES (1, 3);
    `);
    raw.close();

    expect(() => new AppDatabase(path)).toThrow(
      "Unsupported application database schema version: 3",
    );
    expect(readFileSync(path).byteLength).toBeGreaterThan(0);
  });
});
