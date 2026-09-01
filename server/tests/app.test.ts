import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  EnvironmentIntegrityResponse,
  StorageInfoResponse,
} from "@kiss-worker/protocol";
import type { ServerInstanceId } from "@kiss-worker/protocol";

import { createBootstrapAuthority } from "../src/transport/auth.js";
import { CommandDispatcher } from "../src/application/command-dispatcher.js";
import { CommandService } from "../src/application/command-service.js";
import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import type { EnvironmentIntegrityService } from "../src/application/environment-integrity-service.js";
import type { StorageInfoPort } from "../src/application/transport-ports.js";
import { ModelCommandHandler } from "../src/application/model-command-handler.js";
import { SessionCommandHandler } from "../src/application/session-command-handler.js";
import { SessionService } from "../src/application/session-service.js";
import { SettingsCommandHandler } from "../src/application/settings-command-handler.js";
import { AppDatabase } from "../src/storage/database.js";
import {
  SessionRegistry,
  type ManagedRuntimeFactory,
} from "../src/pi/session-registry.js";
import type { AgentEvent } from "@kiss-worker/protocol";
import { createTestServer } from "./support/create-test-server.js";

const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("Node Core app", () => {
  it("preserves provider and model fields through runtime update transport", async () => {
    const database = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster(
      "server-model-transport" as ServerInstanceId,
    );
    let selectedModel: { provider: string; model: string } | undefined;
    const factory: ManagedRuntimeFactory<AgentEvent> = {
      create: async (input) => ({
        session: {
          sessionId: input.sessionId,
          sessionFile: "/tmp/model-transport.jsonl",
          bindExtensions: async () => {},
          reloadSkills: async () => {},
          setBuiltinTools: () => {},
          subscribe: () => () => {},
          setModel: async (provider: string, model: string) => {
            selectedModel = { provider, model };
          },
        },
        dispose: async () => {},
      }),
    };
    const registry = new SessionRegistry(factory, () => {});
    const sessionService = new SessionService(database, registry, broadcaster);
    const commandService = new CommandService(
      database,
      new CommandDispatcher(
        new SessionCommandHandler(sessionService),
        new SettingsCommandHandler(database, sessionService, broadcaster),
        new ModelCommandHandler(undefined, broadcaster),
      ),
      broadcaster,
    );
    const credential = createBootstrapAuthority();
    const app = await createTestServer({
      bootstrapAuthority: credential.authority,
      database,
      broadcaster,
      sessionRegistry: registry,
      sessionService,
      commandService,
      logger: false,
      serverInstanceId: "server-model-transport",
    });
    apps.push(app);

    const exchange = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        host: "127.0.0.1:4173",
        origin: "http://127.0.0.1:4173",
        "content-type": "application/json",
      },
      payload: { token: credential.token },
    });
    const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];
    const response = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        host: "127.0.0.1:4173",
        origin: "http://127.0.0.1:4173",
        cookie,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "model-transport-create",
        command: {
          type: "session.create",
          sessionId: "model-transport-session",
          title: "Model transport",
          cwd: "/tmp",
        },
      },
    });
    expect(response.statusCode).toBe(200);

    const update = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        host: "127.0.0.1:4173",
        origin: "http://127.0.0.1:4173",
        cookie,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "model-transport-update",
        command: {
          type: "session.runtime.update",
          sessionId: "model-transport-session",
          provider: "ollama-cloud",
          model: "nemotron-3-nano:30b",
        },
      },
    });

    expect(update.statusCode).toBe(200);
    expect(update.json().state).toBe("succeeded");
    expect(selectedModel).toEqual({
      provider: "ollama-cloud",
      model: "nemotron-3-nano:30b",
    });
  });

  it("returns a schema-valid health response with a correlation ID", async () => {
    const app = await createTestServer({
      logger: false,
      serverInstanceId: "server-test",
      version: "0.1.0",
      uptimeSeconds: () => 12.5,
      requestId: () => "request-test",
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toBe("request-test");
    expect(response.json()).toEqual({
      status: "ok",
      serverInstanceId: "server-test",
      version: "0.1.0",
      uptimeSeconds: 12.5,
    });
  });

  it("returns a bounded JSON error instead of route or stack details", async () => {
    const app = await createTestServer({
      logger: false,
      serverInstanceId: "server-test",
      version: "0.1.0",
      requestId: () => "request-not-found",
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/missing" });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found",
        requestId: "request-not-found",
      },
    });
    expect(response.body).not.toContain("/missing");
    expect(response.body).not.toContain("stack");
  });

  it("protects the environment integrity endpoint and returns live check results", async () => {
    const unauthenticatedApp = await createTestServer({ logger: false });
    apps.push(unauthenticatedApp);

    const unauthorized = await unauthenticatedApp.inject({
      method: "GET",
      url: "/api/environment/integrity",
      headers: { host: "127.0.0.1:4173" },
    });

    expect(unauthorized.statusCode).toBe(401);

    const credential = createBootstrapAuthority();
    const checkResult: EnvironmentIntegrityResponse = {
      checkedAt: "2026-08-29T00:00:00.000Z",
      items: [
        { id: "node", status: "available", version: "v24.0.1" },
        { id: "pi", status: "invalid", reasonCode: "not-found" },
        { id: "rg", status: "available", version: "v15.2.0" },
        { id: "fd", status: "invalid", reasonCode: "non-zero-exit" },
      ],
    };
    const service: Pick<EnvironmentIntegrityService, "check"> = {
      check: vi.fn(async () => checkResult),
    };
    const app = await createTestServer({
      bootstrapAuthority: credential.authority,
      environmentIntegrityService: service,
      logger: false,
    });
    apps.push(app);

    const exchange = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        host: "127.0.0.1:4173",
        origin: "http://127.0.0.1:4173",
        "content-type": "application/json",
      },
      payload: { token: credential.token },
    });
    const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];

    const response = await app.inject({
      method: "GET",
      url: "/api/environment/integrity",
      headers: { host: "127.0.0.1:4173", cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      checkedAt: "2026-08-29T00:00:00.000Z",
      items: [
        { id: "node", status: "available", version: "v24.0.1" },
        { id: "pi", status: "invalid", reasonCode: "not-found" },
        { id: "rg", status: "available", version: "v15.2.0" },
        { id: "fd", status: "invalid", reasonCode: "non-zero-exit" },
      ],
    });
    expect(service.check).toHaveBeenCalledOnce();
  });

  it("protects the storage endpoint and returns live storage metadata", async () => {
    const unauthenticatedApp = await createTestServer({ logger: false });
    apps.push(unauthenticatedApp);

    const unauthorized = await unauthenticatedApp.inject({
      method: "GET",
      url: "/api/environment/storage",
      headers: { host: "127.0.0.1:4173" },
    });
    expect(unauthorized.statusCode).toBe(401);

    const credential = createBootstrapAuthority();
    const storageResult: StorageInfoResponse = {
      checkedAt: "2026-09-01T00:00:00.000Z",
      locations: [
        {
          kind: "database",
          path: "/tmp/app.sqlite3",
          exists: true,
          sizeBytes: 12,
          fileCount: 1,
          directoryCount: 0,
        },
        {
          kind: "pi-agent",
          path: "/tmp/pi",
          exists: true,
          sizeBytes: 0,
          fileCount: 0,
          directoryCount: 1,
        },
        {
          kind: "sessions",
          path: "/tmp/sessions",
          exists: false,
          sizeBytes: 0,
          fileCount: 0,
          directoryCount: 0,
        },
        {
          kind: "context",
          path: "/tmp/context",
          exists: false,
          sizeBytes: 0,
          fileCount: 0,
          directoryCount: 0,
        },
      ],
    };
    const service: StorageInfoPort = {
      getInfo: vi.fn(async () => storageResult),
    };
    const app = await createTestServer({
      bootstrapAuthority: credential.authority,
      storageInfoService: service,
      logger: false,
    });
    apps.push(app);

    const exchange = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        host: "127.0.0.1:4173",
        origin: "http://127.0.0.1:4173",
        "content-type": "application/json",
      },
      payload: { token: credential.token },
    });
    const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];

    const response = await app.inject({
      method: "GET",
      url: "/api/environment/storage",
      headers: { host: "127.0.0.1:4173", cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(storageResult);
    expect(service.getInfo).toHaveBeenCalledOnce();
  });
});
