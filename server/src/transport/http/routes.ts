import {
  ApiSuccessSchema,
  AppSnapshotSchema,
  CommandEnvelopeSchema,
  CommandReceiptSchema,
  ContextSnapshotSchema,
  EnvironmentMaintenanceStatusSchema,
  ErrorEnvelopeSchema,
  EnvironmentIntegrityResponseSchema,
  FolderSuggestionSchema,
  HealthResponseSchema,
  McpSnapshotSchema,
  PaginatedSessionSummarySchema,
  RecentEventsResponseSchema,
  ReverseProxyStatusSchema,
  RemotePairingResponseSchema,
  RemoteStatusSchema,
  SessionIdSchema,
  SessionSnapshotSchema,
  SkillCatalogSchema,
  StatisticsResponseSchema,
  StorageInfoResponseSchema,
  ScheduledTasksResponseSchema,
  SystemStatusSchema,
  UpdateStatusSchema,
  type HealthResponse,
  type ServerInstanceId,
  type SessionId,
} from "@kiss-worker/protocol";
import type { FastifyInstance } from "fastify";
import { Type } from "typebox";
import { Value } from "typebox/value";

import type { SessionListQuery } from "../../application/transport-ports.js";
import type { LocalAuthGuard } from "../auth.js";
import type { HttpServerDependencies } from "../http-server.js";
import { apiErrorEnvelope, apiSuccess } from "../api-response.js";

export interface HttpRouteOptions {
  readonly serverInstanceId: ServerInstanceId;
  readonly version: string;
  readonly uptimeSeconds: () => number;
}

function commandStatusLocation(clientCommandId: string): string {
  return `/api/commands/${encodeURIComponent(clientCommandId)}`;
}

export function registerHttpRoutes(
  app: FastifyInstance,
  dependencies: HttpServerDependencies,
  auth: LocalAuthGuard,
  options: HttpRouteOptions,
): void {
  app.get(
    "/api/health",
    {
      schema: {
        response: { 200: ApiSuccessSchema(HealthResponseSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, {
        status: "ok",
        serverInstanceId: options.serverInstanceId,
        version: options.version,
        uptimeSeconds: options.uptimeSeconds(),
      } satisfies HealthResponse),
  );

  app.get(
    "/api/snapshot",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: ApiSuccessSchema(AppSnapshotSchema) } },
    },
    async (request) =>
      apiSuccess(request, await dependencies.snapshot.current()),
  );

  app.get(
    "/api/skills",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: ApiSuccessSchema(SkillCatalogSchema) } },
    },
    async (request) => apiSuccess(request, dependencies.skills.catalog()),
  );

  app.get(
    "/api/statistics",
    {
      preHandler: auth.requireSession,
      schema: {
        response: { 200: ApiSuccessSchema(StatisticsResponseSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, dependencies.statistics.getStatistics()),
  );

  app.get(
    "/api/context",
    {
      preHandler: auth.requireSession,
      schema: {
        querystring: Type.Object({}, { additionalProperties: false }),
        response: { 200: ApiSuccessSchema(ContextSnapshotSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, await dependencies.context.getContext()),
  );

  if (dependencies.mcp) {
    app.get(
      "/api/mcp",
      {
        preHandler: auth.requireSession,
        schema: { response: { 200: ApiSuccessSchema(McpSnapshotSchema) } },
      },
      async (request) =>
        apiSuccess(request, await dependencies.mcp!.snapshot()),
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
        response: { 200: ApiSuccessSchema(RecentEventsResponseSchema) },
      },
    },
    async (request) => {
      const { sequence } = request.params as { sequence: string };
      const since = Number(sequence);
      return apiSuccess(request, {
        serverInstanceId: dependencies.events.serverInstanceId,
        replayable: dependencies.events.canReplaySince(since),
        events: dependencies.events.getRecentEventsSince(since),
      });
    },
  );

  app.get(
    "/api/environment/integrity",
    {
      preHandler: auth.requireSession,
      schema: {
        response: { 200: ApiSuccessSchema(EnvironmentIntegrityResponseSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, await dependencies.environment.check()),
  );

  app.get(
    "/api/environment/storage",
    {
      preHandler: auth.requireSession,
      schema: {
        response: { 200: ApiSuccessSchema(StorageInfoResponseSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, await dependencies.storage.getInfo()),
  );

  app.get(
    "/api/scheduled-tasks",
    {
      preHandler: auth.requireSession,
      schema: {
        response: { 200: ApiSuccessSchema(ScheduledTasksResponseSchema) },
      },
    },
    async (request) => apiSuccess(request, dependencies.scheduled.snapshot()),
  );

  app.get(
    "/api/update/status",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: ApiSuccessSchema(UpdateStatusSchema) } },
    },
    async (request) => apiSuccess(request, await dependencies.updates.check()),
  );

  app.get(
    "/api/environment/maintenance",
    {
      preHandler: auth.requireSession,
      schema: {
        response: {
          200: ApiSuccessSchema(EnvironmentMaintenanceStatusSchema),
        },
      },
    },
    async (request) => apiSuccess(request, dependencies.maintenance.check()),
  );

  app.post(
    "/api/environment/maintenance/repair",
    {
      preHandler: auth.requireSession,
      schema: {
        response: {
          200: ApiSuccessSchema(EnvironmentMaintenanceStatusSchema),
        },
      },
    },
    async (request) => apiSuccess(request, dependencies.maintenance.repair()),
  );

  app.get(
    "/api/reverse-proxy/status",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: ApiSuccessSchema(ReverseProxyStatusSchema) } },
    },
    async (request) => apiSuccess(request, dependencies.reverseProxy.status()),
  );

  if (dependencies.remote) {
    app.get(
      "/api/remote/status",
      {
        preHandler: auth.requireSession,
        schema: { response: { 200: ApiSuccessSchema(RemoteStatusSchema) } },
      },
      async (request) => apiSuccess(request, dependencies.remote!.status()),
    );
    if (!dependencies.remoteAuth) {
      app.post(
        "/api/remote/pairing",
        {
          preHandler: auth.requireSession,
          schema: {
            response: { 200: ApiSuccessSchema(RemotePairingResponseSchema) },
          },
        },
        async (request) =>
          apiSuccess(request, dependencies.remote!.createPairing()),
      );
    }
  }

  app.get(
    "/api/system/status",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: ApiSuccessSchema(SystemStatusSchema) } },
    },
    async (request) => apiSuccess(request, dependencies.system.status()),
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
        response: {
          200: ApiSuccessSchema(PaginatedSessionSummarySchema),
        },
      },
    },
    async (request) =>
      apiSuccess(
        request,
        dependencies.sessionQuery.list(request.query as SessionListQuery),
      ),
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
          200: ApiSuccessSchema(SessionSnapshotSchema),
          404: ErrorEnvelopeSchema,
        },
      },
    },
    async (request) => {
      const { sessionId } = request.params as { sessionId: SessionId };
      return apiSuccess(
        request,
        await dependencies.sessions.getSessionSnapshot(sessionId),
      );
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
          200: ApiSuccessSchema(CommandReceiptSchema),
          202: ApiSuccessSchema(CommandReceiptSchema),
          409: ErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const envelope = Value.Parse(CommandEnvelopeSchema, request.body);
      const receipt = await dependencies.commands.execute(envelope);
      if (receipt.status === "failed" && receipt.error?.code === "CONFLICT") {
        return reply
          .code(409)
          .type("application/json")
          .send(apiErrorEnvelope(request, "CONFLICT", receipt.error.message));
      }
      const code = receipt.status === "accepted" ? 202 : 200;
      if (receipt.status === "accepted") {
        reply.header(
          "location",
          commandStatusLocation(receipt.clientCommandId),
        );
      }
      return reply.code(code).send(apiSuccess(request, receipt));
    },
  );

  app.get(
    "/api/commands/:clientCommandId",
    {
      preHandler: auth.requireSession,
      schema: {
        params: Type.Object(
          {
            clientCommandId: Type.String({ minLength: 1, maxLength: 128 }),
          },
          { additionalProperties: false },
        ),
        response: {
          200: ApiSuccessSchema(CommandReceiptSchema),
          202: ApiSuccessSchema(CommandReceiptSchema),
          404: ErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { clientCommandId } = request.params as {
        clientCommandId: string;
      };
      const receipt = dependencies.commands.getReceipt(clientCommandId);
      if (!receipt) {
        return reply
          .code(404)
          .type("application/json")
          .send(apiErrorEnvelope(request, "NOT_FOUND", "Command not found"));
      }
      const code = receipt.status === "accepted" ? 202 : 200;
      if (receipt.status === "accepted") {
        reply.header("location", commandStatusLocation(clientCommandId));
      }
      return reply.code(code).send(apiSuccess(request, receipt));
    },
  );

  app.get(
    "/api/folder/suggest",
    {
      preHandler: auth.requireSession,
      schema: { response: { 200: ApiSuccessSchema(FolderSuggestionSchema) } },
    },
    async (request) =>
      apiSuccess(request, {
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
}
