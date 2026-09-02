import { describe, expect, it } from "vitest";
import type { McpSnapshot } from "@kiss-worker/protocol";
import { createBootstrapAuthority } from "../src/transport/auth.js";
import { createTestServer } from "./support/create-test-server.js";

describe("MCP management transport", () => {
  it("serves the MCP snapshot behind the existing local auth boundary", async () => {
    const snapshot: McpSnapshot = {
      version: 1,
      configPath: "/tmp/mcp.json",
      servers: [],
      pendingApprovals: [],
      totalTools: 0,
      totalResources: 0,
      connectedServers: 0,
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const credentials = createBootstrapAuthority();
    const app = await createTestServer({
      bootstrapAuthority: credentials.authority,
      mcpManagement: { snapshot: async () => snapshot },
    });
    try {
      await app.ready();
      const unauthenticated = await app.inject({
        method: "GET",
        url: "/api/mcp",
      });
      expect(unauthenticated.statusCode).toBe(401);

      const exchange = await app.inject({
        method: "POST",
        url: "/api/auth/bootstrap",
        headers: {
          host: "127.0.0.1:4173",
          origin: "http://127.0.0.1:4173",
          "content-type": "application/json",
        },
        payload: { token: credentials.token },
      });
      const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];
      const authenticated = await app.inject({
        method: "GET",
        url: "/api/mcp",
        headers: { host: "127.0.0.1:4173", cookie },
      });
      expect(authenticated.statusCode).toBe(200);
      expect(authenticated.json().data).toEqual(snapshot);
    } finally {
      await app.close();
    }
  });
});
