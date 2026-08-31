import type {
  AppSnapshot,
  ServerInstanceId,
  SessionSummary,
  SessionId,
  TurnId,
} from "@kiss-worker/protocol";
import { Value } from "typebox/value";
import { AppSnapshotSchema } from "@kiss-worker/protocol";
import type { AppDatabase } from "../storage/database.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { ModelController } from "../pi/model-controller.js";
import type { SessionRegistry } from "../pi/session-registry.js";
import type { SessionStateService } from "./session-state-service.js";

const RECENT_SESSION_LIMIT = 50;

export class SnapshotService {
  readonly #database: AppDatabase;
  readonly #serverInstanceId: ServerInstanceId;
  readonly #broadcaster: EventBroadcaster | undefined;
  readonly #modelController: ModelController | undefined;
  readonly #sessionRegistry: SessionRegistry<any> | undefined;
  readonly #sessionStateService: SessionStateService | undefined;

  constructor(
    database: AppDatabase,
    serverInstanceId: ServerInstanceId,
    broadcaster?: EventBroadcaster,
    modelController?: ModelController,
    sessionRegistry?: SessionRegistry<any>,
    sessionStateService?: SessionStateService,
  ) {
    this.#database = database;
    this.#serverInstanceId = serverInstanceId;
    this.#broadcaster = broadcaster;
    this.#modelController = modelController;
    this.#sessionRegistry = sessionRegistry;
    this.#sessionStateService = sessionStateService;
  }

  async current(): Promise<AppSnapshot> {
    const tasks = this.#database.listTasks();
    const recent = tasks.slice(0, RECENT_SESSION_LIMIT);
    const nextCursor =
      tasks.length > RECENT_SESSION_LIMIT
        ? Buffer.from(recent.at(-1)?.id ?? "", "utf8").toString("base64url")
        : null;

    const settings = this.#database.getAllSettings();
    const modelCatalog = this.#modelController
      ? await this.#modelController.catalog()
      : { providers: [], providerPresets: [], models: [], availableModels: [] };

    const activeSessionIds = this.#sessionRegistry
      ? this.#sessionRegistry.list().map((s) => s.sessionId)
      : [];

    return Value.Parse(AppSnapshotSchema, {
      serverInstanceId: this.#serverInstanceId,
      stateRevision: this.#broadcaster?.stateRevision ?? 0,
      eventSequence: this.#broadcaster?.sequence ?? 0,
      recentSessions: {
        items: recent.map((task) =>
          this.#sessionStateService
            ? this.#sessionStateService.getSummary(task.id as SessionId, task)
            : this.#summaryFromDatabase(task),
        ),
        nextCursor,
      },
      settings,
      modelCatalog,
      runtime: { activeSessionIds },
    });
  }

  #summaryFromDatabase(task: {
    id: string;
    title: string;
    cwd: string;
    updatedAt: string;
  }): SessionSummary {
    const state = this.#database.getSessionRuntime(task.id);
    const executionState = state?.executionState ?? "idle";
    const attentionState = state?.attentionState ?? "none";
    return {
      id: task.id as SessionId,
      title: task.title,
      cwd: task.cwd,
      updatedAt: task.updatedAt,
      isStreaming: executionState !== "idle",
      executionState,
      attentionState,
      ...(state?.activeTurnId
        ? { activeTurnId: state.activeTurnId as TurnId }
        : {}),
      ...(state?.attentionTurnId
        ? { attentionTurnId: state.attentionTurnId as TurnId }
        : {}),
    };
  }
}
