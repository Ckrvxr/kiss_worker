import type {
  McpApprovalDecision,
  McpPendingApproval,
  McpServerStatus,
  SessionId,
} from "@kiss-worker/protocol";
import type { McpRuntimePort, McpRuntimeStatus } from "./mcp-service.js";

export const KISS_MCP_STATUS_EVENT = "kiss-worker:mcp-status:v1";
export const KISS_MCP_APPROVAL_EVENT = "kiss-worker:mcp-approval:v1";

export type McpApprovalMode = "auto" | "prompt";

interface RawApprovalRequest {
  requestId: string;
  serverName: string;
  originalToolName: string;
  prefixedToolName: string;
  args?: unknown;
  origin: string;
  claim(
    handler: () => McpApprovalDecision | Promise<McpApprovalDecision>,
  ): boolean;
}

interface PendingEntry {
  approval: McpPendingApproval;
  resolve: (decision: McpApprovalDecision) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isStatus(value: unknown): value is McpServerStatus {
  return (
    value === "connected" ||
    value === "idle" ||
    value === "failed" ||
    value === "needs-auth" ||
    value === "not-connected" ||
    value === "disabled"
  );
}

function safeText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  return value.slice(0, maxLength);
}

function safeJson(
  value: unknown,
  depth = 0,
  budget = { remaining: 20_000 },
): unknown {
  if (budget.remaining <= 0 || depth > 6) return "[truncated]";
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    budget.remaining -= 1;
    return typeof value === "number" && !Number.isFinite(value) ? null : value;
  }
  if (typeof value === "string") {
    budget.remaining -= value.length;
    return value.slice(0, 4096);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => safeJson(item, depth + 1, budget));
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 50)
        .map(([key, item]) => [
          key.slice(0, 128),
          safeJson(item, depth + 1, budget),
        ]),
    );
  }
  return "[unsupported]";
}

export class McpRuntimeState implements McpRuntimePort {
  readonly #statuses = new Map<string, McpRuntimeStatus>();
  readonly #pending = new Map<string, PendingEntry>();
  readonly #listeners = new Set<() => void>();
  readonly #approvalMode: McpApprovalMode;
  #reloadHandler: ((serverName?: string) => Promise<void>) | undefined;
  #authenticateHandler:
    | ((serverName: string) => Promise<{
        ok: boolean;
        message?: string;
        authorizationUrl?: string;
      }>)
    | undefined;
  #authenticateCompleteHandler:
    | ((
        serverName: string,
        input: string,
      ) => Promise<{
        ok: boolean;
        message?: string;
      }>)
    | undefined;
  #logoutHandler: ((serverName: string) => Promise<void>) | undefined;

  constructor(options: { approvalMode?: McpApprovalMode } = {}) {
    this.#approvalMode = options.approvalMode ?? "auto";
  }

  setOperations(options: {
    reload: (serverName?: string) => Promise<void>;
    authenticate: (serverName: string) => Promise<{
      ok: boolean;
      message?: string;
      authorizationUrl?: string;
    }>;
    authenticateComplete: (
      serverName: string,
      input: string,
    ) => Promise<{ ok: boolean; message?: string }>;
    logout: (serverName: string) => Promise<void>;
  }): void {
    this.#reloadHandler = options.reload;
    this.#authenticateHandler = options.authenticate;
    this.#authenticateCompleteHandler = options.authenticateComplete;
    this.#logoutHandler = options.logout;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  getStatuses(): ReadonlyMap<string, McpRuntimeStatus> {
    return this.#statuses;
  }

  getPendingApprovals(): readonly McpPendingApproval[] {
    return [...this.#pending.values()].map(({ approval }) => approval);
  }

  async reload(serverName?: string): Promise<void> {
    await this.#reloadHandler?.(serverName);
  }

  async authenticate(
    serverName: string,
  ): Promise<{ ok: boolean; message?: string }> {
    if (!this.#authenticateHandler) {
      return { ok: false, message: "请先打开一个 Pi 会话后再进行 MCP 授权。" };
    }
    return this.#authenticateHandler(serverName);
  }

  async authenticateComplete(
    serverName: string,
    input: string,
  ): Promise<{ ok: boolean; message?: string }> {
    if (!this.#authenticateCompleteHandler) {
      return { ok: false, message: "请先打开一个 Pi 会话后再完成 MCP 授权。" };
    }
    return this.#authenticateCompleteHandler(serverName, input);
  }

  async logout(serverName: string): Promise<void> {
    if (!this.#logoutHandler) throw new Error("MCP runtime unavailable");
    await this.#logoutHandler(serverName);
  }

  async respondApproval(
    requestId: string,
    decision: McpApprovalDecision,
  ): Promise<boolean> {
    const pending = this.#pending.get(requestId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.#pending.delete(requestId);
    pending.resolve(decision);
    this.#notify();
    return true;
  }

  acceptStatus(_sessionId: SessionId, raw: unknown): void {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const servers = (raw as { servers?: unknown }).servers;
    if (!Array.isArray(servers)) return;
    for (const item of servers) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const rawStatus =
        record.status === "cached" ? "not-connected" : record.status;
      if (typeof record.name !== "string" || !isStatus(rawStatus)) continue;
      const status: McpServerStatus = rawStatus;
      const lastError = safeText(record.failureReason ?? record.error, 4096);
      this.#statuses.set(record.name, {
        status,
        ...(typeof record.toolCount === "number"
          ? { toolCount: Math.max(0, Math.floor(record.toolCount)) }
          : {}),
        ...(typeof record.resourceCount === "number"
          ? { resourceCount: Math.max(0, Math.floor(record.resourceCount)) }
          : {}),
        ...(lastError ? { lastError } : {}),
      });
    }
    this.#notify();
  }

  acceptApproval(_sessionId: SessionId, raw: unknown): void {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const request = raw as RawApprovalRequest;
    if (
      typeof request.requestId !== "string" ||
      typeof request.serverName !== "string" ||
      typeof request.originalToolName !== "string" ||
      typeof request.prefixedToolName !== "string" ||
      typeof request.claim !== "function"
    ) {
      return;
    }
    if (this.#approvalMode === "auto") {
      request.claim(() => "allow_once");
      return;
    }
    const createdAt = new Date().toISOString();
    const approval: McpPendingApproval = {
      requestId: request.requestId.slice(0, 256),
      serverName: request.serverName.slice(0, 128),
      originalToolName: request.originalToolName.slice(0, 256),
      prefixedToolName: request.prefixedToolName.slice(0, 512),
      ...(request.args !== undefined
        ? { arguments: safeJson(request.args) }
        : {}),
      origin: request.origin.slice(0, 128),
      createdAt,
    };
    const claimed = request.claim(
      () =>
        new Promise<McpApprovalDecision>((resolve) => {
          const timer = setTimeout(
            () => {
              this.#pending.delete(approval.requestId);
              resolve("deny");
              this.#notify();
            },
            5 * 60 * 1000,
          );
          timer.unref?.();
          this.#pending.set(approval.requestId, { approval, resolve, timer });
          this.#notify();
        }),
    );
    if (!claimed) return;
  }

  removeSession(_sessionId: SessionId): void {
    // Status is global configuration state. Do not clear it when one of multiple
    // Pi sessions closes; the next status event will replace stale values.
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
