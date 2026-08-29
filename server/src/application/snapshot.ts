import type { AppSnapshot, ServerInstanceId } from "@kiss-worker/protocol";
import { Value } from "typebox/value";
import { AppSnapshotSchema } from "@kiss-worker/protocol";
import type { AppDatabase } from "../storage/database.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { ModelController } from "../pi/model-controller.js";
import type { SessionRegistry } from "../pi/session-registry.js";

const RECENT_SESSION_LIMIT = 50;

export class SnapshotService {
  readonly #database: AppDatabase;
  readonly #serverInstanceId: ServerInstanceId;
  readonly #broadcaster: EventBroadcaster | undefined;
  readonly #modelController: ModelController | undefined;
  readonly #sessionRegistry: SessionRegistry<any> | undefined;

  constructor(
    database: AppDatabase,
    serverInstanceId: ServerInstanceId,
    broadcaster?: EventBroadcaster,
    modelController?: ModelController,
    sessionRegistry?: SessionRegistry<any>,
  ) {
    this.#database = database;
    this.#serverInstanceId = serverInstanceId;
    this.#broadcaster = broadcaster;
    this.#modelController = modelController;
    this.#sessionRegistry = sessionRegistry;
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
        items: recent.map((task) => ({
          id: task.id,
          title: task.title,
          cwd: task.cwd,
          updatedAt: task.updatedAt,
          isStreaming: false,
        })),
        nextCursor,
      },
      settings,
      modelCatalog,
      runtime: { activeSessionIds },
    });
  }
}
