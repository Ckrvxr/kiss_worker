import { randomUUID } from "node:crypto";

import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";

import type { BootstrapAuthority } from "./auth.js";
import {
  registerLocalAuth,
  registerRemoteAuth,
  type LocalAuthGuard,
} from "./auth.js";
import { mapHttpError, apiErrorEnvelope } from "./api-response.js";
import { registerHttpRoutes } from "./http/routes.js";
import type {
  RemoteAuthAuthority,
  RemoteControlPort,
} from "../application/remote-device-service.js";
import type { HttpServerApplicationPorts } from "../application/transport-ports.js";

export interface HttpServerDependencies extends HttpServerApplicationPorts {
  readonly auth: BootstrapAuthority;
  readonly remoteAuth?: RemoteAuthAuthority;
  readonly remote?: RemoteControlPort;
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

  const auth: LocalAuthGuard = dependencies.remoteAuth
    ? await registerRemoteAuth(app, dependencies.remoteAuth)
    : await registerLocalAuth(app, dependencies.auth);

  app.addHook("onClose", async () => {
    await options.shutdown?.();
  });

  registerHttpRoutes(app, dependencies, auth, {
    serverInstanceId: dependencies.events.serverInstanceId,
    version,
    uptimeSeconds,
  });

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
    app.get("/pair", async (_request, reply) =>
      reply.type("text/html").sendFile("index.html"),
    );
    app.get("/pair/*", async (_request, reply) =>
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
      apiErrorEnvelope(request, "NOT_FOUND", "Resource not found"),
  );

  app.setErrorHandler(async (error, request, reply) => {
    const mapped = mapHttpError(error);
    return reply
      .code(mapped.statusCode)
      .type("application/json")
      .send(apiErrorEnvelope(request, mapped.code, mapped.message));
  });

  await app.ready();
  return app;
}
