import type { UpdateStatus } from "@kiss-worker/protocol";

const MAX_MANIFEST_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 5_000;

type UpdateManifest = {
  version: string;
  releaseUrl?: string;
};

export interface UpdateStatusFetcher {
  (input: string, init?: RequestInit): Promise<Response>;
}

function validUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function manifestValue(value: unknown): UpdateManifest | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.version !== "string" || !record.version.trim()) {
    return undefined;
  }
  return {
    version: record.version.trim().slice(0, 64),
    ...(typeof record.releaseUrl === "string" && validUrl(record.releaseUrl)
      ? { releaseUrl: record.releaseUrl.slice(0, 2048) }
      : {}),
  };
}

export class UpdateStatusService {
  readonly #currentVersion: string;
  readonly #manifestUrl: string | undefined;
  readonly #fetch: UpdateStatusFetcher;
  readonly #now: () => Date;
  readonly #timeoutMs: number;

  constructor(options: {
    currentVersion: string;
    manifestUrl?: string;
    fetch?: UpdateStatusFetcher;
    now?: () => Date;
    timeoutMs?: number;
  }) {
    this.#currentVersion = options.currentVersion;
    this.#manifestUrl = options.manifestUrl;
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? (() => new Date());
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async check(): Promise<UpdateStatus> {
    const checkedAt = this.#now().toISOString();
    if (!this.#manifestUrl) {
      return {
        currentVersion: this.#currentVersion,
        status: "unconfigured",
        checkedAt,
        message: "No update manifest is configured",
      };
    }
    if (!validUrl(this.#manifestUrl)) {
      return {
        currentVersion: this.#currentVersion,
        status: "error",
        checkedAt,
        message: "The update manifest URL is invalid",
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      const response = await this.#fetch(this.#manifestUrl, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        return {
          currentVersion: this.#currentVersion,
          status: "error",
          checkedAt,
          message: `Update manifest returned HTTP ${response.status}`,
        };
      }
      const contentLength = Number(response.headers.get("content-length"));
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_MANIFEST_BYTES
      ) {
        return {
          currentVersion: this.#currentVersion,
          status: "error",
          checkedAt,
          message: "Update manifest is too large",
        };
      }
      const body = await response.text();
      if (body.length > MAX_MANIFEST_BYTES) {
        return {
          currentVersion: this.#currentVersion,
          status: "error",
          checkedAt,
          message: "Update manifest is too large",
        };
      }
      const manifest = manifestValue(JSON.parse(body) as unknown);
      if (!manifest) {
        return {
          currentVersion: this.#currentVersion,
          status: "error",
          checkedAt,
          message: "Update manifest is invalid",
        };
      }
      return {
        currentVersion: this.#currentVersion,
        status:
          manifest.version === this.#currentVersion
            ? "up-to-date"
            : "available",
        checkedAt,
        latestVersion: manifest.version,
        ...(manifest.releaseUrl ? { releaseUrl: manifest.releaseUrl } : {}),
      };
    } catch (error: unknown) {
      return {
        currentVersion: this.#currentVersion,
        status: "error",
        checkedAt,
        message:
          error instanceof DOMException && error.name === "AbortError"
            ? "Update check timed out"
            : "Update check failed",
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
