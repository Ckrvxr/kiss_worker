import { describe, expect, it } from "vitest";
import type { SessionId, ServerInstanceId } from "@kiss-worker/protocol";
import { ServerEventSchema } from "@kiss-worker/protocol";
import { vi } from "vitest";
import { Value } from "typebox/value";

import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { SessionStateService } from "../src/application/session-state-service.js";
import { SettingsCommandHandler } from "../src/application/settings-command-handler.js";
import { SnapshotService } from "../src/application/snapshot.js";
import type {
  SessionStateStore,
  SettingsStore,
  SessionRuntimeRecord,
} from "../src/application/storage-ports.js";

function sessionId(value: string): SessionId {
  return value as SessionId;
}

function createStore(): SessionStateStore & SettingsStore {
  const runtimes = new Map<string, SessionRuntimeRecord>();
  const settings = new Map<string, string | boolean>();
  return {
    getTask: () => undefined,
    getSessionRuntime: (id) => runtimes.get(id),
    upsertSessionRuntime: (runtime) =>
      void runtimes.set(runtime.sessionId, runtime),
    deleteSessionRuntime: (id) => runtimes.delete(id),
    listSessionRuntimes: () => [...runtimes.values()],
    markSessionAttentionRead: (id, turnId) => {
      const runtime = runtimes.get(id);
      if (!runtime || runtime.attentionState === "none") return false;
      if (turnId && runtime.attentionTurnId !== turnId) return false;
      runtimes.set(id, {
        ...runtime,
        attentionState: "none",
        attentionTurnId: null,
        attentionOccurredAt: null,
      });
      return true;
    },
    setSetting: (key, value) =>
      void settings.set(key, value as string | boolean),
    getAllSettings: () => Object.fromEntries(settings),
  };
}

describe("application storage boundaries", () => {
  it("emits protocol-valid events to subscribers", () => {
    const broadcaster = new EventBroadcaster(
      "server-boundary" as ServerInstanceId,
    );
    const messages: string[] = [];
    broadcaster.subscribe((message) => messages.push(message));

    broadcaster.broadcast({
      type: "runtime.updated",
      payload: { activeSessionIds: [] },
    });

    expect(messages).toHaveLength(1);
    expect(Value.Check(ServerEventSchema, JSON.parse(messages[0]!))).toBe(true);
  });

  it("persists session runtime through the SessionStateStore port", () => {
    const store = createStore();
    const service = new SessionStateService(
      store,
      new EventBroadcaster("server-boundary" as ServerInstanceId),
    );

    service.startTurn(sessionId("session-1"), "turn-1", "hello");

    expect(store.getSessionRuntime("session-1")).toMatchObject({
      executionState: "running",
      activeTurnId: "turn-1",
      liveTurn: { prompt: "hello" },
    });
  });

  it("reads settings from a SettingsReader without a database dependency", async () => {
    const store = createStore();
    const snapshot = new SnapshotService(
      store,
      "server-boundary" as ServerInstanceId,
      { list: () => ({ items: [], nextCursor: null }) },
    );

    store.setSetting("theme", "dark", "2026-08-31T00:00:00.000Z");

    await expect(snapshot.current()).resolves.toMatchObject({
      settings: { theme: "dark" },
    });
  });

  it("updates settings through a SettingsStore and refreshes runtime tools", async () => {
    const store = createStore();
    const updateBuiltinTools = vi.fn();
    const broadcaster = new EventBroadcaster(
      "server-boundary" as ServerInstanceId,
    );
    const handler = new SettingsCommandHandler(
      store,
      { updateBuiltinTools, reloadSkills: async () => undefined },
      broadcaster,
    );

    await handler.dispatch({
      type: "settings.update",
      settings: { theme: "dark" },
    });

    expect(store.getAllSettings()).toEqual({ theme: "dark" });
    expect(updateBuiltinTools).toHaveBeenCalledWith({ theme: "dark" });
  });

  it("does not overwrite a known setting with an invalid value", async () => {
    const store = createStore();
    const broadcaster = new EventBroadcaster(
      "server-boundary" as ServerInstanceId,
    );
    const handler = new SettingsCommandHandler(
      store,
      { updateBuiltinTools: vi.fn(), reloadSkills: async () => undefined },
      broadcaster,
    );

    store.setSetting("theme", "creamGreen", "2026-08-31T00:00:00.000Z");
    await handler.dispatch({
      type: "settings.update",
      settings: { theme: "not-a-theme" },
    });

    expect(store.getAllSettings()).toEqual({ theme: "creamGreen" });
  });
});
