import type { ReverseProxyStatus } from "@kiss-worker/protocol";
import type { ContextSettingsStore } from "./storage-ports.js";

function readBoolean(value: unknown): boolean {
  return value === true;
}

function readUrl(value: unknown): string {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : "http://127.0.0.1:4010";
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export class ReverseProxyStatusService {
  readonly #settings: Pick<ContextSettingsStore, "getSetting">;
  readonly #isListening: () => boolean;
  readonly #getError: () => string | undefined;
  readonly #now: () => Date;

  constructor(options: {
    settings: Pick<ContextSettingsStore, "getSetting">;
    isListening?: () => boolean;
    getError?: () => string | undefined;
    now?: () => Date;
  }) {
    this.#settings = options.settings;
    this.#isListening = options.isListening ?? (() => false);
    this.#getError = options.getError ?? (() => undefined);
    this.#now = options.now ?? (() => new Date());
  }

  status(): ReverseProxyStatus {
    const url = readUrl(this.#settings.getSetting("proxy-url"));
    const enabled = readBoolean(this.#settings.getSetting("proxy-enabled"));
    const configured = isHttpUrl(url);
    const listening = enabled && configured && this.#isListening();
    const error = this.#getError();
    return {
      checkedAt: this.#now().toISOString(),
      enabled,
      configured,
      listening,
      url,
      ...(listening
        ? {}
        : {
            message: !enabled
              ? "Reverse proxy is disabled"
              : !configured
                ? "Reverse proxy URL is invalid"
                : (error ?? "Reverse proxy listener is not running"),
          }),
    };
  }
}
