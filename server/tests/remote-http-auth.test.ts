import { afterEach, describe, expect, it } from "vitest";
import type { RemoteStatus } from "@kiss-worker/protocol";
import { RemoteDeviceService } from "../src/application/remote-device-service.js";
import type { EasyTierRuntimePort } from "../src/platform/easytier-runtime.js";
import { AppDatabase } from "../src/storage/database.js";
import { createTestServer } from "./support/create-test-server.js";

const networkStatus: Omit<RemoteStatus, "devices"> = {
  enabled: true,
  state: "online",
  easytierAvailable: true,
  configured: true,
  virtualIp: "10.144.144.1",
  port: 4011,
  endpoint: "http://10.144.144.1:4011",
  pairingAvailable: true,
  checkedAt: new Date().toISOString(),
};

const network: EasyTierRuntimePort = {
  status: () => networkStatus,
  pairingConfig: () => ({
    endpoint: "http://10.144.144.1:4011",
    virtualIp: "10.144.144.1",
    port: 4011,
    networkName: "kiss-worker-test",
    networkSecret: "test-network-secret",
    peers: [],
  }),
  allowedHosts: () => ["10.144.144.1"],
  syncFromSettings: async () => undefined,
  stop: async () => undefined,
};

const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];
const databases: AppDatabase[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  for (const database of databases.splice(0)) database.close();
});

describe("remote HTTP auth", () => {
  it("requires a paired device session and accepts a one-time exchange", async () => {
    const remote = new RemoteDeviceService({
      store: (() => {
        const database = new AppDatabase(":memory:");
        databases.push(database);
        return database;
      })(),
      network,
    });
    remote.setListenerStatus(true);
    const pairing = remote.createPairing();
    expect(pairing).not.toHaveProperty("networkSecret");
    expect(pairing.pairingUrl).toContain("/pair#token=");
    expect(pairing.pairingUrl).not.toContain("/pair?token=");
    const app = await createTestServer({
      remoteControlService: remote,
      remoteAuth: remote,
    });
    apps.push(app);

    const unauthorized = await app.inject({
      method: "GET",
      url: "/api/remote/status",
      headers: { host: "10.144.144.1" },
    });
    expect(unauthorized.statusCode).toBe(401);

    const exchange = await app.inject({
      method: "POST",
      url: "/api/remote/pairing/exchange",
      headers: {
        host: "10.144.144.1",
        "content-type": "application/json",
      },
      payload: { token: pairing.token, deviceName: "Phone", platform: "pwa" },
    });
    expect(exchange.statusCode).toBe(200);
    const sessionToken = (exchange.json().data as { sessionToken: string })
      .sessionToken;

    const status = await app.inject({
      method: "GET",
      url: "/api/remote/status",
      headers: {
        host: "10.144.144.1",
        authorization: `Bearer ${sessionToken}`,
      },
    });
    expect(status.statusCode).toBe(200);
    expect(
      (status.json().data as { devices: Array<{ name: string }> }).devices[0]
        ?.name,
    ).toBe("Phone");

    const queryToken = await app.inject({
      method: "GET",
      url: `/api/remote/status?token=${encodeURIComponent(sessionToken)}`,
      headers: { host: "10.144.144.1" },
    });
    expect(queryToken.statusCode).toBe(401);
  });
});
