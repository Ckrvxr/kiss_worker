import { randomUUID } from "node:crypto";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import {
  AppSnapshotSchema,
  CommandEnvelopeSchema,
  CommandReceiptSchema,
  ContextSnapshotSchema,
  ErrorEnvelopeSchema,
  EnvironmentIntegrityResponseSchema,
  FolderSuggestionSchema,
  HealthResponseSchema,
  McpSnapshotSchema,
  PaginatedSessionSummarySchema,
  RecentEventsResponseSchema,
  RequestIdSchema,
  ServerInstanceIdSchema,
  SessionIdSchema,
  SessionSnapshotSchema,
  SkillCatalogSchema,
  StatisticsResponseSchema,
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

import { registerLocalAuth, type BootstrapAuthority } from "./auth.js";
import { InvalidCursorError } from "../errors.js";
import type {
  HttpServerApplicationPorts,
  SessionListQuery,
} from "../application/transport-ports.js";

export interface HttpServerDependencies extends HttpServerApplicationPorts {
  readonly auth: BootstrapAuthority;
}

export interface HttpServerOptions {
  logger?: FastifyServerOptions["logger"];
  requestId?: () => string;
  uptimeSeconds?: () => number;
  version?: string;
  webRoot?: string;
  shutdown?: () => void | Promise<void>;
}

export async function createHttpServer(
  dependencies: HttpServerDependencies,
  options: HttpServerOptions = {},
): Promise<FastifyInstance> {
  const serverInstanceId = Value.Parse(
    ServerInstanceIdSchema,
    dependencies.events.serverInstanceId,
  );
  const version = options.version ?? "0.1.0";
  const uptimeSeconds = options.uptimeSeconds ?? (() => process.uptime());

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

  const auth = await registerLocalAuth(app, dependencies.auth);

  app.addHook("onClose", async () => {
    await options.shutdown?.();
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
    async () => dependencies.snapshot.current(),
  );

  app.get(
    "/api/skills",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: SkillCatalogSchema } },
    },
    async () => dependencies.skills.catalog(),
  );

  app.get(
    "/api/statistics",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: StatisticsResponseSchema } },
    },
    async () => dependencies.statistics.getStatistics(),
  );

  app.get(
    "/api/context",
    {
      preHandler: auth.requireSession,
      schema: {
        querystring: Type.Object({}, { additionalProperties: false }),
        response: { 200: ContextSnapshotSchema },
      },
    },
    async () => dependencies.context.getContext(),
  );

  if (dependencies.mcp) {
    app.get(
      "/api/mcp",
      {
        preHandler: auth.requireSession,
        schema: { response: { 200: McpSnapshotSchema } },
      },
      async () => dependencies.mcp!.snapshot(),
    );
  }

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
        serverInstanceId: dependencies.events.serverInstanceId,
        replayable: dependencies.events.canReplaySince(since),
        events: dependencies.events.getRecentEventsSince(since),
      };
    },
  );

  app.get(
    "/api/environment/integrity",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: EnvironmentIntegrityResponseSchema } },
    },
    async () => dependencies.environment.check(),
  );

  app.get(
    "/api/sessions",
    {
      preHandler: auth.requireSession,
      schema: {
        querystring: Type.Object(
          {
            cursor: Type.Optional(
              Type.String({ minLength: 1, maxLength: 512 }),
            ),
            pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
          },
          { additionalProperties: false },
        ),
        response: { 200: PaginatedSessionSummarySchema },
      },
    },
    async (request) =>
      dependencies.sessionQuery.list(request.query as SessionListQuery),
  );

  app.get(
    "/api/sessions/:sessionId",
    {
      preHandler: auth.requireSession,
      schema: {
        params: Type.Object(
          { sessionId: SessionIdSchema },
          { additionalProperties: false },
        ),
        response: {
          200: SessionSnapshotSchema,
          404: ErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { sessionId } = request.params as { sessionId: SessionId };
      try {
        return await dependencies.sessions.getSessionSnapshot(sessionId);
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
      const envelope = Value.Parse(CommandEnvelopeSchema, request.body);
      const receipt = await dependencies.commands.execute(envelope);
      const code = receipt.state === "accepted" ? 202 : 200;
      return reply.code(code).send(receipt);
    },
  );

  app.get(
    "/api/folder/suggest",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: FolderSuggestionSchema } },
    },
    async () => ({
      suggestedFolder: dependencies.sessions.suggestNewSessionFolder(),
    }),
  );

  app.get(
    "/api/events",
    {
      websocket: true,
      preHandler: auth.requireSession,
    },
    (socket) => {
      const unsubscribe = dependencies.events.subscribe((eventJson) => {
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
    const isInvalidCursorError = error instanceof InvalidCursorError;
    const statusCode =
      isPayloadTooLarge || isValidationError || isInvalidCursorError
        ? isPayloadTooLarge
          ? 413
          : 422
        : 500;

    const envelope: ErrorEnvelope = {
      error: {
        code: isPayloadTooLarge
          ? "PAYLOAD_TOO_LARGE"
          : isValidationError || isInvalidCursorError
            ? "VALIDATION_ERROR"
            : "INTERNAL_ERROR",
        message: isPayloadTooLarge
          ? "Request body too large"
          : isValidationError || isInvalidCursorError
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
