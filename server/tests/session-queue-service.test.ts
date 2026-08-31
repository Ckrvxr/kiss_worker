import type {
  SessionId,
  SessionPromptMode,
  ServerInstanceId,
  TurnId,
} from "@kiss-worker/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { SessionPromptQueueService } from "../src/application/session-queue-service.js";
import { SessionStateService } from "../src/application/session-state-service.js";
import type {
  ManagedSession,
  SessionRegistryPort,
  SessionRuntime,
} from "../src/pi/session-registry.js";
import { AppDatabase } from "../src/storage/database.js";

const databases: AppDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function addTask(database: AppDatabase, sessionId: SessionId): void {
  database.upsertTask({
    id: sessionId,
    title: "Queue session",
    cwd: "/tmp/project",
    piSessionFile: null,
    createdAt: "2026-08-31T00:00:00.000Z",
    updatedAt: "2026-08-31T00:00:00.000Z",
  });
}

function createRuntime(
  prompt: (message: string, turnId?: string) => Promise<void>,
  abort: () => Promise<void>,
): SessionRuntime {
  const session: ManagedSession<never> = {
    sessionId: "session-queue",
    sessionFile: "/tmp/session.jsonl",
    bindExtensions: async () => {},
    reloadSkills: async () => {},
    setBuiltinTools: () => {},
    subscribe: () => () => {},
    prompt,
    abort,
  };
  return { session, dispose: async () => {} };
}

function createRegistry(runtime: SessionRuntime): {
  registry: SessionRegistryPort;
  interruptCallCount: () => number;
} {
  let interruptCallCount = 0;
  const registry: SessionRegistryPort = {
    close: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
    execute: vi.fn(async (_sessionId, operation) => operation(runtime)),
    inspect: vi.fn(async (_sessionId, operation) => operation(runtime)),
    interrupt: vi.fn(async (_sessionId, operation) => {
      interruptCallCount += 1;
      return operation(runtime);
    }),
    list: vi.fn(() => [
      {
        sessionId: "session-queue" as SessionId,
        piSessionId: "pi-session-queue",
        sessionFile: "/tmp/session.jsonl",
      },
    ]),
    open: vi.fn(),
    reloadSkills: vi.fn(async () => {}),
    updateBuiltinTools: vi.fn(),
  };
  return { registry, interruptCallCount: () => interruptCallCount };
}

function createService(database: AppDatabase, runtime: SessionRuntime) {
  const sessionId = "session-queue" as SessionId;
  addTask(database, sessionId);
  const broadcaster = new EventBroadcaster("server-queue" as ServerInstanceId);
  const { registry, interruptCallCount } = createRegistry(runtime);
  const stateService = new SessionStateService(database, broadcaster);
  return {
    sessionId,
    registry,
    interruptCallCount,
    stateService,
    service: new SessionPromptQueueService({
      broadcaster,
      registry,
      stateService,
      store: database,
      tasks: database,
    }),
  };
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("condition did not become true");
}

function enqueue(
  service: SessionPromptQueueService,
  sessionId: SessionId,
  turnId: string,
  message: string,
  mode: SessionPromptMode = "queue",
): void {
  service.enqueue({
    sessionId,
    turnId: turnId as TurnId,
    message,
    mode,
  });
}

describe("SessionPromptQueueService", () => {
  it("sends an idle prompt directly without persisting a queue item", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const started: string[] = [];
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
      },
      async () => {},
    );
    const { service, sessionId } = createService(database, runtime);

    service.submit({
      sessionId,
      turnId: "turn-direct" as TurnId,
      message: "direct",
    });

    await waitUntil(() => started.length === 1);
    expect(started).toEqual(["direct"]);
    expect(database.listSessionPromptQueue(sessionId)).toEqual([]);
  });

  it("persists a queue-mode submission only while the session is running", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const runtime = createRuntime(
      async () => {},
      async () => {},
    );
    const { service, sessionId, stateService } = createService(
      database,
      runtime,
    );
    stateService.startTurn(sessionId, "turn-current", "current");

    service.submit({
      sessionId,
      turnId: "turn-queued" as TurnId,
      message: "queued",
      mode: "queue",
    });

    expect(database.listSessionPromptQueue(sessionId)).toEqual([
      expect.objectContaining({
        turnId: "turn-queued",
        message: "queued",
        mode: "queue",
        status: "queued",
      }),
    ]);
  });

  it("accepts another prompt while running and drains prompts in FIFO order", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const firstGate = deferred();
    const started: string[] = [];
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
        if (message === "first") {
          await firstGate.promise;
        }
      },
      async () => {},
    );
    const { service, sessionId } = createService(database, runtime);

    enqueue(service, sessionId, "turn-1", "first");
    await waitUntil(() => started.length === 1);
    enqueue(service, sessionId, "turn-2", "second");
    expect(database.listSessionPromptQueue(sessionId)).toEqual([
      expect.objectContaining({ turnId: "turn-1", status: "running" }),
      expect.objectContaining({ turnId: "turn-2", status: "queued" }),
    ]);

    firstGate.release();
    await waitUntil(() => started.length === 2);
    expect(started).toEqual(["first", "second"]);
    await waitUntil(() =>
      database
        .listSessionPromptQueue(sessionId)
        .every((item) => item.status === "completed"),
    );
  });

  it("sends an interrupt prompt directly without persisting it", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const abortGate = deferred();
    const started: string[] = [];
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
      },
      async () => {
        await abortGate.promise;
      },
    );
    const { service, sessionId, stateService, interruptCallCount } =
      createService(database, runtime);
    stateService.startTurn(sessionId, "existing-turn", "already running");

    service.submit({
      sessionId,
      turnId: "turn-interrupt" as TurnId,
      message: "interrupt",
      mode: "interrupt",
    });
    await waitUntil(() => interruptCallCount() === 1);
    expect(started).toEqual([]);

    abortGate.release();
    await waitUntil(() => started.length === 1);
    expect(started).toEqual(["interrupt"]);
    expect(database.listSessionPromptQueue(sessionId)).toEqual([]);
  });

  it("does not start a queued item while a manual abort is still in progress", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const firstGate = deferred();
    const abortGate = deferred();
    const started: string[] = [];
    let interrupted = false;
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
        if (message === "first") {
          await firstGate.promise;
          if (interrupted) throw new Error("aborted");
        }
      },
      async () => {
        await abortGate.promise;
        interrupted = true;
        firstGate.release();
      },
    );
    const { service, sessionId, stateService } = createService(
      database,
      runtime,
    );

    enqueue(service, sessionId, "turn-1", "first");
    await waitUntil(() => started.length === 1);
    const abortRequest = service.abort(sessionId);
    await waitUntil(
      () => stateService.getState(sessionId).executionState === "aborting",
    );

    enqueue(service, sessionId, "turn-2", "later");
    expect(started).toEqual(["first"]);
    expect(database.listSessionPromptQueue(sessionId)).toEqual([
      expect.objectContaining({ turnId: "turn-1", status: "running" }),
      expect.objectContaining({ turnId: "turn-2", status: "queued" }),
    ]);

    abortGate.release();
    await abortRequest;
    await waitUntil(
      () =>
        database
          .listSessionPromptQueue(sessionId)
          .find((item) => item.turnId === "turn-1")?.status === "interrupted",
    );
    expect(started).toEqual(["first"]);
    expect(database.listSessionPromptQueue(sessionId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ turnId: "turn-1", status: "interrupted" }),
        expect.objectContaining({ turnId: "turn-2", status: "queued" }),
      ]),
    );

    service.submit({
      sessionId,
      turnId: "turn-resume" as TurnId,
      message: "resume directly",
    });
    await waitUntil(() => started.length === 3);

    expect(started).toEqual(["first", "resume directly", "later"]);
    expect(
      database
        .listSessionPromptQueue(sessionId)
        .find((item) => item.turnId === "turn-2"),
    ).toEqual(expect.objectContaining({ status: "completed" }));
  });

  it("stops after one failure and keeps the next queued prompt", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const started: string[] = [];
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
        if (message === "bad") throw new Error("model failed");
      },
      async () => {},
    );
    const { service, sessionId } = createService(database, runtime);

    enqueue(service, sessionId, "turn-bad", "bad");
    enqueue(service, sessionId, "turn-good", "good");
    await waitUntil(
      () =>
        database
          .listSessionPromptQueue(sessionId)
          .find((item) => item.turnId === "turn-bad")?.status === "failed",
    );

    expect(started).toEqual(["bad"]);
    expect(database.listSessionPromptQueue(sessionId)).toEqual([
      expect.objectContaining({
        turnId: "turn-good",
        status: "queued",
      }),
      expect.objectContaining({
        turnId: "turn-bad",
        status: "failed",
        errorMessage: "model failed",
      }),
    ]);

    service.submit({
      sessionId,
      turnId: "turn-resume" as TurnId,
      message: "resume directly",
    });
    await waitUntil(() => started.length === 3);

    expect(started).toEqual(["bad", "resume directly", "good"]);
    expect(
      database
        .listSessionPromptQueue(sessionId)
        .find((item) => item.turnId === "turn-good"),
    ).toEqual(expect.objectContaining({ status: "completed" }));
  });

  it("sends an interrupt prompt ahead of the existing queue without persisting it", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const firstGate = deferred();
    const started: string[] = [];
    let interrupted = false;
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
        if (message === "first") {
          await firstGate.promise;
          if (interrupted) throw new Error("aborted");
        }
      },
      async () => {
        interrupted = true;
        firstGate.release();
      },
    );
    const { service, sessionId } = createService(database, runtime);

    enqueue(service, sessionId, "turn-1", "first");
    await waitUntil(() => started.length === 1);
    enqueue(service, sessionId, "turn-2", "later");
    service.submit({
      sessionId,
      turnId: "turn-3" as TurnId,
      message: "interrupt",
      mode: "interrupt",
    });
    await waitUntil(() => started.length === 3);

    expect(started).toEqual(["first", "interrupt", "later"]);
    const finalStates = database.listSessionPromptQueue(sessionId);
    expect(finalStates).toHaveLength(2);
    expect(finalStates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ turnId: "turn-2", status: "completed" }),
        expect.objectContaining({ turnId: "turn-1", status: "interrupted" }),
      ]),
    );
  });

  it("resumes the queue when an interrupt finishes before the old worker releases", async () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const firstGate = deferred();
    const started: string[] = [];
    let interrupted = false;
    const runtime = createRuntime(
      async (message) => {
        started.push(message);
        if (message === "first") {
          await firstGate.promise;
          if (interrupted) throw new Error("aborted");
        }
      },
      async () => {
        interrupted = true;
      },
    );
    const { service, sessionId } = createService(database, runtime);

    enqueue(service, sessionId, "turn-1", "first");
    await waitUntil(() => started.length === 1);
    enqueue(service, sessionId, "turn-2", "later");
    service.submit({
      sessionId,
      turnId: "turn-3" as TurnId,
      message: "interrupt",
      mode: "interrupt",
    });

    await waitUntil(() => started.includes("interrupt"));
    expect(started).toEqual(["first", "interrupt"]);
    firstGate.release();
    await waitUntil(() => started.length === 3);

    expect(started).toEqual(["first", "interrupt", "later"]);
  });
});
