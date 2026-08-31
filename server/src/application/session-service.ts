import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type {
  AgentSettings,
  SessionHistory,
  SessionId,
  SessionSnapshot,
  SessionSummary,
  ThinkingLevel,
  TurnId,
} from "@kiss-worker/protocol";
import { getEnabledPiBuiltinTools } from "@kiss-worker/protocol";
import type {
  TaskRecord,
  SessionArtifactStore,
  SessionDeletionStore,
  SessionTaskStore,
  SessionRuntimeStore,
} from "./storage-ports.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import { SessionStateService } from "./session-state-service.js";
import type { SessionRegistryPort } from "../pi/session-registry.js";

const DEFAULT_FALLBACK_FOLDER = path.join(homedir(), "Documents", "KissWorker");
const NOOP_SESSION_ARTIFACT_STORE: SessionArtifactStore = {
  async moveToTrash() {},
};

export interface CreateSessionOptions {
  sessionId?: SessionId | undefined;
  title: string;
  cwd: string;
  prompt?: string | undefined;
  provider?: string | undefined;
  model?: string | undefined;
  thinkingLevel?: ThinkingLevel | undefined;
}

export interface OpenSessionOptions {
  sessionId: SessionId;
  cwd: string;
  provider?: string | undefined;
  model?: string | undefined;
  thinkingLevel?: ThinkingLevel | undefined;
}

export class SessionService {
  readonly #tasks: SessionTaskStore;
  readonly #sessionRecords: SessionDeletionStore;
  readonly #registry: SessionRegistryPort;
  readonly #broadcaster: EventBroadcaster;
  readonly #stateService: SessionStateService;
  readonly #artifacts: SessionArtifactStore;

  constructor(
    database: SessionTaskStore & SessionRuntimeStore & SessionDeletionStore,
    registry: SessionRegistryPort,
    broadcaster: EventBroadcaster,
    stateService = new SessionStateService(database, broadcaster),
    artifacts: SessionArtifactStore = NOOP_SESSION_ARTIFACT_STORE,
  ) {
    this.#tasks = database;
    this.#sessionRecords = database;
    this.#registry = registry;
    this.#broadcaster = broadcaster;
    this.#stateService = stateService;
    this.#artifacts = artifacts;
  }

  get stateService(): SessionStateService {
    return this.#stateService;
  }

  async createSession(options: CreateSessionOptions): Promise<SessionSnapshot> {
    const sessionId =
      options.sessionId ??
      (`session-${Date.now()}-${randomUUID().slice(0, 8)}` as SessionId);
    const now = new Date().toISOString();
    const title = options.title.trim() || "New Session";
    const cwd = options.cwd.trim() || DEFAULT_FALLBACK_FOLDER;

    const task: TaskRecord = {
      id: sessionId,
      title,
      cwd,
      piSessionFile: null,
      createdAt: now,
      updatedAt: now,
    };
    this.#tasks.upsertTask(task);
    if (this.#stateService.getState(sessionId).executionState === "idle") {
      this.#stateService.resetSession(sessionId);
    }

    const snapshot = await this.#registry.open({
      sessionId,
      cwd,
      ...(options.provider ? { provider: options.provider } : {}),
      ...(options.model ? { model: options.model } : {}),
      ...(options.thinkingLevel !== undefined
        ? { thinkingLevel: options.thinkingLevel }
        : {}),
    });

    if (snapshot.sessionFile) {
      task.piSessionFile = snapshot.sessionFile;
      this.#tasks.upsertTask(task);
    }

    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "session.updated",
      payload: this.#summaryFor(task) satisfies SessionSummary,
    });
    this.#broadcaster.broadcast({
      type: "runtime.updated",
      payload: {
        activeSessionIds: this.#registry.list().map((s) => s.sessionId),
      },
    });

    if (options.prompt && options.prompt.trim()) {
      const turnId = `turn-${randomUUID()}` as TurnId;
      if (this.#stateService.getState(sessionId).executionState === "idle") {
        this.#stateService.startTurn(sessionId, turnId, options.prompt);
      }
      void this.prompt(sessionId, turnId, options.prompt);
    }

    return this.getSessionSnapshot(sessionId);
  }

  async openSession(options: OpenSessionOptions): Promise<SessionSnapshot> {
    const existing = this.#tasks.getTask(options.sessionId);
    const now = new Date().toISOString();
    const task: TaskRecord = existing ?? {
      id: options.sessionId,
      title: "Session",
      cwd: options.cwd || DEFAULT_FALLBACK_FOLDER,
      piSessionFile: null,
      createdAt: now,
      updatedAt: now,
    };
    if (!existing) {
      this.#tasks.upsertTask(task);
    }

    const isOpen = this.#registry
      .list()
      .some((s) => s.sessionId === options.sessionId);
    if (!isOpen) {
      const snapshot = await this.#registry.open({
        sessionId: options.sessionId,
        cwd: task.cwd,
        ...(task.piSessionFile ? { sessionFile: task.piSessionFile } : {}),
        ...(options.provider ? { provider: options.provider } : {}),
        ...(options.model ? { model: options.model } : {}),
        ...(options.thinkingLevel !== undefined
          ? { thinkingLevel: options.thinkingLevel }
          : {}),
      });

      if (snapshot.sessionFile && task.piSessionFile !== snapshot.sessionFile) {
        task.piSessionFile = snapshot.sessionFile;
        this.#tasks.upsertTask(task);
      }
    } else if (
      options.provider &&
      options.model &&
      this.#stateService.getState(options.sessionId).executionState === "idle"
    ) {
      await this.updateRuntime(
        options.sessionId,
        options.provider,
        options.model,
        options.thinkingLevel,
      );
    }

    this.#broadcaster.broadcast({
      type: "runtime.updated",
      payload: {
        activeSessionIds: this.#registry.list().map((s) => s.sessionId),
      },
    });

    const state = this.#stateService.getState(options.sessionId);
    if (state.attentionState !== "none") {
      this.#stateService.markRead(
        options.sessionId,
        state.attentionTurnId as TurnId | undefined,
      );
    }

    return this.getSessionSnapshot(options.sessionId);
  }

  async getSessionSnapshot(sessionId: SessionId): Promise<SessionSnapshot> {
    const task = this.#tasks.getTask(sessionId);
    if (!task) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    let history: SessionHistory = { messages: [] };
    let model: import("@kiss-worker/protocol").SessionSelectedModel | null =
      null;
    let thinkingLevel: ThinkingLevel | "" | null = null;

    const isOpen = this.#registry.list().some((s) => s.sessionId === sessionId);
    if (isOpen) {
      history = await this.#registry.inspect(
        sessionId,
        (runtime) => runtime.session.getHistory?.() ?? { messages: [] },
      );
      model = await this.#registry.inspect(
        sessionId,
        (runtime) => runtime.session.getSelectedModel?.() ?? null,
      );
      thinkingLevel = await this.#registry.inspect(
        sessionId,
        (runtime) => runtime.session.getThinkingLevel?.() ?? null,
      );
    }

    const runtimeState = this.#stateService.getState(sessionId);
    return {
      id: sessionId,
      title: task.title,
      cwd: task.cwd,
      history,
      model,
      thinkingLevel,
      isStreaming: runtimeState.executionState !== "idle",
      updatedAt: task.updatedAt,
      executionState: runtimeState.executionState,
      attentionState: runtimeState.attentionState,
      ...(runtimeState.activeTurnId
        ? { activeTurnId: runtimeState.activeTurnId as TurnId }
        : {}),
      ...(runtimeState.attentionTurnId
        ? { attentionTurnId: runtimeState.attentionTurnId as TurnId }
        : {}),
      ...(runtimeState.liveTurn ? { liveTurn: runtimeState.liveTurn } : {}),
    };
  }

  async prompt(
    sessionId: SessionId,
    turnId: TurnId,
    message: string,
  ): Promise<void> {
    const task = this.#tasks.getTask(sessionId);
    if (task) {
      task.updatedAt = new Date().toISOString();
      this.#tasks.upsertTask(task);
    }
    await this.#registry.execute(sessionId, async (runtime) => {
      this.#stateService.startTurn(sessionId, turnId, message);
      try {
        if (!runtime.session.prompt) {
          throw new Error("Session does not support prompt");
        }
        await runtime.session.prompt(message, turnId);
      } catch (error) {
        const state = this.#stateService.getState(sessionId);
        if (
          state.executionState === "aborting" ||
          state.attentionState === "interrupted"
        ) {
          this.#stateService.markInterrupted(sessionId, turnId);
        } else {
          this.#stateService.markError(
            sessionId,
            turnId,
            error instanceof Error ? error.message : String(error),
          );
        }
        throw error;
      }
    });
  }

  async abort(sessionId: SessionId): Promise<void> {
    const state = this.#stateService.getState(sessionId);
    if (state.executionState === "idle") return;
    this.#stateService.beginAbort(sessionId);
    await this.#registry.interrupt(sessionId, async (runtime) => {
      try {
        if (!runtime.session.abort) {
          throw new Error("Session does not support abort");
        }
        await runtime.session.abort();
      } catch (error) {
        this.#stateService.markError(
          sessionId,
          state.activeTurnId ?? undefined,
          error instanceof Error ? error.message : String(error),
        );
        throw error;
      }
    });
    this.#stateService.markInterrupted(
      sessionId,
      state.activeTurnId ?? undefined,
    );
  }

  async markRead(sessionId: SessionId, turnId?: TurnId): Promise<void> {
    this.#stateService.markRead(sessionId, turnId);
  }

  async reloadSkills(): Promise<void> {
    await this.#registry.reloadSkills();
  }

  async updateRuntime(
    sessionId: SessionId,
    provider?: string,
    model?: string,
    thinkingLevel?: ThinkingLevel,
  ): Promise<void> {
    await this.#registry.execute(sessionId, async (runtime) => {
      if (provider && model) {
        if (!runtime.session.setModel) {
          throw new Error("Session does not support model switching");
        }
        await runtime.session.setModel(provider, model);
      }
      if (thinkingLevel && runtime.session.setThinkingLevel) {
        await runtime.session.setThinkingLevel(thinkingLevel);
      }
    });
  }

  updateBuiltinTools(settings: Readonly<AgentSettings>): void {
    this.#registry.updateBuiltinTools(getEnabledPiBuiltinTools(settings));
  }

  async deleteSession(sessionId: SessionId): Promise<void> {
    await this.#registry.close(sessionId);
    const task = this.#tasks.getTask(sessionId);
    if (task?.piSessionFile) {
      await this.#artifacts.moveToTrash(task.piSessionFile);
    }
    this.#sessionRecords.deleteSession(sessionId);
    this.#stateService.deleteSession(sessionId);
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "runtime.updated",
      payload: {
        activeSessionIds: this.#registry.list().map((s) => s.sessionId),
      },
    });
  }

  suggestNewSessionFolder(): string {
    const tasks = this.#tasks.listTasks();
    for (const task of tasks) {
      if (task.cwd && existsSync(task.cwd)) {
        return task.cwd;
      }
    }
    return DEFAULT_FALLBACK_FOLDER;
  }

  #summaryFor(task: TaskRecord): SessionSummary {
    return this.#stateService.getSummary(task.id as SessionId, task);
  }
}
