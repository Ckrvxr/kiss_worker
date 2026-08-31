import { describe, expect, it, vi } from "vitest";
import type { ServerInstanceId, SessionId } from "@kiss-worker/protocol";

import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { SessionService } from "../src/application/session-service.js";
import type { SessionArtifactStore } from "../src/application/storage-ports.js";
import type { SessionRegistryPort } from "../src/pi/session-registry.js";
import { AppDatabase } from "../src/storage/database.js";

function registry(): SessionRegistryPort {
  return {
    close: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
    execute: vi.fn(),
    inspect: vi.fn(),
    interrupt: vi.fn(),
    list: vi.fn(() => []),
    open: vi.fn(),
    reloadSkills: vi.fn(async () => {}),
    updateBuiltinTools: vi.fn(),
  };
}

function task(id: SessionId, piSessionFile: string | null) {
  return {
    id,
    title: "Session",
    cwd: "/tmp/project",
    piSessionFile,
    createdAt: "2026-08-31T00:00:00.000Z",
    updatedAt: "2026-08-31T00:00:00.000Z",
  };
}

describe("SessionService deletion boundary", () => {
  it("closes the runtime, trashes the Pi file, and removes both indexes", async () => {
    const database = new AppDatabase(":memory:");
    const sessionId = "session-delete" as SessionId;
    const piSessionFile = "/sessions/session-delete.jsonl";
    database.upsertTask(task(sessionId, piSessionFile));
    database.upsertSessionRuntime({
      sessionId,
      executionState: "idle",
      attentionState: "none",
      activeTurnId: null,
      liveTurn: null,
      updatedAt: "2026-08-31T00:00:00.000Z",
    });
    const sessionRegistry = registry();
    const artifacts: SessionArtifactStore = {
      moveToTrash: vi.fn(async () => {}),
    };
    const service = new SessionService(
      database,
      sessionRegistry,
      new EventBroadcaster("server-delete" as ServerInstanceId),
      undefined,
      artifacts,
    );

    await service.deleteSession(sessionId);

    expect(sessionRegistry.close).toHaveBeenCalledWith(sessionId);
    expect(artifacts.moveToTrash).toHaveBeenCalledWith(piSessionFile);
    expect(database.getTask(sessionId)).toBeUndefined();
    expect(database.getSessionRuntime(sessionId)).toBeUndefined();
    database.close();
  });

  it("keeps metadata when moving the Pi file fails", async () => {
    const database = new AppDatabase(":memory:");
    const sessionId = "session-delete-failed" as SessionId;
    const originalTask = task(
      sessionId,
      "/sessions/session-delete-failed.jsonl",
    );
    database.upsertTask(originalTask);
    const sessionRegistry = registry();
    const artifacts: SessionArtifactStore = {
      moveToTrash: vi.fn(async () => {
        throw new Error("trash unavailable");
      }),
    };
    const service = new SessionService(
      database,
      sessionRegistry,
      new EventBroadcaster("server-delete-failed" as ServerInstanceId),
      undefined,
      artifacts,
    );

    await expect(service.deleteSession(sessionId)).rejects.toThrow(
      "trash unavailable",
    );
    expect(database.getTask(sessionId)).toEqual(originalTask);
    expect(sessionRegistry.close).toHaveBeenCalledWith(sessionId);
    database.close();
  });
});
