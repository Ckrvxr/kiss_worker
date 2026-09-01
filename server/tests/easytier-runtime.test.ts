import { afterEach, describe, expect, it, vi } from "vitest";

import { EasyTierRuntime } from "../src/platform/easytier-runtime.js";

const originalSecret = process.env.KISS_WORKER_EASYTIER_NETWORK_SECRET;

afterEach(() => {
  if (originalSecret === undefined) {
    delete process.env.KISS_WORKER_EASYTIER_NETWORK_SECRET;
  } else {
    process.env.KISS_WORKER_EASYTIER_NETWORK_SECRET = originalSecret;
  }
});

function settings(values: Record<string, string | boolean>) {
  return { getSetting: (key: string) => values[key] };
}

describe("EasyTierRuntime", () => {
  it("reports disabled without probing a configured network", () => {
    const findBinary = vi.fn(() => false);
    const runtime = new EasyTierRuntime({
      settings: settings({ "remote-enabled": false }),
      findBinary,
    });

    expect(runtime.status()).toMatchObject({
      enabled: false,
      state: "disabled",
      configured: false,
      pairingAvailable: false,
    });
    expect(findBinary).toHaveBeenCalledWith("easytier-core");
  });

  it("reports an enabled network as offline until the secret and address exist", async () => {
    delete process.env.KISS_WORKER_EASYTIER_NETWORK_SECRET;
    const runtime = new EasyTierRuntime({
      settings: settings({
        "remote-enabled": true,
        "easytier-ip": "10.144.144.1",
        "easytier-network-name": "kiss-worker",
      }),
      findBinary: () => true,
    });

    expect(runtime.status()).toMatchObject({
      enabled: true,
      state: "offline",
      configured: false,
      pairingAvailable: false,
    });
    await runtime.syncFromSettings();
    expect(runtime.status().state).toBe("offline");
  });

  it("reports a missing binary explicitly and never starts a process", async () => {
    process.env.KISS_WORKER_EASYTIER_NETWORK_SECRET = "test-secret";
    const runtime = new EasyTierRuntime({
      settings: settings({
        "remote-enabled": true,
        "easytier-ip": "10.144.144.1",
        "easytier-network-name": "kiss-worker",
        "remote-port": "4011",
      }),
      findBinary: () => false,
    });

    expect(runtime.status()).toMatchObject({
      enabled: true,
      state: "unavailable",
      configured: true,
      pairingAvailable: false,
    });
    await runtime.syncFromSettings();
    expect(runtime.status().state).toBe("unavailable");
    expect(runtime.pairingConfig()).toBeUndefined();
  });
});
