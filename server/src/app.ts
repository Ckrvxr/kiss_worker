import { randomUUID } from "node:crypto";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import {
  AppSnapshotSchema,
  CommandEnvelopeSchema,
  CommandReceiptSchema,
  ErrorEnvelopeSchema,
  EnvironmentIntegrityResponseSchema,
  HealthResponseSchema,
  PaginatedSessionSummarySchema,
  RecentEventsResponseSchema,
  RequestIdSchema,
  ServerInstanceIdSchema,
  SessionIdSchema,
  SessionSnapshotSchema,
  SkillCatalogSchema,
  type ErrorEnvelope,
  type HealthResponse,
  type SessionId,
} from "@kiss-worker/protocol";
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { Type } from "typebox";
import { Value } from "typebox/value";

import {
  createBootstrapAuthority,
  registerLocalAuth,
  type BootstrapAuthority,
} from "./auth.js";
import { SnapshotService } from "./application/snapshot.js";
import { SessionService } from "./application/session-service.js";
import { CommandService } from "./application/command-service.js";
import { EventBroadcaster } from "./application/event-broadcaster.js";
import { EnvironmentIntegrityService } from "./application/environment-integrity-service.js";
import { SkillCatalogService } from "./application/skill-catalog-service.js";
import { SessionStateService } from "./application/session-state-service.js";
import { AppDatabase } from "./storage/database.js";
import { SessionRegistry } from "./pi/session-registry.js";
import type { ModelController } from "./pi/model-controller.js";

export interface CoreAppOptions {
  bootstrapAuthority?: BootstrapAuthority;
  database?: AppDatabase;
  broadcaster?: EventBroadcaster;
  sessionRegistry?: SessionRegistry<any>;
  sessionStateService?: SessionStateService;
  sessionService?: SessionService;
  commandService?: CommandService;
  modelController?: ModelController;
  snapshotService?: SnapshotService;
  skillCatalogService?: SkillCatalogService;
  environmentIntegrityService?: Pick<EnvironmentIntegrityService, "check">;
  logger?: FastifyServerOptions["logger"];
  requestId?: () => string;
  serverInstanceId?: string;
  uptimeSeconds?: () => number;
  version?: string;
  webRoot?: string;
}

export async function createCoreApp(
  options: CoreAppOptions = {},
): Promise<FastifyInstance> {
  const serverInstanceId = Value.Parse(
    ServerInstanceIdSchema,
    options.serverInstanceId ?? randomUUID(),
  );
  const version = options.version ?? "0.1.0";
  const uptimeSeconds = options.uptimeSeconds ?? (() => process.uptime());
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
    new SessionRegistry(
      {
        async create() {
          throw new Error("No session runtime factory provided");
        },
      },
      (sessionId, event) => {
        sessionStateService.applyAgentEvent(event as any);
        broadcaster.broadcast({
          type: "agent.event",
          payload: event,
        });
      },
    );

  const sessionService =
    options.sessionService ??
    new SessionService(
      database,
      sessionRegistry,
      broadcaster,
      sessionStateService,
    );
  const skillCatalogService =
    options.skillCatalogService ?? new SkillCatalogService(database);
  const commandService =
    options.commandService ??
    new CommandService(
      database,
      sessionService,
      broadcaster,
      options.modelController,
      skillCatalogService,
    );
  const snapshots =
    options.snapshotService ??
    new SnapshotService(
      database,
      serverInstanceId,
      broadcaster,
      options.modelController,
      sessionRegistry,
      sessionStateService,
    );
  const environmentIntegrityService =
    options.environmentIntegrityService ?? new EnvironmentIntegrityService();

  const app = Fastify({
    bodyLimit: 1_024,
    ajv: { customOptions: { removeAdditional: false } },
    logger: options.logger ?? false,
    genReqId: () => options.requestId?.() ?? randomUUID(),
  });

  await app.register(fastifyWebsocket);

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  const auth = await registerLocalAuth(
    app,
    options.bootstrapAuthority ?? createBootstrapAuthority().authority,
  );

  app.addHook("onClose", async () => {
    database.close();
    await sessionRegistry.dispose();
  });

  app.get(
    "/api/health",
    {
      schema: {
        response: { 200: HealthResponseSchema },
      },
    },
    async () =>
      ({
        status: "ok",
        serverInstanceId,
        version,
        uptimeSeconds: uptimeSeconds(),
      }) satisfies HealthResponse,
  );

  app.get(
    "/api/snapshot",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: AppSnapshotSchema } },
    },
    async () => snapshots.current(),
  );

  app.get(
    "/api/skills",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: SkillCatalogSchema } },
    },
    async () => skillCatalogService.catalog(),
  );

  app.get(
    "/api/events/recent/:sequence",
    {
      preHandler: auth.requireSession,
      schema: {
        params: Type.Object({
          sequence: Type.String({ pattern: "^\\d{1,16}$" }),
        }),
        response: { 200: RecentEventsResponseSchema },
      },
    },
    async (request) => {
      const { sequence } = request.params as { sequence: string };
      const since = Number(sequence);
      return {
        serverInstanceId: broadcaster.serverInstanceId,
        replayable: broadcaster.canReplaySince(since),
        events: broadcaster.getRecentEventsSince(since),
      };
    },
  );

  app.get(
    "/api/environment/integrity",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: EnvironmentIntegrityResponseSchema } },
    },
    async () => environmentIntegrityService.check(),
  );

  app.get(
    "/api/sessions",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: PaginatedSessionSummarySchema } },
    },
    async () => {
      const tasks = database.listTasks();
      return {
        items: tasks.map((task) =>
          sessionService.stateService.getSummary(task.id as SessionId, task),
        ),
        nextCursor: null,
      };
    },
  );

  app.get(
    "/api/sessions/:sessionId",
    {
      preHandler: auth.requireSession,
      schema: {
        response: {
          200: SessionSnapshotSchema,
          404: ErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { sessionId } = request.params as { sessionId: SessionId };
      try {
        return await sessionService.getSessionSnapshot(sessionId);
      } catch {
        const notFoundEnvelope: ErrorEnvelope = {
          error: {
            code: "NOT_FOUND",
            message: `Session not found: ${sessionId}`,
            requestId: Value.Parse(RequestIdSchema, request.id),
          },
        };
        return reply.code(404).type("application/json").send(notFoundEnvelope);
      }
    },
  );

  app.post(
    "/api/commands",
    {
      bodyLimit: 10 * 1024 * 1024,
      preHandler: auth.requireSession,
      schema: {
        body: CommandEnvelopeSchema,
        response: {
          200: CommandReceiptSchema,
          202: CommandReceiptSchema,
        },
      },
    },
    async (request, reply) => {
      const receipt = await commandService.execute(request.body as any);
      const code = receipt.state === "accepted" ? 202 : 200;
      return reply.code(code).send(receipt);
    },
  );

  app.get(
    "/api/folder/suggest",
    {
      preHandler: auth.requireSession,
    },
    async () => ({
      suggestedFolder: sessionService.suggestNewSessionFolder(),
    }),
  );

  app.get(
    "/api/events",
    {
      websocket: true,
      preHandler: auth.requireSession,
    },
    (socket) => {
      const unsubscribe = broadcaster.subscribe((eventJson) => {
        if (socket.readyState === socket.OPEN) {
          socket.send(eventJson);
        }
      });
      socket.on("close", () => {
        unsubscribe();
      });
    },
  );

  if (options.webRoot !== undefined) {
    await app.register(fastifyStatic, {
      root: options.webRoot,
      index: false,
      redirect: false,
      wildcard: false,
    });
    app.get("/", async (_request, reply) =>
      reply.type("text/html").sendFile("index.html"),
    );
    app.get("/conversation/*", async (_request, reply) =>
      reply.type("text/html").sendFile("index.html"),
    );
    app.get("/settings/*", async (_request, reply) =>
      reply.type("text/html").sendFile("index.html"),
    );
  }

  app.setNotFoundHandler(
    {
      preHandler: (_request, reply, done) => {
        reply.code(404);
        done();
      },
    },
    async (request) =>
      ({
        error: {
          code: "NOT_FOUND",
          message: "Resource not found",
          requestId: Value.Parse(RequestIdSchema, request.id),
        },
      }) satisfies ErrorEnvelope,
  );

  app.setErrorHandler(async (error, request, reply) => {
    const isPayloadTooLarge =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "FST_ERR_CTP_BODY_TOO_LARGE";
    const isValidationError =
      typeof error === "object" && error !== null && "validation" in error;
    const statusCode = isPayloadTooLarge ? 413 : isValidationError ? 422 : 500;

    const envelope: ErrorEnvelope = {
      error: {
        code: isPayloadTooLarge
          ? "PAYLOAD_TOO_LARGE"
          : isValidationError
            ? "VALIDATION_ERROR"
            : "INTERNAL_ERROR",
        message: isPayloadTooLarge
          ? "Request body too large"
          : isValidationError
            ? "Invalid request"
            : "Internal server error",
        requestId: Value.Parse(RequestIdSchema, request.id),
      },
    };
    return reply.code(statusCode).type("application/json").send(envelope);
  });

  await app.ready();
  return app;
}
