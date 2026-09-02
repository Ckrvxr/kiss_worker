import { afterEach, describe, expect, it } from "vitest";

import { createBootstrapAuthority } from "../src/transport/auth.js";
import { createTestServer } from "./support/create-test-server.js";

const HOST = "127.0.0.1:4173";
const ORIGIN = `http://${HOST}`;
const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function setup(maxFailures = 5) {
  const credential = createBootstrapAuthority({
    maxFailures,
    now: () => 1_000,
  });
  const app = await createTestServer({
    bootstrapAuthority: credential.authority,
    logger: false,
    requestId: () => "request-auth",
    serverInstanceId: "server-test",
  });
  apps.push(app);
  return { app, token: credential.token };
}

function bootstrapHeaders(origin = ORIGIN) {
  return { host: HOST, origin, "content-type": "application/json" };
}

describe("local bootstrap authentication", () => {
  it("exchanges a one-time token for a hardened server-side session cookie", async () => {
    const { app, token } = await setup();

    const exchange = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token },
    });

    expect(exchange.statusCode).toBe(200);
    expect(exchange.json().data).toMatchObject({ authenticated: true });
    const setCookie = exchange.headers["set-cookie"];
    expect(setCookie).toEqual(expect.stringContaining("kiss_worker_session="));
    expect(setCookie).toEqual(expect.stringContaining("HttpOnly"));
    expect(setCookie).toEqual(expect.stringContaining("SameSite=Strict"));
    expect(setCookie).not.toContain(token);

    const cookie = String(setCookie).split(";", 1)[0];
    const session = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { host: HOST, cookie },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json().data).toMatchObject({ authenticated: true });
  });

  it("rejects a missing token and a replayed token without leaking either credential", async () => {
    const { app, token } = await setup();

    const missing = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: {},
    });
    expect(missing.statusCode).toBe(422);

    const first = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token },
    });
    expect(first.statusCode).toBe(200);

    const replay = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token },
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.body).not.toContain(token);
    expect(replay.headers["set-cookie"]).toBeUndefined();
  });

  it("rejects forged Host and Origin boundaries", async () => {
    const { app, token } = await setup();

    const wrongHost = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: { ...bootstrapHeaders(), host: "attacker.example" },
      payload: { token },
    });
    expect(wrongHost.statusCode).toBe(401);

    const wrongOrigin = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders("http://attacker.example"),
      payload: { token },
    });
    expect(wrongOrigin.statusCode).toBe(401);

    const missingOrigin = await app.inject({
      method: "POST",
      url: "/missing",
      headers: { host: HOST, "content-type": "application/json" },
      payload: {},
    });
    expect(missingOrigin.statusCode).toBe(401);
  });

  it("bounds failed exchanges and oversized request bodies", async () => {
    const { app } = await setup(2);

    const first = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token: "a".repeat(43) },
    });
    expect(first.statusCode).toBe(401);

    const limited = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token: "b".repeat(43) },
    });
    expect(limited.statusCode).toBe(429);

    const oversized = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token: "x".repeat(2_000) },
    });
    expect(oversized.statusCode).toBe(413);
  });

  it("sets restrictive browser security headers", async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: "GET",
      url: "/api/health",
      headers: { host: HOST },
    });

    expect(response.headers["content-security-policy"]).toContain(
      "default-src 'self'",
    );
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("expires bootstrap credentials at the configured deadline", () => {
    let now = 1_000;
    const credential = createBootstrapAuthority({
      bootstrapTtlMs: 1,
      now: () => now,
    });

    now = 1_001;

    expect(credential.authority.exchange(credential.token)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("does not write bootstrap or session tokens to structured logs", async () => {
    let logs = "";
    const credential = createBootstrapAuthority({ now: () => 1_000 });
    const app = await createTestServer({
      bootstrapAuthority: credential.authority,
      logger: { stream: { write: (chunk: string) => (logs += chunk) } },
      requestId: () => "request-log-check",
      serverInstanceId: "server-test",
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: bootstrapHeaders(),
      payload: { token: credential.token },
    });
    const sessionToken = String(response.headers["set-cookie"])
      .split(";", 1)[0]
      ?.split("=", 2)[1];

    expect(response.statusCode).toBe(200);
    expect(logs).not.toContain(credential.token);
    expect(sessionToken).toBeTruthy();
    expect(logs).not.toContain(sessionToken);
  });
});
