import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import type { RemoteNetworkState, RemoteStatus } from "@kiss-worker/protocol";
import type { ContextSettingsStore } from "../application/storage-ports.js";

const DEFAULT_REMOTE_PORT = 4011;
const DEFAULT_BINARY = "easytier-core";
const MAX_PEERS = 64;

export type EasyTierPairingConfig = {
  endpoint: string;
  virtualIp: string;
  port: number;
  networkName: string;
  networkSecret: string;
  peers: string[];
};

export interface EasyTierRuntimePort {
  status(): Omit<RemoteStatus, "devices">;
  pairingConfig(): EasyTierPairingConfig | undefined;
  allowedHosts(): string[];
  syncFromSettings(): Promise<void>;
  stop(): Promise<void>;
}

function settingString(
  settings: Pick<ContextSettingsStore, "getSetting">,
  key: string,
): string {
  const value = settings.getSetting(key);
  return typeof value === "string" ? value.trim() : "";
}

function settingBoolean(
  settings: Pick<ContextSettingsStore, "getSetting">,
  key: string,
): boolean {
  return settings.getSetting(key) === true;
}

function validIpv4(value: string): boolean {
  const parts = value.split(".");
  return (
    parts.length === 4 &&
    parts.every((part) => {
      if (!/^\d{1,3}$/.test(part)) return false;
      const number = Number(part);
      return number >= 0 && number <= 255;
    })
  );
}

function readPort(value: string): number {
  if (!/^\d{1,5}$/.test(value)) return DEFAULT_REMOTE_PORT;
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65_535
    ? port
    : DEFAULT_REMOTE_PORT;
}

function readPeers(value: string): string[] {
  return value
    .split(/[\n,]/u)
    .map((peer) => peer.trim())
    .filter((peer) => peer.length > 0 && peer.length <= 2048)
    .slice(0, MAX_PEERS);
}

function canFindBinary(binary: string): boolean {
  try {
    if (binary.includes("/")) {
      execFileSync(binary, ["--version"], {
        stdio: "ignore",
        timeout: 2_000,
      });
    } else {
      execFileSync("which", [binary], {
        stdio: "ignore",
        timeout: 2_000,
      });
    }
    return true;
  } catch {
    return false;
  }
}

export class EasyTierRuntime implements EasyTierRuntimePort {
  readonly #settings: Pick<ContextSettingsStore, "getSetting">;
  readonly #binary: string;
  readonly #now: () => Date;
  readonly #findBinary: (binary: string) => boolean;
  #process: ChildProcess | undefined;
  #fingerprint: string | undefined;
  #error: string | undefined;
  #state: RemoteNetworkState = "disabled";

  constructor(options: {
    settings: Pick<ContextSettingsStore, "getSetting">;
    binary?: string;
    now?: () => Date;
    findBinary?: (binary: string) => boolean;
  }) {
    this.#settings = options.settings;
    this.#binary =
      options.binary ?? process.env.KISS_WORKER_EASYTIER_BIN ?? DEFAULT_BINARY;
    this.#now = options.now ?? (() => new Date());
    this.#findBinary = options.findBinary ?? canFindBinary;
  }

  status(): Omit<RemoteStatus, "devices"> {
    const config = this.#configuration();
    const enabled = settingBoolean(this.#settings, "remote-enabled");
    const easytierAvailable = this.#findBinary(this.#binary);
    const configured = Boolean(
      config.virtualIp && config.networkName && config.networkSecret,
    );
    let state: RemoteNetworkState = "disabled";
    let message: string | undefined;
    if (enabled) {
      if (!configured) {
        state = "offline";
        message =
          "Configure EasyTier IP, network name, and KISS_WORKER_EASYTIER_NETWORK_SECRET";
      } else if (!easytierAvailable) {
        state = "unavailable";
        message = "easytier-core is not available on PATH";
      } else if (this.#error) {
        state = "error";
        message = this.#error;
      } else if (this.#process) {
        state = "online";
        message = "EasyTier network is running";
      } else {
        state = this.#state === "starting" ? "starting" : "offline";
        message = "EasyTier network is not running";
      }
    }
    const port = config.port;
    const endpoint = config.virtualIp
      ? `http://${config.virtualIp}:${port}`
      : undefined;
    return {
      enabled,
      state,
      easytierAvailable,
      configured,
      ...(config.virtualIp ? { virtualIp: config.virtualIp } : {}),
      port,
      ...(endpoint ? { endpoint } : {}),
      pairingAvailable: enabled && configured && state === "online",
      checkedAt: this.#now().toISOString(),
      ...(message ? { message } : {}),
    };
  }

  pairingConfig(): EasyTierPairingConfig | undefined {
    const status = this.status();
    const config = this.#configuration();
    if (
      !status.pairingAvailable ||
      !config.virtualIp ||
      !config.networkSecret
    ) {
      return undefined;
    }
    return {
      endpoint: `http://${config.virtualIp}:${config.port}`,
      virtualIp: config.virtualIp,
      port: config.port,
      networkName: config.networkName,
      networkSecret: config.networkSecret,
      peers: config.peers,
    };
  }

  allowedHosts(): string[] {
    const config = this.#configuration();
    return config.virtualIp ? [config.virtualIp] : [];
  }

  async syncFromSettings(): Promise<void> {
    const enabled = settingBoolean(this.#settings, "remote-enabled");
    const config = this.#configuration();
    const fingerprint = JSON.stringify({
      binary: this.#binary,
      virtualIp: config.virtualIp,
      networkName: config.networkName,
      networkSecret: config.networkSecret,
      peers: config.peers,
    });
    if (
      !enabled ||
      !config.virtualIp ||
      !config.networkName ||
      !config.networkSecret
    ) {
      await this.stop();
      this.#state = enabled ? "offline" : "disabled";
      this.#error = undefined;
      return;
    }
    if (!this.#findBinary(this.#binary)) {
      await this.stop();
      this.#state = "unavailable";
      this.#error = undefined;
      return;
    }
    if (this.#process && this.#fingerprint === fingerprint) return;

    await this.stop();
    this.#error = undefined;
    this.#state = "starting";
    const args = [
      "-i",
      config.virtualIp,
      "--network-name",
      config.networkName,
      "--network-secret",
      config.networkSecret,
      ...config.peers.flatMap((peer) => ["-p", peer]),
    ];
    const child = spawn(this.#binary, args, {
      shell: false,
      stdio: "ignore",
    });
    this.#process = child;
    this.#fingerprint = fingerprint;
    child.once("error", (error) => {
      if (this.#process !== child) return;
      this.#process = undefined;
      this.#state = "error";
      this.#error = error.message.slice(0, 512);
    });
    child.once("exit", (code, signal) => {
      if (this.#process !== child) return;
      this.#process = undefined;
      this.#state = "offline";
      this.#error = `EasyTier exited${code === null ? ` with ${signal ?? "unknown signal"}` : ` with code ${code}`}`;
    });
    this.#state = "online";
  }

  async stop(): Promise<void> {
    const child = this.#process;
    this.#process = undefined;
    this.#fingerprint = undefined;
    if (!child) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      child.once("exit", finish);
      child.once("error", finish);
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGTERM");
      const timeout = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL");
        finish();
      }, 2_000);
      timeout.unref();
    });
  }

  #configuration(): {
    virtualIp: string;
    networkName: string;
    networkSecret: string;
    peers: string[];
    port: number;
  } {
    const ip = settingString(this.#settings, "easytier-ip");
    return {
      virtualIp: validIpv4(ip) ? ip : "",
      networkName: settingString(this.#settings, "easytier-network-name").slice(
        0,
        128,
      ),
      networkSecret: (
        process.env.KISS_WORKER_EASYTIER_NETWORK_SECRET ?? ""
      ).trim(),
      peers: readPeers(
        process.env.KISS_WORKER_EASYTIER_PEERS ??
          settingString(this.#settings, "easytier-peers"),
      ),
      port: readPort(settingString(this.#settings, "remote-port")),
    };
  }
}
