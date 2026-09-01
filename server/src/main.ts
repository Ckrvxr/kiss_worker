import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AgentEvent, ServerInstanceId } from "@kiss-worker/protocol";
import { createHttpServer } from "./transport/http-server.js";
import { createBootstrapAuthority } from "./transport/auth.js";
import { CommandService } from "./application/command-service.js";
import { CommandDispatcher } from "./application/command-dispatcher.js";
import { ModelCommandHandler } from "./application/model-command-handler.js";
import { SessionCommandHandler } from "./application/session-command-handler.js";
import { SettingsCommandHandler } from "./application/settings-command-handler.js";
import { ContextCommandHandler } from "./application/context-command-handler.js";
import {
  ContextService,
  DEFAULT_CONTEXT_DIRECTORY,
  readPromptModuleConfiguration,
} from "./application/context-service.js";
import { EventBroadcaster } from "./application/event-broadcaster.js";
import { SessionService } from "./application/session-service.js";
import { SessionQueryService } from "./application/session-query-service.js";
import { SnapshotService } from "./application/snapshot.js";
import { SkillCatalogService } from "./application/skill-catalog-service.js";
import { StatisticsService } from "./application/statistics-service.js";
import { SessionStateService } from "./application/session-state-service.js";
import { EnvironmentIntegrityService } from "./application/environment-integrity-service.js";
import { StorageInfoService } from "./application/storage-info-service.js";
import { EnvironmentMaintenanceService } from "./application/environment-maintenance-service.js";
import { ReverseProxyStatusService } from "./application/reverse-proxy-status-service.js";
import { ModelGatewayServer } from "./application/model-gateway-server.js";
import { RemoteDeviceService } from "./application/remote-device-service.js";
import { UpdateStatusService } from "./application/update-status-service.js";
import { ScheduledTaskRunner } from "./application/scheduled-task-runner.js";
import { ScheduledTaskService } from "./application/scheduled-task-service.js";
import { PiSdkAdapter } from "./pi/pi-sdk-adapter.js";
import { SessionRegistry } from "./pi/session-registry.js";
import { AppDatabase } from "./storage/database.js";
import { SystemTrashSessionArtifactStore } from "./storage/session-artifacts.js";
import {
  JsonMcpConfigStore,
  KeyringMcpSecretStore,
  McpService,
  readMcpMetadataCache,
} from "./application/mcp-service.js";
import { McpRuntimeState } from "./application/mcp-runtime-state.js";
import { SystemOperationsService } from "./application/system-operations-service.js";
import { MacosSystemOperations } from "./platform/macos-system-operations.js";
import { EasyTierRuntime } from "./platform/easytier-runtime.js";
import { InternalMcpServer } from "./transport/internal-mcp-server.js";
import { resolveApplicationLogLevel } from "./application/logging.js";

const LOOPBACK_HOST = "127.0.0.1";
const DEFAULT_PORT = 0;
const MAX_PORT = 65_535;
const SHUTDOWN_TIMEOUT_MS = 5_000;
const REMOTE_RETRY_DELAY_MS = 5_000;

const DEFAULT_DATABASE_PATH = join(
  homedir(),
  ".local",
  "share",
  "kiss_worker_beta",
  "ui",
  "app.sqlite3",
);
const DEFAULT_PI_CONFIG_DIR = join(
  homedir(),
  ".config",
  "kiss_worker_beta",
  "pi",
);
const DEFAULT_PI_SESSION_DIR = join(
  homedir(),
  ".local",
  "share",
  "kiss_worker_beta",
  "pi",
  "sessions",
);
const DEFAULT_WEB_ROOT = fileURLToPath(
  new URL("../../web/dist/", import.meta.url),
);

function readPort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT;
  if (!/^\d{1,5}$/.test(value))
    throw new Error("KISS_WORKER_PORT must be an integer");

  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > MAX_PORT) {
    throw new Error("KISS_WORKER_PORT is outside the valid range");
  }
  return port;
}

function readAbsolutePath(
  value: string | undefined,
  fallback: string,
  variable: string,
): string {
  const path = value ?? fallback;
  if (path.length === 0 || path.length > 4_096 || !isAbsolute(path)) {
    throw new Error(`${variable} must be an absolute path`);
  }
  return path;
}

async function start(): Promise<void> {
  const serverInstanceId = randomUUID() as ServerInstanceId;
  const bootstrap = createBootstrapAuthority();
  const databasePath = readAbsolutePath(
    process.env.KISS_WORKER_DATABASE_PATH,
    DEFAULT_DATABASE_PATH,
    "KISS_WORKER_DATABASE_PATH",
  );
  const database = new AppDatabase(databasePath);
  database.recoverScheduledExecutions(new Date().toISOString());

  const agentDir = readAbsolutePath(
    process.env.KISS_WORKER_PI_AGENT_DIR,
    DEFAULT_PI_CONFIG_DIR,
    "KISS_WORKER_PI_AGENT_DIR",
  );
  const sessionDir = readAbsolutePath(
    process.env.KISS_WORKER_PI_SESSION_DIR,
    DEFAULT_PI_SESSION_DIR,
    "KISS_WORKER_PI_SESSION_DIR",
  );
  const contextDirectory = readAbsolutePath(
    process.env.KISS_WORKER_CONTEXT_DIR,
    DEFAULT_CONTEXT_DIRECTORY,
    "KISS_WORKER_CONTEXT_DIR",
  );
  const storageInfoService = new StorageInfoService({
    databasePath,
    piAgentDirectory: agentDir,
    piSessionDirectory: sessionDir,
    contextDirectory,
  });
  const updateStatusService = new UpdateStatusService({
    currentVersion: "0.1.0",
    ...(process.env.KISS_WORKER_UPDATE_MANIFEST_URL
      ? { manifestUrl: process.env.KISS_WORKER_UPDATE_MANIFEST_URL }
      : {}),
  });
  const environmentMaintenanceService = new EnvironmentMaintenanceService(
    database,
  );
  const systemOperationsService = new SystemOperationsService(
    new MacosSystemOperations(),
  );
  const sessionArtifacts = new SystemTrashSessionArtifactStore(sessionDir);
  const skillCatalogService = new SkillCatalogService(database);
  // The application owns a separate Pi/MCP directory. The adapter's default
  // discovery is explicitly isolated from any user-level ~/.pi configuration.
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_MCP_CONFIG_MODE = "exclusive";
  const broadcaster = new EventBroadcaster(serverInstanceId);
  const mcpRuntime = new McpRuntimeState({
    approvalMode:
      process.env.KISS_WORKER_MCP_APPROVAL_MODE === "prompt"
        ? "prompt"
        : "auto",
  });
  const mcpConfigStore = new JsonMcpConfigStore(join(agentDir, "mcp.json"));
  const mcpService = new McpService({
    configStore: mcpConfigStore,
    secretStore: new KeyringMcpSecretStore(mcpConfigStore.path),
    runtime: mcpRuntime,
    broadcaster,
    loadCache: () => readMcpMetadataCache(join(agentDir, "mcp-cache.json")),
  });
  await mcpService.initialize();

  const piAdapter = await PiSdkAdapter.create({
    agentDir,
    sessionDir,
    skillPaths: skillCatalogService.skillRoots(),
    getInstalledSkillPaths: () => skillCatalogService.installedSkillPaths(),
    getEnabledSkillPaths: () => skillCatalogService.enabledSkillPaths(),
    getSettings: () => database.getAllSettings(),
    getPromptConfiguration: () => readPromptModuleConfiguration(database),
    globalAgentsFilePath: join(contextDirectory, "AGENTS.md"),
    mcpRuntime,
  });
  const sessionStateService = new SessionStateService(database, broadcaster);
  sessionStateService.recoverStaleActivity();
  const sessionQueryService = new SessionQueryService(
    database,
    sessionStateService,
  );
  const statisticsService = new StatisticsService(database);

  const sessionRegistry = new SessionRegistry<AgentEvent>(
    piAdapter,
    (sessionId, event) => {
      sessionStateService.applyAgentEvent(event);
      broadcaster.broadcast({
        type: "agent.event",
        payload: event,
      });
    },
  );

  const sessionService = new SessionService(
    database,
    sessionRegistry,
    broadcaster,
    sessionStateService,
    sessionArtifacts,
  );
  const scheduledTaskService = new ScheduledTaskService({
    store: database,
    sessions: sessionService,
    broadcaster,
  });
  const scheduledTaskRunner = new ScheduledTaskRunner({
    service: scheduledTaskService,
  });
  const modelGatewayServer = new ModelGatewayServer({
    settings: database,
    sessions: sessionService,
    models: piAdapter.controller,
    cwd: process.cwd(),
  });
  const reverseProxyStatusService = new ReverseProxyStatusService({
    settings: database,
    isListening: () => modelGatewayServer.isListening(),
    getError: () => modelGatewayServer.error,
  });
  const internalMcpServer = new InternalMcpServer({
    system: systemOperationsService,
    scheduled: scheduledTaskService,
  });
  const easyTierRuntime = new EasyTierRuntime({ settings: database });
  const remoteDeviceService = new RemoteDeviceService({
    store: database,
    network: easyTierRuntime,
  });
  let remoteApp: Awaited<ReturnType<typeof createHttpServer>> | undefined;
  let localApp: Awaited<ReturnType<typeof createHttpServer>> | undefined;
  let remoteRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let remoteSyncChain = Promise.resolve();
  let remoteForceRequested = false;
  let remoteClosing = false;
  let syncRemoteAccess: (force?: boolean) => Promise<void> = async () => {};
  const contextService = new ContextService(
    database,
    sessionService,
    contextDirectory,
    (configuration) => piAdapter.getPromptAssembly(configuration),
  );
  mcpRuntime.setOperations({
    reload: () => sessionRegistry.reloadSkills(),
    authenticate: (serverName) =>
      sessionRegistry.mcpAuthenticate?.(serverName) ??
      Promise.resolve({
        ok: false,
        message: "请先打开一个 Pi 会话后再进行 MCP 授权。",
      }),
    authenticateComplete: (serverName, input) =>
      sessionRegistry.mcpAuthenticateComplete?.(serverName, input) ??
      Promise.resolve({
        ok: false,
        message: "请先打开一个 Pi 会话后再完成 MCP 授权。",
      }),
    logout: (serverName) =>
      sessionRegistry.mcpLogout?.(serverName) ??
      Promise.reject(new Error("请先打开一个 Pi 会话后再管理 MCP 授权。")),
  });
  const commandDispatcher = new CommandDispatcher(
    new SessionCommandHandler(sessionService),
    new SettingsCommandHandler(
      database,
      sessionService,
      broadcaster,
      skillCatalogService,
      async () => {
        const logLevel = resolveApplicationLogLevel(database.getAllSettings());
        if (localApp) localApp.log.level = logLevel;
        if (remoteApp) remoteApp.log.level = logLevel;
        await Promise.all([
          modelGatewayServer.syncFromSettings().catch(() => undefined),
          syncRemoteAccess(),
        ]);
      },
    ),
    new ModelCommandHandler(piAdapter.controller, broadcaster),
    mcpService,
    new ContextCommandHandler(contextService),
    scheduledTaskService,
    systemOperationsService,
    remoteDeviceService,
  );
  const commandService = new CommandService(
    database,
    commandDispatcher,
    broadcaster,
  );
  const snapshotService = new SnapshotService(
    database,
    serverInstanceId,
    sessionQueryService,
    broadcaster,
    piAdapter.controller,
    sessionRegistry,
    mcpService,
  );

  const webRoot = readAbsolutePath(
    process.env.KISS_WORKER_WEB_ROOT,
    DEFAULT_WEB_ROOT,
    "KISS_WORKER_WEB_ROOT",
  );
  const applicationDependencies = {
    auth: bootstrap.authority,
    commands: commandService,
    environment: new EnvironmentIntegrityService(),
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
    mcp: mcpService,
    remote: remoteDeviceService,
  };

  const scheduleRemoteRetry = () => {
    if (remoteClosing || remoteRetryTimer) return;
    const network = easyTierRuntime.status();
    if (
      !network.enabled ||
      !network.configured ||
      (network.state !== "starting" &&
        network.state !== "online" &&
        network.state !== "error")
    ) {
      return;
    }
    remoteRetryTimer = setTimeout(() => {
      remoteRetryTimer = undefined;
      void syncRemoteAccess(false).catch(() => undefined);
    }, REMOTE_RETRY_DELAY_MS);
    remoteRetryTimer.unref?.();
  };

  const reconcileRemoteAccess = async (force: boolean) => {
    if (remoteClosing) return;
    if (force) {
      if (remoteRetryTimer) {
        clearTimeout(remoteRetryTimer);
        remoteRetryTimer = undefined;
      }
      if (remoteApp) {
        await remoteApp.close();
        remoteApp = undefined;
      }
      remoteDeviceService.setListenerStatus(false);
    } else if (remoteApp) {
      const network = easyTierRuntime.status();
      if (network.state === "online") {
        scheduleRemoteRetry();
        return;
      }
      await remoteApp.close();
      remoteApp = undefined;
      remoteDeviceService.setListenerStatus(false);
    }

    remoteDeviceService.setListenerStatus(false);
    await easyTierRuntime.syncFromSettings();
    if (remoteClosing) return;
    const network = easyTierRuntime.status();
    const pairing = easyTierRuntime.pairingConfig();
    if (!pairing || network.state !== "online") {
      scheduleRemoteRetry();
      return;
    }

    let candidate: Awaited<ReturnType<typeof createHttpServer>> | undefined;
    try {
      candidate = await createHttpServer(
        {
          ...applicationDependencies,
          remoteAuth: remoteDeviceService,
        },
        {
          logger: {
            level: resolveApplicationLogLevel(database.getAllSettings()),
            stream: process.stderr,
          },
          webRoot,
        },
      );
      await candidate.listen({
        host: pairing.virtualIp,
        port: pairing.port,
      });
      remoteApp = candidate;
      remoteDeviceService.setListenerStatus(true);
      scheduleRemoteRetry();
    } catch (error: unknown) {
      await candidate?.close().catch(() => undefined);
      remoteDeviceService.setListenerStatus(
        false,
        error instanceof Error ? error.message : "Remote HTTP listener failed",
      );
      scheduleRemoteRetry();
    }
  };

  syncRemoteAccess = (force = true) => {
    remoteForceRequested ||= force;
    const run = remoteSyncChain.then(async () => {
      const requestedForce = remoteForceRequested;
      remoteForceRequested = false;
      await reconcileRemoteAccess(requestedForce);
    });
    remoteSyncChain = run.catch(() => undefined);
    return run;
  };

  const app = await createHttpServer(applicationDependencies, {
    logger: {
      level: resolveApplicationLogLevel(database.getAllSettings()),
      stream: process.stderr,
    },
    shutdown: async () => {
      scheduledTaskRunner.stop();
      try {
        remoteClosing = true;
        if (remoteRetryTimer) {
          clearTimeout(remoteRetryTimer);
          remoteRetryTimer = undefined;
        }
        await remoteSyncChain;
        if (remoteApp) {
          await remoteApp.close();
          remoteApp = undefined;
        }
        remoteDeviceService.setListenerStatus(false);
        await easyTierRuntime.stop();
        await modelGatewayServer.stop();
        await internalMcpServer.stop();
        await sessionRegistry.dispose();
      } finally {
        database.close();
      }
    },
    webRoot,
  });
  localApp = app;

  await modelGatewayServer.syncFromSettings();
  await syncRemoteAccess();
  const internalMcpReady = await internalMcpServer.start();
  process.env.KISS_WORKER_INTERNAL_MCP_URL = internalMcpReady.url;
  process.env.KISS_WORKER_INTERNAL_MCP_TOKEN = internalMcpReady.token;
  await sessionService.resumeQueuedSessions();

  const address = await app.listen({
    host: LOOPBACK_HOST,
    port: readPort(process.env.KISS_WORKER_PORT),
  });
  const port = new URL(address).port;
  scheduledTaskRunner.start();

  process.stdout.write(
    `${JSON.stringify({ event: "server.bootstrap", token: bootstrap.token })}\n`,
  );
  process.stdout.write(
    `${JSON.stringify({
      event: "server.ready",
      host: LOOPBACK_HOST,
      port: Number(port),
      internalMcpPort: internalMcpReady.port,
      serverInstanceId,
    })}\n`,
  );
  let closing = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (closing) return;
    closing = true;

    const timeout = setTimeout(() => {
      process.stderr.write(
        `${JSON.stringify({ event: "server.shutdown_timeout", signal })}\n`,
      );
      process.exitCode = 1;
    }, SHUTDOWN_TIMEOUT_MS);
    timeout.unref();

    try {
      await app.close();
      process.stdout.write(
        `${JSON.stringify({ event: "server.stopped", signal })}\n`,
      );
    } finally {
      clearTimeout(timeout);
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

try {
  await start();
} catch (error) {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const errorMessage =
    error instanceof Error ? error.message : "Unknown startup error";
  process.stderr.write(
    `${JSON.stringify({ event: "server.start_failed", errorName, errorMessage })}\n`,
  );
  process.exitCode = 1;
}
