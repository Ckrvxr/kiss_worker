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
import type { AppDatabase, TaskRecord } from "../storage/database.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { SessionRegistry } from "../pi/session-registry.js";

const DEFAULT_FALLBACK_FOLDER = path.join(homedir(), "Documents", "KissWorker");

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
  readonly #database: AppDatabase;
  readonly #registry: SessionRegistry<any>;
  readonly #broadcaster: EventBroadcaster;

  constructor(
    database: AppDatabase,
    registry: SessionRegistry<any>,
    broadcaster: EventBroadcaster,
  ) {
    this.#database = database;
    this.#registry = registry;
    this.#broadcaster = broadcaster;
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
    this.#database.upsertTask(task);

    const snapshot = await this.#registry.open({
      sessionId,
      cwd,
      provider: options.provider,
      model: options.model,
      thinkingLevel: options.thinkingLevel,
    } as any);

    if (snapshot.sessionFile) {
      task.piSessionFile = snapshot.sessionFile;
      this.#database.upsertTask(task);
    }

    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "session.updated",
      payload: {
        id: sessionId,
        title: task.title,
        cwd: task.cwd,
        updatedAt: task.updatedAt,
        isStreaming: false,
      } satisfies SessionSummary,
    });
    this.#broadcaster.broadcast({
      type: "runtime.updated",
      payload: {
        activeSessionIds: this.#registry.list().map((s) => s.sessionId),
      },
    });

    if (options.prompt && options.prompt.trim()) {
      const turnId = `turn-${Date.now()}` as TurnId;
      void this.prompt(sessionId, turnId, options.prompt);
    }

    return this.getSessionSnapshot(sessionId);
  }

  async openSession(options: OpenSessionOptions): Promise<SessionSnapshot> {
    const existing = this.#database.getTask(options.sessionId);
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
      this.#database.upsertTask(task);
    }

    const isOpen = this.#registry
      .list()
      .some((s) => s.sessionId === options.sessionId);
    if (!isOpen) {
      const snapshot = await this.#registry.open({
        sessionId: options.sessionId,
        cwd: task.cwd,
        sessionFile: task.piSessionFile ?? undefined,
        provider: options.provider,
        model: options.model,
        thinkingLevel: options.thinkingLevel,
      } as any);

      if (snapshot.sessionFile && task.piSessionFile !== snapshot.sessionFile) {
        task.piSessionFile = snapshot.sessionFile;
        this.#database.upsertTask(task);
      }
    } else if (options.provider && options.model) {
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

    return this.getSessionSnapshot(options.sessionId);
  }

  async getSessionSnapshot(sessionId: SessionId): Promise<SessionSnapshot> {
    const task = this.#database.getTask(sessionId);
    if (!task) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    let history: SessionHistory = { messages: [] };
    let model = null;
    let thinkingLevel: ThinkingLevel | "" | null = null;

    const isOpen = this.#registry.list().some((s) => s.sessionId === sessionId);
    if (isOpen) {
      history = await this.#registry.execute(sessionId, (runtime: any) =>
        runtime.session.getHistory
          ? runtime.session.getHistory()
          : { messages: [] },
      );
      model = await this.#registry.execute(sessionId, (runtime: any) =>
        runtime.session.getSelectedModel
          ? runtime.session.getSelectedModel()
          : null,
      );
      thinkingLevel = await this.#registry.execute(sessionId, (runtime: any) =>
        runtime.session.getThinkingLevel
          ? runtime.session.getThinkingLevel()
          : null,
      );
    }

    return {
      id: sessionId,
      title: task.title,
      cwd: task.cwd,
      history,
      model,
      thinkingLevel,
      isStreaming: false,
      updatedAt: task.updatedAt,
    };
  }

  async prompt(
    sessionId: SessionId,
    turnId: TurnId,
    message: string,
  ): Promise<void> {
    const task = this.#database.getTask(sessionId);
    if (task) {
      task.updatedAt = new Date().toISOString();
      this.#database.upsertTask(task);
    }
    await this.#registry.execute(sessionId, (runtime: any) => {
      if (!runtime.session.prompt)
        throw new Error("Session does not support prompt");
      return runtime.session.prompt(message, turnId);
    });
  }

  async abort(sessionId: SessionId): Promise<void> {
    await this.#registry.execute(sessionId, (runtime: any) => {
      if (!runtime.session.abort)
        throw new Error("Session does not support abort");
      return runtime.session.abort();
    });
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
    await this.#registry.execute(sessionId, async (runtime: any) => {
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
    const task = this.#database.getTask(sessionId);
    if (task) {
      this.#database.deleteTask(sessionId);
    }
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "runtime.updated",
      payload: {
        activeSessionIds: this.#registry.list().map((s) => s.sessionId),
      },
    });
  }

  suggestNewSessionFolder(): string {
    const tasks = this.#database.listTasks();
    for (const task of tasks) {
      if (task.cwd && existsSync(task.cwd)) {
        return task.cwd;
      }
    }
    return DEFAULT_FALLBACK_FOLDER;
  }
}
