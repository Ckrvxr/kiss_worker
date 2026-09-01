import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";

import type {
  AgentEvent,
  ContextPromptAssembly,
  ContextPromptModuleId,
  ServerInstanceId,
} from "@kiss-worker/protocol";

import {
  createBootstrapAuthority,
  type BootstrapAuthority,
} from "../../src/transport/auth.js";
import { CommandDispatcher } from "../../src/application/command-dispatcher.js";
import type {
  CommandDispatchPort,
  CommandExecutionPort,
} from "../../src/application/command-ports.js";
import { CommandService } from "../../src/application/command-service.js";
import { EnvironmentIntegrityService } from "../../src/application/environment-integrity-service.js";
import { StorageInfoService } from "../../src/application/storage-info-service.js";
import { ScheduledTaskService } from "../../src/application/scheduled-task-service.js";
import { EnvironmentMaintenanceService } from "../../src/application/environment-maintenance-service.js";
import { UpdateStatusService } from "../../src/application/update-status-service.js";
import { ReverseProxyStatusService } from "../../src/application/reverse-proxy-status-service.js";
import { EventBroadcaster } from "../../src/application/event-broadcaster.js";
import { ModelCommandHandler } from "../../src/application/model-command-handler.js";
import type { ModelManagementPort } from "../../src/application/model-management-port.js";
import { SessionCommandHandler } from "../../src/application/session-command-handler.js";
import { SessionQueryService } from "../../src/application/session-query-service.js";
import { SessionService } from "../../src/application/session-service.js";
import { SessionStateService } from "../../src/application/session-state-service.js";
import { SettingsCommandHandler } from "../../src/application/settings-command-handler.js";
import { SkillCatalogService } from "../../src/application/skill-catalog-service.js";
import { StatisticsService } from "../../src/application/statistics-service.js";
import { SnapshotService } from "../../src/application/snapshot.js";
import type { HttpServerOptions } from "../../src/transport/http-server.js";
import { createHttpServer } from "../../src/transport/http-server.js";
import type { SessionRegistryPort } from "../../src/pi/session-registry.js";
import { SessionRegistry } from "../../src/pi/session-registry.js";
import { AppDatabase } from "../../src/storage/database.js";
import type {
  McpManagementPort,
  EnvironmentMaintenancePort,
  ReverseProxyStatusPort,
  StorageInfoPort,
  UpdateStatusPort,
} from "../../src/application/transport-ports.js";
import type {
  RemoteAuthAuthority,
  RemoteControlPort,
} from "../../src/application/remote-device-service.js";
import type { McpCommandPort } from "../../src/application/command-ports.js";
import { ContextCommandHandler } from "../../src/application/context-command-handler.js";
import { SystemOperationsService } from "../../src/application/system-operations-service.js";
import { MacosSystemOperations } from "../../src/platform/macos-system-operations.js";
import {
  ContextService,
  type ContextManagementPort,
} from "../../src/application/context-service.js";

const defaultPromptModuleIds: ContextPromptModuleId[] = [
  "custom-base",
  "identity",
  "tools",
  "guidelines",
  "documentation",
  "append",
  "project-context",
  "skills",
  "cwd",
];

export interface TestServerOptions extends HttpServerOptions {
  bootstrapAuthority?: BootstrapAuthority;
  broadcaster?: EventBroadcaster;
  commandDispatcher?: CommandDispatchPort;
  commandService?: CommandExecutionPort;
  database?: AppDatabase;
  environmentIntegrityService?: Pick<EnvironmentIntegrityService, "check">;
  storageInfoService?: StorageInfoPort;
  updateStatusService?: UpdateStatusPort;
  environmentMaintenanceService?: EnvironmentMaintenancePort;
  reverseProxyStatusService?: ReverseProxyStatusPort;
  systemOperationsService?: SystemOperationsService;
  modelController?: ModelManagementPort;
  mcpManagement?: McpManagementPort;
  mcpCommands?: McpCommandPort;
  contextManagement?: ContextManagementPort;
  contextDirectory?: string;
  promptAssembly?: ContextPromptAssembly;
  sessionQueryService?: SessionQueryService;
  sessionRegistry?: SessionRegistryPort;
  sessionService?: SessionService;
  sessionStateService?: SessionStateService;
  skillCatalogService?: SkillCatalogService;
  statisticsService?: StatisticsService;
  scheduledTaskService?: ScheduledTaskService;
  remoteControlService?: RemoteControlPort;
  remoteAuth?: RemoteAuthAuthority;
  snapshotService?: SnapshotService;
  serverInstanceId?: string;
}

export async function createTestServer(
  options: TestServerOptions = {},
): Promise<Awaited<ReturnType<typeof createHttpServer>>> {
  const serverInstanceId = (options.broadcaster?.serverInstanceId ??
    options.serverInstanceId ??
    randomUUID()) as ServerInstanceId;
  const database = options.database ?? new AppDatabase(":memory:");
  const broadcaster =
    options.broadcaster ?? new EventBroadcaster(serverInstanceId);
  const sessionStateService =
    options.sessionStateService ??
    options.sessionService?.stateService ??
    new SessionStateService(database, broadcaster);
  sessionStateService.recoverStaleActivity();
  const sessionRegistry =
    options.sessionRegistry ??
    new SessionRegistry<AgentEvent>(
      {
        async create() {
          throw new Error("No session runtime factory provided");
        },
      },
      (sessionId, event) => {
        sessionStateService.applyAgentEvent(event);
        broadcaster.broadcast({
          type: "agent.event",
          payload: event,
        });
      },
    );
  const sessionQueryService =
    options.sessionQueryService ??
    new SessionQueryService(database, sessionStateService);
  const sessionService =
    options.sessionService ??
    new SessionService(
      database,
      sessionRegistry,
      broadcaster,
      sessionStateService,
    );
  const scheduledTaskService =
    options.scheduledTaskService ??
    new ScheduledTaskService({
      store: database,
      sessions: sessionService,
      broadcaster,
    });
  const systemOperationsService =
    options.systemOperationsService ??
    new SystemOperationsService(new MacosSystemOperations());
  const contextService =
    options.contextManagement ??
    new ContextService(
      database,
      sessionService,
      options.contextDirectory ?? join(tmpdir(), "kiss-worker-test-context"),
      () =>
        options.promptAssembly ?? {
          mode: "default",
          modules: defaultPromptModuleIds.map((id, order) => ({
            id,
            order,
            content: "",
            defaultContent: "",
            editable: false,
            generated: id !== "custom-base",
            active: id !== "custom-base",
            included: false,
            status: id === "custom-base" ? "inactive" : "readonly",
          })),
        },
    );
  const skillCatalogService =
    options.skillCatalogService ?? new SkillCatalogService(database);
  const commandDispatcher =
    options.commandDispatcher ??
    new CommandDispatcher(
      new SessionCommandHandler(sessionService),
      new SettingsCommandHandler(
        database,
        sessionService,
        broadcaster,
        skillCatalogService,
      ),
      new ModelCommandHandler(options.modelController, broadcaster),
      options.mcpCommands,
      new ContextCommandHandler(contextService),
      scheduledTaskService,
      systemOperationsService,
      options.remoteControlService,
    );
  const commandService =
    options.commandService ??
    new CommandService(database, commandDispatcher, broadcaster);
  const snapshotService =
    options.snapshotService ??
    new SnapshotService(
      database,
      serverInstanceId,
      sessionQueryService,
      broadcaster,
      options.modelController,
      sessionRegistry,
      options.mcpManagement,
    );
  const statisticsService =
    options.statisticsService ?? new StatisticsService(database);
  const storageInfoService =
    options.storageInfoService ??
    new StorageInfoService({
      databasePath: ":memory:",
      piAgentDirectory: join(tmpdir(), "kiss-worker-test-pi"),
      piSessionDirectory: join(tmpdir(), "kiss-worker-test-sessions"),
      contextDirectory:
        options.contextDirectory ?? join(tmpdir(), "kiss-worker-test-context"),
    });
  const updateStatusService =
    options.updateStatusService ??
    new UpdateStatusService({ currentVersion: options.version ?? "0.1.0" });
  const environmentMaintenanceService =
    options.environmentMaintenanceService ??
    new EnvironmentMaintenanceService(database);
  const reverseProxyStatusService =
    options.reverseProxyStatusService ??
    new ReverseProxyStatusService({ settings: database });
  const { serverInstanceId: _serverInstanceId, ...httpOptions } = options;
  return createHttpServer(
    {
      auth: options.bootstrapAuthority ?? createBootstrapAuthority().authority,
      commands: commandService,
      environment:
        options.environmentIntegrityService ??
        new EnvironmentIntegrityService(),
      storage: storageInfoService,
      scheduled: scheduledTaskService,
      updates: updateStatusService,
      maintenance: environmentMaintenanceService,
      reverseProxy: reverseProxyStatusService,
      system: systemOperationsService,
      events: broadcaster,
      sessions: sessionService,
      sessionQuery: sessionQueryService,
      skills: skillCatalogService,
      statistics: statisticsService,
      snapshot: snapshotService,
      context: contextService,
      ...(options.mcpManagement ? { mcp: options.mcpManagement } : {}),
      ...(options.remoteControlService
        ? { remote: options.remoteControlService }
        : {}),
      ...(options.remoteAuth ? { remoteAuth: options.remoteAuth } : {}),
    },
    {
      ...httpOptions,
      shutdown: async () => {
        try {
          await options.shutdown?.();
        } finally {
          try {
            await sessionRegistry.dispose();
          } finally {
            database.close();
          }
        }
      },
    },
  );
}
