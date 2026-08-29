import { afterEach, describe, expect, it } from "vitest";

import { createCoreApp } from "../src/app.js";

const apps: Array<Awaited<ReturnType<typeof createCoreApp>>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("Node Core app", () => {
  it("returns a schema-valid health response with a correlation ID", async () => {
    const app = await createCoreApp({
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
    const app = await createCoreApp({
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
});
