import { afterEach, describe, expect, it } from "vitest";
import type { RemoteStatus } from "@kiss-worker/protocol";
import { RemoteDeviceService } from "../src/application/remote-device-service.js";
import type { EasyTierRuntimePort } from "../src/platform/easytier-runtime.js";
import { AppDatabase } from "../src/storage/database.js";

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
    peers: ["tcp://shared.example:11010"],
  }),
  allowedHosts: () => ["10.144.144.1"],
  syncFromSettings: async () => undefined,
  stop: async () => undefined,
};

const databases: AppDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

describe("RemoteDeviceService", () => {
  it("consumes a pairing token once and authenticates a paired device", () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const service = new RemoteDeviceService({ store: database, network });
    const pairing = service.createPairing();
    expect(pairing).not.toHaveProperty("networkSecret");

    const exchanged = service.exchangePairing({
      token: pairing.token,
      deviceName: "My phone",
      platform: "ios",
    });
    expect(service.authenticateRemote(exchanged.sessionToken)).toBe(true);
    expect(() => service.exchangePairing({ token: pairing.token })).toThrow(
      "Pairing token is invalid or expired",
    );
    expect(service.listDevices()[0]).toMatchObject({
      id: exchanged.deviceId,
      name: "My phone",
      platform: "ios",
      status: "online",
    });
  });

  it("revokes a device and rejects its session token", () => {
    const database = new AppDatabase(":memory:");
    databases.push(database);
    const service = new RemoteDeviceService({ store: database, network });
    const pairing = service.createPairing();
    const exchanged = service.exchangePairing({ token: pairing.token });

    service.revokeDevice(exchanged.deviceId);
    expect(service.authenticateRemote(exchanged.sessionToken)).toBe(false);
    expect(service.listDevices()[0]?.status).toBe("revoked");
  });
});
