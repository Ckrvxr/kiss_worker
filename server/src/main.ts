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
import { EventBroadcaster } from "./application/event-broadcaster.js";
import { SessionService } from "./application/session-service.js";
import { SessionQueryService } from "./application/session-query-service.js";
import { SnapshotService } from "./application/snapshot.js";
import { SkillCatalogService } from "./application/skill-catalog-service.js";
import { SessionStateService } from "./application/session-state-service.js";
import { EnvironmentIntegrityService } from "./application/environment-integrity-service.js";
import { PiSdkAdapter } from "./pi/pi-sdk-adapter.js";
import { SessionRegistry } from "./pi/session-registry.js";
import { AppDatabase } from "./storage/database.js";
import { SystemTrashSessionArtifactStore } from "./storage/session-artifacts.js";

const LOOPBACK_HOST = "127.0.0.1";
const DEFAULT_PORT = 0;
const MAX_PORT = 65_535;
const SHUTDOWN_TIMEOUT_MS = 5_000;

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
  const database = new AppDatabase(
    readAbsolutePath(
      process.env.KISS_WORKER_DATABASE_PATH,
      DEFAULT_DATABASE_PATH,
      "KISS_WORKER_DATABASE_PATH",
    ),
  );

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
  const sessionArtifacts = new SystemTrashSessionArtifactStore(sessionDir);
  const skillCatalogService = new SkillCatalogService(database);

  const piAdapter = await PiSdkAdapter.create({
    agentDir,
    sessionDir,
    skillPaths: skillCatalogService.skillRoots(),
    getInstalledSkillPaths: () => skillCatalogService.installedSkillPaths(),
    getEnabledSkillPaths: () => skillCatalogService.enabledSkillPaths(),
    getSettings: () => database.getAllSettings(),
  });
  const broadcaster = new EventBroadcaster(serverInstanceId);
  const sessionStateService = new SessionStateService(database, broadcaster);
  sessionStateService.recoverStaleActivity();
  const sessionQueryService = new SessionQueryService(
    database,
    sessionStateService,
  );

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
  const commandDispatcher = new CommandDispatcher(
    new SessionCommandHandler(sessionService),
    new SettingsCommandHandler(
      database,
      sessionService,
      broadcaster,
      skillCatalogService,
    ),
    new ModelCommandHandler(piAdapter.controller, broadcaster),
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
  );

  const app = await createHttpServer(
    {
      auth: bootstrap.authority,
      commands: commandService,
      environment: new EnvironmentIntegrityService(),
      events: broadcaster,
      sessions: sessionService,
      sessionQuery: sessionQueryService,
      skills: skillCatalogService,
      snapshot: snapshotService,
    },
    {
      logger: { stream: process.stderr },
      shutdown: async () => {
        try {
          await sessionRegistry.dispose();
        } finally {
          database.close();
        }
      },
      webRoot: readAbsolutePath(
        process.env.KISS_WORKER_WEB_ROOT,
        DEFAULT_WEB_ROOT,
        "KISS_WORKER_WEB_ROOT",
      ),
    },
  );

  await sessionService.resumeQueuedSessions();

  const address = await app.listen({
    host: LOOPBACK_HOST,
    port: readPort(process.env.KISS_WORKER_PORT),
  });
  const port = new URL(address).port;

  process.stdout.write(
    `${JSON.stringify({ event: "server.bootstrap", token: bootstrap.token })}\n`,
  );
  process.stdout.write(
    `${JSON.stringify({
      event: "server.ready",
      host: LOOPBACK_HOST,
      port: Number(port),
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
