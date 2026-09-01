import { describe, expect, it, vi } from "vitest";

import type { McpServerConfig } from "@kiss-worker/protocol";
import {
  InMemoryMcpConfigStore,
  InMemoryMcpSecretStore,
  McpService,
  validateMcpServerConfig,
} from "../src/application/mcp-service.js";

const localConfig: McpServerConfig = {
  name: "local-tools",
  transport: "stdio",
  enabled: true,
  command: "npx",
  args: ["-y", "example-mcp"],
  auth: "none",
};

describe("MCP service", () => {
  it("rejects transport confusion and insecure remote HTTP endpoints", () => {
    expect(() =>
      validateMcpServerConfig({
        ...localConfig,
        url: "https://example.com/mcp",
      }),
    ).toThrow(/stdio server cannot define url/i);
    const insecureHttpConfig = {
      ...localConfig,
      transport: "streamable-http" as const,
      url: "http://example.com/mcp",
    };
    delete insecureHttpConfig.command;
    expect(() => validateMcpServerConfig(insecureHttpConfig)).toThrow(
      /HTTPS or loopback HTTP/i,
    );
    expect(() =>
      validateMcpServerConfig({
        ...localConfig,
        name: "../escape",
      }),
    ).toThrow(/server name/i);
    expect(() =>
      validateMcpServerConfig({
        ...localConfig,
        auth: "oauth",
      }),
    ).toThrow(/OAuth configuration/i);
    expect(() =>
      validateMcpServerConfig({
        name: "remote-tools",
        transport: "streamable-http",
        enabled: true,
        url: "https://mcp.example.com/mcp",
        auth: "oauth",
        oauth: { authorizationParams: { client_secret: "do-not-accept" } },
      }),
    ).toThrow(/cannot contain credentials/i);
  });

  it("persists safe OAuth discovery settings without accepting credentials", async () => {
    const configStore = new InMemoryMcpConfigStore("/app/pi/mcp.json");
    const secretStore = new InMemoryMcpSecretStore();
    const runtime = {
      getStatuses: vi.fn(() => new Map()),
      getPendingApprovals: vi.fn(() => []),
      reload: vi.fn(async () => undefined),
      respondApproval: vi.fn(async () => true),
      authenticate: vi.fn(async () => ({ ok: true })),
      authenticateComplete: vi.fn(async () => ({ ok: true })),
      logout: vi.fn(async () => undefined),
    };
    const service = new McpService({ configStore, secretStore, runtime });

    await service.upsert({
      name: "remote-tools",
      transport: "streamable-http",
      enabled: true,
      url: "https://mcp.example.com/mcp",
      auth: "oauth",
      oauth: {
        grantType: "authorization_code",
        clientId: "public-client",
        clientSecret: "oauth-secret",
        scope: "tools",
        redirectUri: "http://127.0.0.1:43123/callback",
      },
    });

    expect(configStore.read().mcpServers["remote-tools"]?.oauth).toEqual({
      grantType: "authorization_code",
      clientId: "public-client",
      clientSecret: "${KISS_WORKER_MCP_OAUTH_CLIENT_SECRET_REMOTE_TOOLS}",
      scope: "tools",
      redirectUri: "http://127.0.0.1:43123/callback",
    });
    expect((await service.snapshot()).servers[0]?.oauth).toEqual({
      grantType: "authorization_code",
      clientId: "public-client",
      scope: "tools",
      redirectUri: "http://127.0.0.1:43123/callback",
    });
    expect(await secretStore.get("remote-tools")).toEqual({
      oauthClientSecret: "oauth-secret",
    });
    expect(JSON.stringify(await service.snapshot())).not.toContain(
      "oauth-secret",
    );
  });

  it("persists a redacted config and stores credentials separately", async () => {
    const configStore = new InMemoryMcpConfigStore("/app/pi/mcp.json");
    const secretStore = new InMemoryMcpSecretStore();
    const runtime = {
      getStatuses: vi.fn(() => new Map()),
      getPendingApprovals: vi.fn(() => []),
      reload: vi.fn(async () => undefined),
      respondApproval: vi.fn(async () => true),
      authenticate: vi.fn(async () => ({ ok: true })),
      authenticateComplete: vi.fn(async () => ({ ok: true })),
      logout: vi.fn(async () => undefined),
    };
    const service = new McpService({ configStore, secretStore, runtime });

    await service.upsert({
      ...localConfig,
      headers: { Authorization: "Bearer top-secret" },
      env: { API_KEY: "env-secret" },
    });

    const persisted = configStore.read();
    expect(JSON.stringify(persisted)).not.toContain("top-secret");
    expect(persisted.mcpServers["local-tools"]?.headers).toEqual({
      Authorization: "${KISS_WORKER_MCP_HEADER_LOCAL_TOOLS_AUTHORIZATION}",
    });
    expect(persisted.mcpServers["local-tools"]?.env).toEqual({
      API_KEY: "${KISS_WORKER_MCP_ENV_LOCAL_TOOLS_API_KEY}",
    });
    expect(await secretStore.get("local-tools")).toEqual({
      headers: { Authorization: "Bearer top-secret" },
      env: { API_KEY: "env-secret" },
    });

    const snapshot = await service.snapshot();
    expect(snapshot.configPath).toBe("/app/pi/mcp.json");
    expect(snapshot.servers[0]).toMatchObject({
      name: "local-tools",
      headerNames: ["Authorization"],
      envKeys: ["API_KEY"],
      hasBearerToken: false,
    });
    expect(JSON.stringify(snapshot)).not.toContain("top-secret");
    expect(JSON.stringify(snapshot)).not.toContain("env-secret");
    await service.remove("local-tools");
    expect(process.env.KISS_WORKER_MCP_ENV_LOCAL_TOOLS_API_KEY).toBeUndefined();
  });

  it("reloads the runtime after exposure changes and publishes a safe snapshot", async () => {
    const configStore = new InMemoryMcpConfigStore("/app/pi/mcp.json");
    const secretStore = new InMemoryMcpSecretStore();
    const runtime = {
      getStatuses: vi.fn(() => new Map()),
      getPendingApprovals: vi.fn(() => []),
      reload: vi.fn(async () => undefined),
      respondApproval: vi.fn(async () => true),
      authenticate: vi.fn(async () => ({ ok: true })),
      authenticateComplete: vi.fn(async () => ({ ok: true })),
      logout: vi.fn(async () => undefined),
    };
    const broadcaster = { incrementRevision: vi.fn(), broadcast: vi.fn() };
    const service = new McpService({
      configStore,
      secretStore,
      runtime,
      broadcaster,
      loadCache: () => ({
        version: 1,
        servers: { "local-tools": { tools: [{ name: "search" }] } },
      }),
    });
    await service.upsert(localConfig);

    await service.setToolExposure("local-tools", "search", "direct");

    expect(configStore.read().mcpServers["local-tools"]?.directTools).toEqual([
      "search",
    ]);
    expect(runtime.reload).toHaveBeenCalledWith("local-tools");
    expect(broadcaster.incrementRevision).toHaveBeenCalled();
    expect(broadcaster.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "mcp.updated" }),
    );

    await service.setEnabled("local-tools", false);
    const disabled = await service.snapshot();
    expect(disabled.servers[0]?.toolCount).toBe(0);
    expect(disabled.servers[0]?.tools[0]?.exposure).toBe("disabled");
  });

  it("completes manual OAuth callbacks through the active Pi runtime", async () => {
    const configStore = new InMemoryMcpConfigStore("/app/pi/mcp.json");
    const secretStore = new InMemoryMcpSecretStore();
    const runtime = {
      getStatuses: vi.fn(() => new Map()),
      getPendingApprovals: vi.fn(() => []),
      reload: vi.fn(async () => undefined),
      respondApproval: vi.fn(async () => true),
      authenticate: vi.fn(async () => ({ ok: true })),
      authenticateComplete: vi.fn(async () => ({ ok: true })),
      logout: vi.fn(async () => undefined),
    };
    const service = new McpService({ configStore, secretStore, runtime });
    await service.upsert({
      name: "remote-tools",
      transport: "streamable-http",
      enabled: true,
      url: "https://mcp.example.com/mcp",
      auth: "oauth",
    });

    await service.dispatch({
      type: "mcp.auth.complete",
      serverName: "remote-tools",
      input: "http://127.0.0.1:43123/callback?code=temporary",
    });

    expect(runtime.authenticateComplete).toHaveBeenCalledWith(
      "remote-tools",
      "http://127.0.0.1:43123/callback?code=temporary",
    );
    expect(runtime.reload).toHaveBeenCalledWith("remote-tools");
  });

  it("clears a previous bearer credential when auth is explicitly disabled", async () => {
    const configStore = new InMemoryMcpConfigStore("/app/pi/mcp.json");
    const secretStore = new InMemoryMcpSecretStore();
    const runtime = {
      getStatuses: vi.fn(() => new Map()),
      getPendingApprovals: vi.fn(() => []),
      reload: vi.fn(async () => undefined),
      respondApproval: vi.fn(async () => true),
      authenticate: vi.fn(async () => ({ ok: true })),
      authenticateComplete: vi.fn(async () => ({ ok: true })),
      logout: vi.fn(async () => undefined),
    };
    const service = new McpService({ configStore, secretStore, runtime });

    await service.upsert(localConfig);
    await service.setBearerToken("local-tools", "temporary-token");
    await service.upsert({ ...localConfig, auth: "none" });

    expect(await secretStore.get("local-tools")).toBeUndefined();
    expect(configStore.read().mcpServers["local-tools"]?.auth).toBe(false);
    expect((await service.snapshot()).servers[0]?.hasBearerToken).toBe(false);
  });
});
