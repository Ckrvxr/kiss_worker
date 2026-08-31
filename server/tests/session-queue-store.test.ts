import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AppDatabase } from "../src/storage/database.js";

const databases: AppDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

async function databasePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "kiss-worker-queue-"));
  return join(directory, "app.sqlite3");
}

function addTask(database: AppDatabase, sessionId = "session-queue"): void {
  database.upsertTask({
    id: sessionId,
    title: "Queue session",
    cwd: "/tmp/project",
    piSessionFile: null,
    createdAt: "2026-08-31T00:00:00.000Z",
    updatedAt: "2026-08-31T00:00:00.000Z",
  });
}

describe("AppDatabase prompt queue", () => {
  it("orders interrupt prompts before normal prompts and advances one item at a time", () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    addTask(database);

    database.enqueueSessionPrompt({
      sessionId: "session-queue",
      turnId: "turn-normal-1",
      message: "normal one",
      mode: "queue",
      createdAt: "2026-08-31T00:00:01.000Z",
      updatedAt: "2026-08-31T00:00:01.000Z",
    });
    database.enqueueSessionPrompt({
      sessionId: "session-queue",
      turnId: "turn-normal-2",
      message: "normal two",
      mode: "queue",
      createdAt: "2026-08-31T00:00:02.000Z",
      updatedAt: "2026-08-31T00:00:02.000Z",
    });
    database.enqueueSessionPrompt({
      sessionId: "session-queue",
      turnId: "turn-interrupt",
      message: "interrupt now",
      mode: "interrupt",
      createdAt: "2026-08-31T00:00:03.000Z",
      updatedAt: "2026-08-31T00:00:03.000Z",
    });

    expect(
      database
        .listSessionPromptQueue("session-queue")
        .map((item) => item.turnId),
    ).toEqual(["turn-interrupt", "turn-normal-1", "turn-normal-2"]);

    expect(database.claimNextSessionPrompt("session-queue")?.turnId).toBe(
      "turn-interrupt",
    );
    expect(database.listSessionPromptQueue("session-queue")[0]?.status).toBe(
      "running",
    );
    expect(
      database.markSessionPromptCompleted(
        "session-queue",
        "turn-interrupt",
        "2026-08-31T00:00:04.000Z",
      ),
    ).toBe(true);
    expect(database.claimNextSessionPrompt("session-queue")?.turnId).toBe(
      "turn-normal-1",
    );
  });

  it("deletes only queued prompts and retains terminal state details", () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    addTask(database);

    database.enqueueSessionPrompt({
      sessionId: "session-queue",
      turnId: "turn-delete",
      message: "remove me",
      mode: "queue",
      createdAt: "2026-08-31T00:00:01.000Z",
      updatedAt: "2026-08-31T00:00:01.000Z",
    });
    database.enqueueSessionPrompt({
      sessionId: "session-queue",
      turnId: "turn-failed",
      message: "fail me",
      mode: "queue",
      createdAt: "2026-08-31T00:00:02.000Z",
      updatedAt: "2026-08-31T00:00:02.000Z",
    });

    expect(
      database.deleteQueuedSessionPrompt("session-queue", "turn-delete"),
    ).toBe(true);
    expect(
      database.deleteQueuedSessionPrompt("session-queue", "turn-delete"),
    ).toBe(false);

    expect(database.claimNextSessionPrompt("session-queue")?.turnId).toBe(
      "turn-failed",
    );
    expect(
      database.deleteQueuedSessionPrompt("session-queue", "turn-failed"),
    ).toBe(false);
    expect(
      database.markSessionPromptFailed(
        "session-queue",
        "turn-failed",
        "Model failed",
        "2026-08-31T00:00:03.000Z",
      ),
    ).toBe(true);
    expect(database.listSessionPromptQueue("session-queue")).toEqual([
      expect.objectContaining({
        turnId: "turn-failed",
        status: "failed",
        errorMessage: "Model failed",
      }),
    ]);
  });

  it("persists queued prompts and marks an in-flight prompt unknown after restart", async () => {
    const path = await databasePath();
    const first = new AppDatabase(path);
    addTask(first, "session-restart");
    first.enqueueSessionPrompt({
      sessionId: "session-restart",
      turnId: "turn-running",
      message: "running before crash",
      mode: "queue",
      createdAt: "2026-08-31T00:00:01.000Z",
      updatedAt: "2026-08-31T00:00:01.000Z",
    });
    first.enqueueSessionPrompt({
      sessionId: "session-restart",
      turnId: "turn-pending",
      message: "resume me",
      mode: "queue",
      createdAt: "2026-08-31T00:00:02.000Z",
      updatedAt: "2026-08-31T00:00:02.000Z",
    });
    first.claimNextSessionPrompt("session-restart");
    first.close();

    const reopened = new AppDatabase(path);
    databases.push(reopened);
    expect(
      reopened.recoverSessionPromptQueue("2026-08-31T00:01:00.000Z"),
    ).toEqual(["session-restart"]);
    expect(
      reopened.listSessionPromptQueue("session-restart").map((item) => ({
        turnId: item.turnId,
        status: item.status,
      })),
    ).toEqual([
      { turnId: "turn-pending", status: "queued" },
      { turnId: "turn-running", status: "unknown" },
    ]);
  });
});
