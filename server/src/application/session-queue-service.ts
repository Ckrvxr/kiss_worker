import type {
  SessionId,
  SessionPromptDispatch,
  SessionPromptMode,
  SessionPromptQueueItem,
  TurnId,
} from "@kiss-worker/protocol";

import type { EventBroadcaster } from "./event-broadcaster.js";
import { SessionStateService } from "./session-state-service.js";
import type {
  SessionPromptQueueStore,
  SessionTaskStore,
} from "./storage-ports.js";
import type { SessionRegistryPort } from "../pi/session-registry.js";

type SessionQueueDependencies = {
  broadcaster: Pick<EventBroadcaster, "broadcast" | "incrementRevision">;
  registry: Pick<SessionRegistryPort, "execute" | "interrupt">;
  stateService: Pick<
    SessionStateService,
    "beginAbort" | "getState" | "markError" | "markInterrupted" | "startTurn"
  >;
  store: SessionPromptQueueStore;
  tasks: Pick<SessionTaskStore, "getTask" | "upsertTask">;
};

export type EnqueueSessionPromptInput = {
  sessionId: SessionId;
  turnId: TurnId;
  message: string;
  mode?: SessionPromptMode;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class SessionPromptQueueService {
  readonly #broadcaster: Pick<
    EventBroadcaster,
    "broadcast" | "incrementRevision"
  >;
  readonly #registry: Pick<SessionRegistryPort, "execute" | "interrupt">;
  readonly #stateService: SessionQueueDependencies["stateService"];
  readonly #store: SessionPromptQueueStore;
  readonly #tasks: SessionQueueDependencies["tasks"];
  readonly #draining = new Set<SessionId>();
  readonly #schedulePending = new Set<SessionId>();
  readonly #directing = new Set<SessionId>();
  readonly #abortedTurns = new Set<string>();
  readonly #aborting = new Map<SessionId, Promise<void>>();

  constructor(dependencies: SessionQueueDependencies) {
    this.#broadcaster = dependencies.broadcaster;
    this.#registry = dependencies.registry;
    this.#stateService = dependencies.stateService;
    this.#store = dependencies.store;
    this.#tasks = dependencies.tasks;
  }

  enqueue(input: EnqueueSessionPromptInput): SessionPromptQueueItem {
    const item = this.#enqueueStored(input);
    if (
      this.#stateService.getState(input.sessionId).executionState === "idle" &&
      !this.#directing.has(input.sessionId)
    ) {
      this.schedule(input.sessionId);
    }
    return item;
  }

  submit(input: EnqueueSessionPromptInput): SessionPromptDispatch {
    const message = input.message.trim();
    if (!message) throw new Error("Prompt message cannot be empty");
    if (!this.#tasks.getTask(input.sessionId)) {
      throw new Error(`Session not found: ${input.sessionId}`);
    }

    const state = this.#stateService.getState(input.sessionId);
    if (state.executionState === "running" && input.mode === "interrupt") {
      void this.#interruptAndRun({ ...input, message });
      return "direct";
    }

    const busy =
      state.executionState !== "idle" ||
      this.#directing.has(input.sessionId) ||
      this.#draining.has(input.sessionId);
    if (busy) {
      this.#enqueueStored({ ...input, message, mode: "queue" });
      return "queued";
    }

    this.#directing.add(input.sessionId);
    void this.#runDirect({ ...input, message }).finally(() => {
      this.#directing.delete(input.sessionId);
    });
    return "direct";
  }

  #enqueueStored(input: EnqueueSessionPromptInput): SessionPromptQueueItem {
    const message = input.message.trim();
    if (!message) throw new Error("Prompt message cannot be empty");
    if (!this.#tasks.getTask(input.sessionId)) {
      throw new Error(`Session not found: ${input.sessionId}`);
    }

    const now = new Date().toISOString();
    const item = this.#store.enqueueSessionPrompt({
      sessionId: input.sessionId,
      turnId: input.turnId,
      message,
      mode: input.mode ?? "queue",
      createdAt: now,
      updatedAt: now,
    });
    const task = this.#tasks.getTask(input.sessionId);
    if (task) {
      task.updatedAt = now;
      this.#tasks.upsertTask(task);
    }

    this.#publish(input.sessionId);
    return item;
  }

  list(sessionId: SessionId): SessionPromptQueueItem[] {
    return this.#store.listSessionPromptQueue(sessionId);
  }

  delete(sessionId: SessionId, turnId: TurnId): void {
    if (!this.#store.deleteQueuedSessionPrompt(sessionId, turnId)) {
      throw new Error(`Prompt queue item is not queued: ${turnId}`);
    }
    this.#publish(sessionId);
  }

  schedule(sessionId: SessionId): void {
    if (this.#draining.has(sessionId)) {
      this.#schedulePending.add(sessionId);
      return;
    }
    this.#draining.add(sessionId);
    void this.#drain(sessionId);
  }

  async abort(sessionId: SessionId): Promise<void> {
    const existing = this.#aborting.get(sessionId);
    if (existing) return existing;
    const request = this.#abortNow(sessionId).finally(() => {
      this.#aborting.delete(sessionId);
    });
    this.#aborting.set(sessionId, request);
    return request;
  }

  async #abortNow(sessionId: SessionId): Promise<void> {
    const current = this.#stateService.getState(sessionId);
    if (current.executionState === "idle") {
      return;
    }
    const turnId = current.activeTurnId ?? undefined;
    if (turnId && this.#draining.has(sessionId)) {
      this.#abortedTurns.add(this.#turnKey(sessionId, turnId));
    }
    this.#stateService.beginAbort(sessionId);
    try {
      await this.#registry.interrupt(sessionId, async (runtime) => {
        if (!runtime.session.abort) {
          throw new Error("Session does not support abort");
        }
        await runtime.session.abort();
      });
    } catch (error) {
      this.#stateService.markError(sessionId, turnId, errorMessage(error));
      if (turnId) this.#abortedTurns.delete(this.#turnKey(sessionId, turnId));
      throw error;
    }
    this.#stateService.markInterrupted(sessionId, turnId);
  }

  async #interruptAndRun(input: EnqueueSessionPromptInput): Promise<void> {
    try {
      await this.abort(input.sessionId);
    } catch {
      return;
    }
    this.#directing.add(input.sessionId);
    try {
      await this.#runDirect(input);
    } finally {
      this.#directing.delete(input.sessionId);
    }
  }

  async #drain(sessionId: SessionId): Promise<void> {
    try {
      while (true) {
        const item = this.#store.claimNextSessionPrompt(sessionId);
        if (!item) return;
        this.#publish(sessionId);
        const result = await this.#run(item);
        if (result.status !== "completed") return;
      }
    } finally {
      this.#draining.delete(sessionId);
      if (this.#schedulePending.delete(sessionId)) {
        this.schedule(sessionId);
      }
    }
  }

  async #runDirect(input: EnqueueSessionPromptInput): Promise<void> {
    const result = await this.#executePrompt(input);
    if (result.status === "completed") {
      this.schedule(input.sessionId);
    }
  }

  async #run(item: SessionPromptQueueItem): Promise<{
    status: "completed" | "failed" | "interrupted";
    errorMessage: string;
  }> {
    try {
      const result = await this.#executePrompt(item);
      if (result.status === "interrupted") {
        this.#store.markSessionPromptInterrupted(
          item.sessionId,
          item.turnId,
          new Date().toISOString(),
        );
      } else if (result.status === "completed") {
        this.#store.markSessionPromptCompleted(
          item.sessionId,
          item.turnId,
          new Date().toISOString(),
        );
      } else {
        this.#store.markSessionPromptFailed(
          item.sessionId,
          item.turnId,
          result.errorMessage,
          new Date().toISOString(),
        );
      }
      return result;
    } finally {
      this.#publish(item.sessionId);
      this.#abortedTurns.delete(this.#turnKey(item.sessionId, item.turnId));
    }
  }

  async #executePrompt(
    input: Pick<EnqueueSessionPromptInput, "sessionId" | "turnId" | "message">,
  ): Promise<{
    status: "completed" | "failed" | "interrupted";
    errorMessage: string;
  }> {
    try {
      await this.#registry.execute(input.sessionId, async (runtime) => {
        this.#stateService.startTurn(
          input.sessionId,
          input.turnId,
          input.message,
        );
        if (!runtime.session.prompt) {
          throw new Error("Session does not support prompt");
        }
        await runtime.session.prompt(input.message, input.turnId);
      });
    } catch (error) {
      const state = this.#stateService.getState(input.sessionId);
      if (
        state.executionState === "aborting" ||
        state.attentionState === "interrupted" ||
        this.#abortedTurns.has(this.#turnKey(input.sessionId, input.turnId))
      ) {
        return { status: "interrupted", errorMessage: "" };
      }
      const message = errorMessage(error);
      if (state.attentionState !== "error") {
        this.#stateService.markError(input.sessionId, input.turnId, message);
      }
      return { status: "failed", errorMessage: message };
    }

    const state = this.#stateService.getState(input.sessionId);
    if (
      state.executionState === "aborting" ||
      state.attentionState === "interrupted" ||
      this.#abortedTurns.has(this.#turnKey(input.sessionId, input.turnId))
    ) {
      return { status: "interrupted", errorMessage: "" };
    }
    if (state.attentionState === "error") {
      return {
        status: "failed",
        errorMessage: state.liveTurn?.error ?? "Prompt failed",
      };
    }
    return { status: "completed", errorMessage: "" };
  }

  #publish(sessionId: SessionId): void {
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "session.queue.updated",
      payload: {
        sessionId,
        items: this.#store.listSessionPromptQueue(sessionId),
      },
    });
  }

  #turnKey(sessionId: SessionId, turnId: string): string {
    return `${sessionId}:${turnId}`;
  }
}
