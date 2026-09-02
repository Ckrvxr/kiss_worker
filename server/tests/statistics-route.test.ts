import { Value } from "typebox/value";
import { afterEach, describe, expect, it } from "vitest";
import { StatisticsResponseSchema } from "@kiss-worker/protocol";

import { createBootstrapAuthority } from "../src/transport/auth.js";
import { createTestServer } from "./support/create-test-server.js";

const HOST = "127.0.0.1:4173";
const ORIGIN = `http://${HOST}`;
const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("statistics transport", () => {
  it("returns computed statistics for an authenticated local client", async () => {
    const credentials = createBootstrapAuthority();
    const app = await createTestServer({
      bootstrapAuthority: credentials.authority,
      logger: false,
      serverInstanceId: "server-statistics",
    });
    apps.push(app);

    const exchange = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        host: HOST,
        origin: ORIGIN,
        "content-type": "application/json",
      },
      payload: { token: credentials.token },
    });
    const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];
    const response = await app.inject({
      method: "GET",
      url: "/api/statistics",
      headers: { host: HOST, cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(Value.Check(StatisticsResponseSchema, response.json().data)).toBe(
      true,
    );
    expect(response.json().data).toMatchObject({
      summary: {
        totalTokens: 0,
        peakTokens: 0,
        currentStreakDays: 0,
        longestStreakDays: 0,
      },
      models: [],
      trends: { sevenDays: [], thirtyDays: [] },
    });
  });

  it("requires the local session before returning statistics", async () => {
    const app = await createTestServer({ logger: false });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/statistics",
      headers: { host: HOST },
    });

    expect(response.statusCode).toBe(401);
  });
});
