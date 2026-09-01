import type { AppSnapshot, ServerInstanceId } from "@kiss-worker/protocol";
import { Value } from "typebox/value";
import { AppSnapshotSchema } from "@kiss-worker/protocol";
import type { SettingsReader } from "./storage-ports.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { SessionRegistryPort } from "../pi/session-registry.js";
import type { McpManagementPort, SessionQueryPort } from "./transport-ports.js";
import type { ModelManagementPort } from "./model-management-port.js";

const RECENT_SESSION_LIMIT = 50;

export class SnapshotService {
  readonly #settings: SettingsReader;
  readonly #serverInstanceId: ServerInstanceId;
  readonly #broadcaster: EventBroadcaster | undefined;
  readonly #modelController: Pick<ModelManagementPort, "catalog"> | undefined;
  readonly #sessionRegistry: SessionRegistryPort | undefined;
  readonly #mcp: McpManagementPort | undefined;
  readonly #sessionQueryService: SessionQueryPort;

  constructor(
    settings: SettingsReader,
    serverInstanceId: ServerInstanceId,
    sessionQueryService: SessionQueryPort,
    broadcaster?: EventBroadcaster,
    modelController?: Pick<ModelManagementPort, "catalog">,
    sessionRegistry?: SessionRegistryPort,
    mcp?: McpManagementPort,
  ) {
    this.#settings = settings;
    this.#serverInstanceId = serverInstanceId;
    this.#broadcaster = broadcaster;
    this.#modelController = modelController;
    this.#sessionRegistry = sessionRegistry;
    this.#mcp = mcp;
    this.#sessionQueryService = sessionQueryService;
  }

  async current(): Promise<AppSnapshot> {
    const settings = this.#settings.getAllSettings();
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
      recentSessions: this.#sessionQueryService.list({
        pageSize: RECENT_SESSION_LIMIT,
      }),
      settings,
      modelCatalog,
      runtime: { activeSessionIds },
      ...(this.#mcp ? { mcp: await this.#mcp.snapshot() } : {}),
    });
  }
}
