import type { SessionId } from "@kiss-worker/protocol";
import { describe, expect, it } from "vitest";

import {
  SessionRegistry,
  type ManagedRuntime,
  type ManagedRuntimeFactory,
  type ManagedSession,
} from "../src/pi/session-registry.js";

type FakeEvent = { type: string };

class FakeSession implements ManagedSession<FakeEvent> {
  readonly listeners = new Set<(event: FakeEvent) => void>();
  activeToolNames = ["read", "bash"];
  bindCount = 0;
  unsubscribeCount = 0;
  reloadCount = 0;
  abortCount = 0;

  constructor(
    readonly sessionId: string,
    readonly sessionFile: string,
  ) {}

  async bindExtensions(): Promise<void> {
    this.bindCount += 1;
  }

  setBuiltinTools(toolNames: readonly string[]): void {
    this.activeToolNames = [...toolNames];
  }

  async reloadSkills(): Promise<void> {
    this.reloadCount += 1;
  }

  async abort(): Promise<void> {
    this.abortCount += 1;
  }

  subscribe(listener: (event: FakeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.unsubscribeCount += 1;
      this.listeners.delete(listener);
    };
  }

  emit(event: FakeEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

class FakeRuntime implements ManagedRuntime<FakeEvent> {
  disposed = false;

  constructor(public session: FakeSession) {}

  replace(session: FakeSession): void {
    this.session = session;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
  }
}

class FakeFactory implements ManagedRuntimeFactory<FakeEvent> {
  readonly runtimes = new Map<SessionId, FakeRuntime>();

  async create(input: { sessionId: SessionId }): Promise<FakeRuntime> {
    const runtime = new FakeRuntime(
      new FakeSession(
        `pi-${input.sessionId}`,
        `/sessions/${input.sessionId}.jsonl`,
      ),
    );
    this.runtimes.set(input.sessionId, runtime);
    return runtime;
  }
}

function sessionId(value: string): SessionId {
  return value as SessionId;
}

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("SessionRegistry", () => {
  it("owns an independent runtime and event identity for every application session", async () => {
    const factory = new FakeFactory();
    const events: Array<{ sessionId: SessionId; event: FakeEvent }> = [];
    const registry = new SessionRegistry(factory, (sessionId, event) =>
      events.push({ sessionId, event }),
    );

    await registry.open({ sessionId: sessionId("session-a"), cwd: "/a" });
    await registry.open({ sessionId: sessionId("session-b"), cwd: "/b" });
    factory.runtimes
      .get(sessionId("session-a"))
      ?.session.emit({ type: "from-a" });
    factory.runtimes
      .get(sessionId("session-b"))
      ?.session.emit({ type: "from-b" });

    expect(registry.list()).toEqual([
      {
        sessionId: "session-a",
        piSessionId: "pi-session-a",
        sessionFile: "/sessions/session-a.jsonl",
      },
      {
        sessionId: "session-b",
        piSessionId: "pi-session-b",
        sessionFile: "/sessions/session-b.jsonl",
      },
    ]);
    expect(events).toEqual([
      { sessionId: "session-a", event: { type: "from-a" } },
      { sessionId: "session-b", event: { type: "from-b" } },
    ]);
    await registry.dispose();
  });

  it("serializes commands for one session while allowing different sessions to progress", async () => {
    const factory = new FakeFactory();
    const registry = new SessionRegistry(factory, () => {});
    const firstGate = deferred();
    const otherGate = deferred();
    const order: string[] = [];
    const firstId = sessionId("session-a");
    const otherId = sessionId("session-b");
    await registry.open({ sessionId: firstId, cwd: "/a" });
    await registry.open({ sessionId: otherId, cwd: "/b" });

    const first = registry.execute(firstId, async () => {
      order.push("a1-start");
      await firstGate.promise;
      order.push("a1-end");
    });
    const second = registry.execute(firstId, async () => order.push("a2"));
    const other = registry.execute(otherId, async () => {
      order.push("b-start");
      await otherGate.promise;
      order.push("b-end");
    });
    await Promise.resolve();

    expect(order).toEqual(["a1-start", "b-start"]);
    firstGate.release();
    otherGate.release();
    await Promise.all([first, second, other]);
    expect(order).toEqual(["a1-start", "b-start", "a1-end", "b-end", "a2"]);
    await registry.dispose();
  });

  it("rebinds extensions and events after the Pi runtime replaces its session", async () => {
    const factory = new FakeFactory();
    const events: FakeEvent[] = [];
    const id = sessionId("session-a");
    const registry = new SessionRegistry(factory, (_sessionId, event) =>
      events.push(event),
    );
    await registry.open({ sessionId: id, cwd: "/a" });
    const runtime = factory.runtimes.get(id)!;
    const original = runtime.session;
    const replacement = new FakeSession(
      "pi-replacement",
      "/sessions/replacement.jsonl",
    );

    await registry.execute(id, async () => runtime.replace(replacement));
    original.emit({ type: "stale" });
    replacement.emit({ type: "current" });

    expect(original.unsubscribeCount).toBe(1);
    expect(replacement.bindCount).toBe(1);
    expect(events).toEqual([{ type: "current" }]);
    expect(registry.list()[0]?.piSessionId).toBe("pi-replacement");
    await registry.dispose();
  });

  it("interrupts the active operation without waiting behind the session queue", async () => {
    const factory = new FakeFactory();
    const registry = new SessionRegistry(factory, () => {});
    const id = sessionId("session-a");
    await registry.open({ sessionId: id, cwd: "/a" });
    const running = deferred();
    const active = registry.execute(id, async () => running.promise);
    await Promise.resolve();

    await registry.interrupt(id, (runtime) =>
      (runtime.session as FakeSession).abort(),
    );

    expect(factory.runtimes.get(id)?.session.abortCount).toBe(1);
    running.release();
    await active;
    await registry.dispose();
  });

  it("inspects the active runtime without waiting behind the session queue", async () => {
    const factory = new FakeFactory();
    const registry = new SessionRegistry(factory, () => {});
    const id = sessionId("session-a");
    await registry.open({ sessionId: id, cwd: "/a" });
    const running = deferred();
    const active = registry.execute(id, async () => running.promise);
    await Promise.resolve();

    await expect(registry.inspect(id, () => "snapshot")).resolves.toBe(
      "snapshot",
    );

    running.release();
    await active;
    await registry.dispose();
  });

  it("updates built-in tools on every active session immediately", async () => {
    const factory = new FakeFactory();
    const registry = new SessionRegistry(factory, () => {});
    const firstId = sessionId("session-a");
    const secondId = sessionId("session-b");
    await registry.open({ sessionId: firstId, cwd: "/a" });
    await registry.open({ sessionId: secondId, cwd: "/b" });

    const running = deferred();
    const queuedWork = registry.execute(firstId, async () => {
      await running.promise;
    });
    await Promise.resolve();

    registry.updateBuiltinTools(["read", "grep"]);

    expect(factory.runtimes.get(firstId)?.session.activeToolNames).toEqual([
      "read",
      "grep",
    ]);
    expect(factory.runtimes.get(secondId)?.session.activeToolNames).toEqual([
      "read",
      "grep",
    ]);
    running.release();
    await queuedWork;
    await registry.dispose();
  });

  it("queues skill reloads behind the active turn", async () => {
    const factory = new FakeFactory();
    const registry = new SessionRegistry(factory, () => {});
    const id = sessionId("session-a");
    await registry.open({ sessionId: id, cwd: "/a" });

    const running = deferred();
    const activeTurn = registry.execute(id, async () => running.promise);
    await Promise.resolve();
    const reload = registry.reloadSkills();
    await Promise.resolve();

    expect(factory.runtimes.get(id)?.session.reloadCount).toBe(0);
    running.release();
    await Promise.all([activeTurn, reload]);
    expect(factory.runtimes.get(id)?.session.reloadCount).toBe(1);
    await registry.dispose();
  });

  it("unsubscribes and disposes every runtime exactly once", async () => {
    const factory = new FakeFactory();
    const id = sessionId("session-a");
    const registry = new SessionRegistry(factory, () => {});
    await registry.open({ sessionId: id, cwd: "/a" });
    const runtime = factory.runtimes.get(id)!;

    await registry.dispose();
    await registry.dispose();

    expect(runtime.session.unsubscribeCount).toBe(1);
    expect(runtime.disposed).toBe(true);
    expect(registry.list()).toEqual([]);
  });
});
