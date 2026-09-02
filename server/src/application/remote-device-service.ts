import { createHash, randomBytes, randomUUID } from "node:crypto";
import type {
  RemoteDevice,
  RemoteDeviceId,
  RemotePairingExchangeRequest,
  RemotePairingExchangeResponse,
  RemotePairingResponse,
  RemoteStatus,
} from "@kiss-worker/protocol";
import type {
  CommandDispatchResult,
  RemoteCommand,
  RemoteCommandPort,
} from "./command-ports.js";
import type {
  EasyTierPairingConfig,
  EasyTierRuntimePort,
} from "../platform/easytier-runtime.js";
import type { RemoteDeviceRecord, RemoteDeviceStore } from "./storage-ports.js";

const PAIRING_TTL_MS = 5 * 60_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
const ONLINE_TTL_MS = 2 * 60_000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export interface RemoteControlPort extends RemoteCommandPort {
  status(): RemoteStatus;
  createPairing(): RemotePairingResponse;
  listDevices(): RemoteDevice[];
  renameDevice(deviceId: RemoteDeviceId, name: string): RemoteStatus;
  revokeDevice(deviceId: RemoteDeviceId): RemoteStatus;
}

export interface RemoteAuthAuthority {
  allowedHosts(): readonly string[];
  authenticateRemote(token: string): boolean;
  exchangePairing(
    input: RemotePairingExchangeRequest,
  ): RemotePairingExchangeResponse;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function validName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 128) throw new Error("Device name is invalid");
  return name;
}

function deviceFromRecord(
  record: RemoteDeviceRecord,
  now: number,
): RemoteDevice {
  const revoked = record.revokedAt !== null;
  const lastSeen = record.lastSeenAt
    ? Date.parse(record.lastSeenAt)
    : Number.NaN;
  const online = Number.isFinite(lastSeen) && now - lastSeen <= ONLINE_TTL_MS;
  return {
    id: record.id as RemoteDeviceId,
    name: record.name,
    platform: record.platform,
    status: revoked ? "revoked" : online ? "online" : "offline",
    createdAt: record.createdAt,
    ...(record.lastSeenAt ? { lastSeenAt: record.lastSeenAt } : {}),
  };
}

export class RemoteDeviceService
  implements RemoteControlPort, RemoteAuthAuthority, RemoteCommandPort
{
  readonly #store: RemoteDeviceStore;
  readonly #network: EasyTierRuntimePort;
  readonly #now: () => Date;
  #listenerListening = false;
  #listenerError: string | undefined;

  constructor(options: {
    store: RemoteDeviceStore;
    network: EasyTierRuntimePort;
    now?: () => Date;
  }) {
    this.#store = options.store;
    this.#network = options.network;
    this.#now = options.now ?? (() => new Date());
  }

  status(): RemoteStatus {
    const network = this.#network.status();
    const listenerReady = network.state !== "online" || this.#listenerListening;
    const state =
      network.state === "online" && !this.#listenerListening
        ? this.#listenerError
          ? "error"
          : "starting"
        : network.state;
    return {
      ...network,
      state,
      pairingAvailable: network.pairingAvailable && listenerReady,
      ...(state === "error" && this.#listenerError
        ? { message: this.#listenerError }
        : state === "starting" && network.state === "online"
          ? { message: "Remote HTTP listener is starting" }
          : {}),
      devices: this.listDevices(),
    };
  }

  setListenerStatus(listening: boolean, error?: string): void {
    this.#listenerListening = listening;
    this.#listenerError = error?.slice(0, 512);
  }

  listDevices(): RemoteDevice[] {
    const now = this.#now().getTime();
    return this.#store
      .listRemoteDevices()
      .map((device) => deviceFromRecord(device, now));
  }

  createPairing(): RemotePairingResponse {
    const config = this.#network.pairingConfig();
    if (!config) throw new Error("EasyTier remote network is not online");
    const now = this.#now();
    const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS).toISOString();
    const token = randomBytes(32).toString("base64url");
    this.#store.createRemotePairing({
      tokenHash: hashToken(token),
      createdAt: now.toISOString(),
      expiresAt,
      consumedAt: null,
      revokedAt: null,
    });
    return {
      pairingUrl: `${config.endpoint}/pair#token=${encodeURIComponent(token)}`,
      token,
      expiresAt,
      endpoint: config.endpoint,
      virtualIp: config.virtualIp,
      networkName: config.networkName,
      peers: config.peers,
    };
  }

  exchangePairing(
    input: RemotePairingExchangeRequest,
  ): RemotePairingExchangeResponse {
    if (!TOKEN_PATTERN.test(input.token)) {
      throw new Error("Pairing token is invalid or expired");
    }
    const now = this.#now();
    if (
      !this.#store.consumeRemotePairing(
        hashToken(input.token),
        now.toISOString(),
      )
    ) {
      throw new Error("Pairing token is invalid or expired");
    }
    const sessionToken = randomBytes(32).toString("base64url");
    const createdAt = now.toISOString();
    const deviceId = `device-${randomUUID()}`;
    this.#store.upsertRemoteDevice({
      id: deviceId,
      name: validName(input.deviceName ?? "Mobile device"),
      platform: validName(input.platform ?? "mobile"),
      tokenHash: hashToken(sessionToken),
      sessionExpiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
      createdAt,
      lastSeenAt: createdAt,
      revokedAt: null,
    });
    return {
      authenticated: true,
      deviceId: deviceId as RemoteDeviceId,
      sessionToken,
      sessionTtlSeconds: SESSION_TTL_MS / 1_000,
    };
  }

  authenticateRemote(token: string): boolean {
    if (!TOKEN_PATTERN.test(token)) return false;
    const device = this.#store.getRemoteDeviceByTokenHash(hashToken(token));
    if (!device || device.revokedAt !== null) return false;
    if (Date.parse(device.sessionExpiresAt) <= this.#now().getTime())
      return false;
    this.#store.touchRemoteDevice(device.id, this.#now().toISOString());
    return true;
  }

  allowedHosts(): readonly string[] {
    return this.#network.allowedHosts();
  }

  renameDevice(deviceId: RemoteDeviceId, name: string): RemoteStatus {
    const existing = this.#store.getRemoteDevice(deviceId);
    if (!existing || existing.revokedAt !== null)
      throw new Error("Remote device not found");
    this.#store.upsertRemoteDevice({ ...existing, name: validName(name) });
    return this.status();
  }

  revokeDevice(deviceId: RemoteDeviceId): RemoteStatus {
    if (!this.#store.revokeRemoteDevice(deviceId, this.#now().toISOString())) {
      throw new Error("Remote device not found");
    }
    return this.status();
  }

  async dispatch(
    command: RemoteCommand,
  ): Promise<CommandDispatchResult<RemoteCommand>> {
    switch (command.type) {
      case "remote.device.rename":
        return this.renameDevice(command.deviceId, command.name);
      case "remote.device.revoke":
        return this.revokeDevice(command.deviceId);
      default:
        throw new Error("Unknown remote command");
    }
  }
}
