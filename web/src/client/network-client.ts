import type {
  AgentClient,
  AgentEvent,
  AgentHistoryMessage,
  AgentModelCatalog,
  AgentModelConfigInput,
  AgentProviderConfigInput,
  AgentSession,
  AgentSessionQueueUpdate,
  AgentSessionHistory,
  AgentSessionRecord,
  AgentSettings,
  ContextSnapshot,
  ContextPromptModuleId,
  EnvironmentMaintenanceStatus,
  McpAuthStartResult,
  McpServerConfig,
  McpSnapshot,
  McpToolExposure,
  ReverseProxyStatus,
  RemotePairingResponse,
  RemoteStatus,
  ScheduledExecution,
  ScheduledTask,
  ScheduledTaskSchedule,
  ScheduledTaskStatus,
  ScheduledTasksResponse,
  EnvironmentIntegrityResponse,
  SkillCatalog,
  StorageInfoResponse,
  StatisticsResponse,
  ThinkingLevel,
  UpdateStatus,
} from "./agent-contract";
import { resolveNativeShell } from "../native/native-shell";
import {
  AgentModelCatalogSchema,
  ApiFormatSchema,
  ApiSuccessSchema,
  AppSnapshotSchema,
  CommandReceiptSchema,
  ContextSnapshotSchema,
  EnvironmentMaintenanceStatusSchema,
  EnvironmentIntegrityResponseSchema,
  ErrorEnvelopeSchema,
  FolderSuggestionSchema,
  RecentEventsResponseSchema,
  ReverseProxyStatusSchema,
  RemotePairingResponseSchema,
  RemotePairingExchangeResponseSchema,
  RemoteStatusSchema,
  McpSnapshotSchema,
  McpAuthStartResultSchema,
  ServerEventSchema,
  SessionIdSchema,
  RemoteDeviceIdSchema,
  ScheduledTaskIdSchema,
  McpServerNameSchema,
  SessionQueueUpdatedPayloadSchema,
  SessionPromptDispatchSchema,
  SkillCatalogSchema,
  ScheduledExecutionSchema,
  ScheduledTaskSchema,
  ScheduledTasksResponseSchema,
  StorageInfoResponseSchema,
  StatisticsResponseSchema,
  TurnIdSchema,
  UpdateStatusSchema,
} from "@kiss-worker/protocol";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type {
  AgentEvent as ProtocolAgentEvent,
  AppSnapshot,
  CommandEnvelope,
  CommandReceipt,
  CommandResult,
  OfficialCommand,
  RecentEventsResponse as ProtocolRecentEventsResponse,
  FolderSuggestion as ProtocolFolderSuggestion,
  ServerEvent,
  SessionSnapshot as ProtocolSessionSnapshot,
  SessionSummary,
  SessionId as ProtocolSessionId,
  TurnId as ProtocolTurnId,
} from "@kiss-worker/protocol";

export class NetworkAgentClient implements AgentClient {
  private readonly listeners = new Set<(event: AgentEvent) => void>();
  private readonly sessionListeners = new Set<
    (session: AgentSessionRecord) => void
  >();
  private readonly sessionQueueListeners = new Set<
    (update: AgentSessionQueueUpdate) => void
  >();
  private readonly baseUrl: string;
  private readonly pairingToken: string;
  private ws: WebSocket | null = null;
  private serverInstanceId: string = "";
  private sessionToken: string = "";
  private lastSequence: number = 0;
  private pendingEventBuffer: ServerEvent[] = [];
  private isSnapshotLoaded = false;
  private snapshotRequest: Promise<AppSnapshot | null> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(baseUrl?: string) {
    if (baseUrl) {
      this.baseUrl = baseUrl.replace(/\/$/, "");
    } else if (typeof window !== "undefined" && window.location) {
      this.baseUrl = window.location.origin;
    } else {
      this.baseUrl = "http://127.0.0.1:4173";
    }
    const fragment =
      typeof window !== "undefined" && window.location.hash.startsWith("#")
        ? new URLSearchParams(window.location.hash.slice(1))
        : null;
    this.pairingToken =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/pair")
        ? (fragment?.get("token")?.trim() ?? "")
        : "";
  }

  async initialize(): Promise<void> {
    if (this.pairingToken) await this.exchangeRemotePairing();
    else await this.authenticate();
    this.connectWebSocket();
    await this.fetchSnapshot();
  }

  private async exchangeRemotePairing(): Promise<void> {
    const response = await fetch(
      `${this.baseUrl}/api/remote/pairing/exchange`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          token: this.pairingToken,
          deviceName:
            typeof navigator !== "undefined"
              ? navigator.userAgent.slice(0, 96)
              : "PWA",
          platform: "pwa",
        }),
      },
    );
    if (!response.ok) {
      throw new Error(`Remote pairing failed: HTTP ${response.status}`);
    }
    const body = Value.Parse(
      RemotePairingExchangeResponseSchema,
      this.unwrapSuccess(await response.json()),
    );
    if (body.sessionToken) {
      this.sessionToken = body.sessionToken;
    }
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", "/");
    }
  }

  private async authenticate(): Promise<void> {
    const shell = await resolveNativeShell();
    let token = "";

    if (shell) {
      if (
        typeof shell.bootstrapToken === "string" &&
        shell.bootstrapToken.trim()
      ) {
        token = shell.bootstrapToken.trim();
      } else if (typeof shell.getBootstrapToken === "function") {
        try {
          token = await new Promise<string>((resolve) => {
            let handled = false;
            const res = shell.getBootstrapToken!((val: string) => {
              if (!handled) {
                handled = true;
                resolve(val || "");
              }
            });
            if (typeof res === "string" && res) {
              handled = true;
              resolve(res);
            } else {
              Promise.resolve(res)
                .then((v) => {
                  if (!handled) {
                    handled = true;
                    resolve(v || "");
                  }
                })
                .catch(() => resolve(""));
            }
          });
        } catch {
          // ignore
        }
      }
    }

    if (token) {
      try {
        const res = await this.post<{ sessionToken?: string }>(
          "/api/auth/bootstrap",
          { token },
        );
        if (res?.sessionToken) {
          this.sessionToken = res.sessionToken;
        }
        return;
      } catch {
        // Fallback to checking session
      }
    }

    try {
      await this.get("/api/auth/session");
    } catch {
      // Session might not be authenticated yet if token not provided
    }
  }

  private connectWebSocket(): void {
    if (typeof window === "undefined" || !("WebSocket" in window)) return;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    const wsProtocol = this.baseUrl.startsWith("https") ? "wss" : "ws";
    const host = this.baseUrl.replace(/^https?:\/\//, "");
    const wsUrl = `${wsProtocol}://${host}/api/events`;

    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          this.handleServerEvent(message);
        } catch {
          // ignore parsing errors
        }
      };

      this.ws.onclose = () => {
        this.ws = null;
        if (!this.reconnectTimer) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connectWebSocket();
          }, 2000);
        }
      };
    } catch {
      // WebSocket connection failure
    }
  }

  private handleServerEvent(event: unknown): void {
    if (!Value.Check(ServerEventSchema, event)) return;
    const serverEvent = event as ServerEvent;
    if (!this.isSnapshotLoaded) {
      this.pendingEventBuffer.push(serverEvent);
      return;
    }

    if (
      serverEvent.serverInstanceId &&
      this.serverInstanceId &&
      serverEvent.serverInstanceId !== this.serverInstanceId
    ) {
      // Server restarted, re-fetch snapshot
      this.serverInstanceId = serverEvent.serverInstanceId;
      void this.fetchSnapshot();
      return;
    }

    if (serverEvent.sequence && serverEvent.sequence <= this.lastSequence) {
      return; // Deduplicate
    }

    if (serverEvent.sequence && serverEvent.sequence > this.lastSequence + 1) {
      // Sequence gap detected, resync snapshot
      this.pendingEventBuffer.push(serverEvent);
      void this.fetchSnapshot(this.lastSequence);
      return;
    }

    if (serverEvent.sequence) {
      this.lastSequence = serverEvent.sequence;
    }

    this.dispatchServerEvent(serverEvent);
  }

  private readonly catalogListeners = new Set<
    (catalog: AgentModelCatalog) => void
  >();
  private readonly skillCatalogListeners = new Set<
    (catalog: SkillCatalog) => void
  >();
  private readonly mcpSnapshotListeners = new Set<
    (snapshot: McpSnapshot) => void
  >();
  private readonly scheduledTaskListeners = new Set<
    (snapshot: ScheduledTasksResponse) => void
  >();
  private readonly scheduledExecutionListeners = new Set<
    (execution: ScheduledExecution) => void
  >();

  private dispatchServerEvent(serverEvent: ServerEvent): void {
    if (serverEvent.type === "session.updated") {
      const session = this.mapSessionRecord(serverEvent.payload);
      for (const listener of this.sessionListeners) listener(session);
    } else if (serverEvent.type === "session.queue.updated") {
      if (!Value.Check(SessionQueueUpdatedPayloadSchema, serverEvent.payload)) {
        return;
      }
      const update: AgentSessionQueueUpdate = {
        sessionId: String(serverEvent.payload.sessionId),
        items: serverEvent.payload.items,
      };
      for (const listener of this.sessionQueueListeners) listener(update);
    } else if (serverEvent.type === "agent.event") {
      const payload = serverEvent.payload;
      const mapped = this.mapAgentEvent(payload);
      if (mapped) {
        for (const listener of this.listeners) {
          listener(mapped);
        }
      }
    } else if (serverEvent.type === "model.catalog.updated") {
      for (const listener of this.catalogListeners) {
        listener(serverEvent.payload);
      }
    } else if (serverEvent.type === "skills.updated") {
      for (const listener of this.skillCatalogListeners) {
        listener(serverEvent.payload);
      }
    } else if (serverEvent.type === "mcp.updated") {
      const snapshot = Value.Parse(McpSnapshotSchema, serverEvent.payload);
      for (const listener of this.mcpSnapshotListeners) listener(snapshot);
    } else if (serverEvent.type === "scheduled.updated") {
      const snapshot = Value.Parse(
        ScheduledTasksResponseSchema,
        serverEvent.payload,
      );
      for (const listener of this.scheduledTaskListeners) listener(snapshot);
    } else if (serverEvent.type === "scheduled.execution.updated") {
      const execution = Value.Parse(
        ScheduledExecutionSchema,
        serverEvent.payload,
      );
      for (const listener of this.scheduledExecutionListeners)
        listener(execution);
    }
  }

  private mapSessionRecord(payload: SessionSummary): AgentSessionRecord {
    return {
      id: String(payload.id),
      title: String(payload.title ?? "Session"),
      prompt: "",
      folderPath: String(payload.cwd ?? ""),
      status: "recent",
      executionState:
        payload.executionState ?? (payload.isStreaming ? "running" : "idle"),
      attentionState: payload.attentionState ?? "none",
      ...(payload.activeTurnId ? { activeTurnId: payload.activeTurnId } : {}),
      ...(payload.attentionTurnId
        ? { attentionTurnId: payload.attentionTurnId }
        : {}),
    };
  }

  private mapAgentEvent(payload: ProtocolAgentEvent): AgentEvent | null {
    const { type, sessionId, turnId, eventId } = payload;
    const messageId = "messageId" in payload ? payload.messageId : undefined;
    switch (type) {
      case "message_update": {
        const inner = payload.assistantMessageEvent;
        if (inner?.type === "thinking_delta") {
          return {
            type: "thinking_delta",
            sessionId,
            turnId,
            messageId,
            eventId,
            delta: inner.delta,
          };
        }
        return {
          type: "text_delta",
          sessionId,
          turnId,
          messageId,
          eventId,
          delta: inner?.delta ?? "",
        };
      }
      case "assistant_message_end": {
        if (payload.errorMessage) {
          return {
            type: "agent_error",
            sessionId,
            turnId,
            messageId,
            eventId,
            code: "MODEL_ERROR",
            message: payload.errorMessage,
          };
        }
        return {
          type: "assistant_final",
          sessionId,
          turnId,
          messageId,
          eventId,
          content: payload.content ?? "",
        };
      }
      case "tool_execution_start":
        return {
          type: "tool_start",
          sessionId,
          turnId,
          messageId,
          eventId,
          toolCallId: payload.toolCallId ?? "",
          toolName: payload.toolName ?? "",
          arguments: payload.arguments,
        };
      case "tool_execution_update":
        return {
          type: "tool_update",
          sessionId,
          turnId,
          messageId,
          eventId,
          toolCallId: payload.toolCallId ?? "",
          toolName: payload.toolName ?? "",
          arguments: payload.arguments,
          output: payload.partialResult ?? "",
        };
      case "tool_execution_end":
        return {
          type: "tool_end",
          sessionId,
          turnId,
          messageId,
          eventId,
          toolCallId: payload.toolCallId ?? "",
          toolName: payload.toolName ?? "",
          arguments: payload.arguments,
          output: payload.result ?? "",
          isError: Boolean(payload.isError),
        };
      case "agent_start":
        return { type: "agent_start", sessionId, turnId, eventId };
      case "agent_end":
        return { type: "agent_end", sessionId, turnId, eventId };
      case "agent_error":
        return {
          type: "agent_error",
          sessionId,
          turnId,
          messageId,
          eventId,
          code: payload.code ?? "ERROR",
          message: payload.message ?? "Error occurred",
        };
      case "agent_retry":
        return {
          type: "agent_retry",
          sessionId,
          turnId,
          messageId,
          eventId,
          attempt: payload.attempt ?? 1,
          maxAttempts: payload.maxAttempts ?? 3,
          delayMs: payload.delayMs ?? 2000,
          errorMessage: payload.errorMessage ?? "",
        };
      default:
        return null;
    }
  }

  private async fetchSnapshot(
    resumeFromSequence?: number,
  ): Promise<AppSnapshot | null> {
    if (this.snapshotRequest) return this.snapshotRequest;
    const request = this.loadSnapshot(resumeFromSequence);
    this.snapshotRequest = request.finally(() => {
      this.snapshotRequest = null;
    });
    return this.snapshotRequest;
  }

  private async loadSnapshot(
    resumeFromSequence?: number,
  ): Promise<AppSnapshot | null> {
    try {
      const previousServerInstanceId = this.serverInstanceId;
      const snapshot = Value.Parse(
        AppSnapshotSchema,
        await this.get<AppSnapshot>("/api/snapshot"),
      );
      this.serverInstanceId = snapshot.serverInstanceId;
      this.isSnapshotLoaded = true;
      if (snapshot.mcp) {
        for (const listener of this.mcpSnapshotListeners)
          listener(snapshot.mcp);
      }

      const canResume =
        resumeFromSequence !== undefined &&
        previousServerInstanceId === snapshot.serverInstanceId &&
        resumeFromSequence < snapshot.eventSequence;

      if (canResume) {
        try {
          const replay = await this.get<ProtocolRecentEventsResponse>(
            `/api/events/recent/${resumeFromSequence}`,
          );
          if (
            Value.Check(RecentEventsResponseSchema, replay) &&
            replay.serverInstanceId === snapshot.serverInstanceId &&
            replay.replayable === true
          ) {
            this.lastSequence = resumeFromSequence;
            const eventsBySequence = new Map<number, ServerEvent>();
            for (const event of replay.events) {
              eventsBySequence.set(event.sequence, event);
            }
            for (const event of this.pendingEventBuffer) {
              if (
                event.serverInstanceId === snapshot.serverInstanceId &&
                event.sequence > resumeFromSequence
              ) {
                eventsBySequence.set(event.sequence, event);
              }
            }
            this.pendingEventBuffer = [];
            for (const event of [...eventsBySequence.values()].sort(
              (a, b) => a.sequence - b.sequence,
            )) {
              this.handleServerEvent(event);
            }
            return snapshot;
          }
        } catch {
          // Fall back to the authoritative snapshot if replay is unavailable.
        }
      }

      const snapshotSequence = snapshot.eventSequence;
      this.lastSequence = snapshotSequence;

      // Drain buffer
      const buffer = this.pendingEventBuffer.filter(
        (e) =>
          e.serverInstanceId === this.serverInstanceId &&
          e.sequence > snapshotSequence,
      );
      this.pendingEventBuffer = [];
      for (const event of buffer) {
        this.handleServerEvent(event);
      }
      return snapshot;
    } catch {
      return null;
    }
  }

  async listSessions(): Promise<AgentSessionRecord[]> {
    const data = await this.get<{ items?: SessionSummary[] }>("/api/sessions");
    const items = Array.isArray(data.items) ? data.items : [];
    return items.map((task) => this.mapSessionRecord(task));
  }

  async suggestNewSessionFolder(): Promise<string> {
    try {
      const res = await this.get<ProtocolFolderSuggestion>(
        "/api/folder/suggest",
      );
      const suggestion = Value.Parse(FolderSuggestionSchema, res);
      return suggestion.suggestedFolder;
    } catch {
      return "";
    }
  }

  async saveSession(session: AgentSessionRecord): Promise<void> {
    await this.command({
      type: "session.create",
      sessionId: this.toSessionId(session.id),
      title: session.title || "New session",
      cwd: session.folderPath || "/Users/ckrvxr/Documents/KissWorker",
    });
  }

  async loadSettings(): Promise<AgentSettings> {
    const snapshot =
      await this.get<Pick<AppSnapshot, "settings">>("/api/snapshot");
    return snapshot.settings || {};
  }

  async getStatistics(): Promise<StatisticsResponse> {
    return Value.Parse(
      StatisticsResponseSchema,
      await this.get<StatisticsResponse>("/api/statistics"),
    );
  }

  async saveSettings(settings: AgentSettings): Promise<void> {
    await this.command({
      type: "settings.update",
      settings,
    });
  }

  async getContextSnapshot(): Promise<ContextSnapshot> {
    return Value.Parse(
      ContextSnapshotSchema,
      await this.get<ContextSnapshot>("/api/context"),
    );
  }

  async saveAgentsFile(input: { content: string }): Promise<ContextSnapshot> {
    await this.command({
      type: "context.update-agents",
      content: input.content,
    });
    return this.getContextSnapshot();
  }

  async savePromptModule(input: {
    moduleId: ContextPromptModuleId;
    content: string;
  }): Promise<ContextSnapshot> {
    await this.command({
      type: "context.update-prompt-module",
      moduleId: input.moduleId,
      content: input.content,
    });
    return this.getContextSnapshot();
  }

  async restorePromptModule(
    moduleId: ContextPromptModuleId,
  ): Promise<ContextSnapshot> {
    await this.command({
      type: "context.restore-prompt-module",
      moduleId,
    });
    return this.getContextSnapshot();
  }

  async restoreAllPromptModules(): Promise<ContextSnapshot> {
    await this.command({ type: "context.restore-all-prompt-modules" });
    return this.getContextSnapshot();
  }

  async getEnvironmentIntegrity(): Promise<EnvironmentIntegrityResponse> {
    return Value.Parse(
      EnvironmentIntegrityResponseSchema,
      await this.get<EnvironmentIntegrityResponse>(
        "/api/environment/integrity",
      ),
    );
  }

  async getStorageInfo(): Promise<StorageInfoResponse> {
    return Value.Parse(
      StorageInfoResponseSchema,
      await this.get<StorageInfoResponse>("/api/environment/storage"),
    );
  }

  async getUpdateStatus(): Promise<UpdateStatus> {
    return Value.Parse(
      UpdateStatusSchema,
      await this.get<UpdateStatus>("/api/update/status"),
    );
  }

  async getEnvironmentMaintenance(): Promise<EnvironmentMaintenanceStatus> {
    return Value.Parse(
      EnvironmentMaintenanceStatusSchema,
      await this.get<EnvironmentMaintenanceStatus>(
        "/api/environment/maintenance",
      ),
    );
  }

  async repairEnvironment(): Promise<EnvironmentMaintenanceStatus> {
    return Value.Parse(
      EnvironmentMaintenanceStatusSchema,
      await this.post<EnvironmentMaintenanceStatus>(
        "/api/environment/maintenance/repair",
        {},
      ),
    );
  }

  async getReverseProxyStatus(): Promise<ReverseProxyStatus> {
    return Value.Parse(
      ReverseProxyStatusSchema,
      await this.get<ReverseProxyStatus>("/api/reverse-proxy/status"),
    );
  }

  async getRemoteStatus(): Promise<RemoteStatus> {
    return Value.Parse(
      RemoteStatusSchema,
      await this.get<RemoteStatus>("/api/remote/status"),
    );
  }

  async createRemotePairing(): Promise<RemotePairingResponse> {
    return Value.Parse(
      RemotePairingResponseSchema,
      await this.post<RemotePairingResponse>("/api/remote/pairing", {}),
    );
  }

  async renameRemoteDevice(input: {
    deviceId: string;
    name: string;
  }): Promise<RemoteStatus> {
    return Value.Parse(
      RemoteStatusSchema,
      await this.command({
        type: "remote.device.rename",
        deviceId: this.toRemoteDeviceId(input.deviceId),
        name: input.name,
      }),
    );
  }

  async revokeRemoteDevice(deviceId: string): Promise<RemoteStatus> {
    return Value.Parse(
      RemoteStatusSchema,
      await this.command({
        type: "remote.device.revoke",
        deviceId: this.toRemoteDeviceId(deviceId),
      }),
    );
  }

  async getScheduledTasks(): Promise<ScheduledTasksResponse> {
    return Value.Parse(
      ScheduledTasksResponseSchema,
      await this.get<ScheduledTasksResponse>("/api/scheduled-tasks"),
    );
  }

  async createScheduledTask(input: {
    taskId?: string;
    title: string;
    instruction: string;
    cwd: string;
    schedule: ScheduledTaskSchedule;
  }): Promise<ScheduledTask> {
    const { taskId, ...payload } = input;
    return Value.Parse(
      ScheduledTaskSchema,
      await this.command({
        type: "scheduled-task.create",
        ...payload,
        ...(taskId ? { taskId: this.toScheduledTaskId(taskId) } : {}),
      }),
    );
  }

  async updateScheduledTask(input: {
    taskId: string;
    title: string;
    instruction: string;
    cwd: string;
    schedule: ScheduledTaskSchedule;
  }): Promise<ScheduledTask> {
    const { taskId, ...payload } = input;
    return Value.Parse(
      ScheduledTaskSchema,
      await this.command({
        type: "scheduled-task.update",
        ...payload,
        taskId: this.toScheduledTaskId(taskId),
      }),
    );
  }

  async setScheduledTaskStatus(input: {
    taskId: string;
    status: Extract<ScheduledTaskStatus, "active" | "paused">;
  }): Promise<ScheduledTask> {
    return Value.Parse(
      ScheduledTaskSchema,
      await this.command({
        type: "scheduled-task.set-status",
        taskId: this.toScheduledTaskId(input.taskId),
        status: input.status,
      }),
    );
  }

  async deleteScheduledTask(taskId: string): Promise<void> {
    await this.command({
      type: "scheduled-task.delete",
      taskId: this.toScheduledTaskId(taskId),
    });
  }

  async runScheduledTask(taskId: string): Promise<ScheduledExecution> {
    return Value.Parse(
      ScheduledExecutionSchema,
      await this.command({
        type: "scheduled-task.run-now",
        taskId: this.toScheduledTaskId(taskId),
      }),
    );
  }

  async triggerScheduledTasks(trigger: string): Promise<ScheduledExecution[]> {
    const result = await this.command({
      type: "scheduled-task.trigger",
      trigger,
    });
    if (!Array.isArray(result)) throw new Error("Invalid trigger result");
    return result.map((execution) =>
      Value.Parse(ScheduledExecutionSchema, execution),
    );
  }

  subscribeScheduledTasks(
    listener: (snapshot: ScheduledTasksResponse) => void,
  ): () => void {
    this.scheduledTaskListeners.add(listener);
    return () => this.scheduledTaskListeners.delete(listener);
  }

  subscribeScheduledExecutions(
    listener: (execution: ScheduledExecution) => void,
  ): () => void {
    this.scheduledExecutionListeners.add(listener);
    return () => this.scheduledExecutionListeners.delete(listener);
  }

  async getSkillCatalog(): Promise<SkillCatalog> {
    return Value.Parse(
      SkillCatalogSchema,
      await this.get<SkillCatalog>("/api/skills"),
    );
  }

  async getMcpSnapshot(): Promise<McpSnapshot> {
    return Value.Parse(
      McpSnapshotSchema,
      await this.get<McpSnapshot>("/api/mcp"),
    );
  }

  async replaceMcpServerJson(input: {
    json: string;
    serverName?: string;
  }): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.server.replace-json",
        ...input,
      }),
    );
  }

  async upsertMcpServer(config: McpServerConfig): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({ type: "mcp.server.upsert", config }),
    );
  }

  async removeMcpServer(serverName: string): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.server.remove",
        serverName: this.toMcpServerName(serverName),
      }),
    );
  }

  async setMcpServerEnabled(input: {
    serverName: string;
    enabled: boolean;
  }): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.server.set-enabled",
        serverName: this.toMcpServerName(input.serverName),
        enabled: input.enabled,
      }),
    );
  }

  async reconnectMcpServer(serverName: string): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.server.reconnect",
        serverName: this.toMcpServerName(serverName),
      }),
    );
  }

  async setMcpToolExposure(input: {
    serverName: string;
    toolName: string;
    exposure: McpToolExposure;
  }): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.tool.set-exposure",
        serverName: this.toMcpServerName(input.serverName),
        toolName: input.toolName,
        exposure: input.exposure,
      }),
    );
  }

  async startMcpAuth(
    serverName: string,
  ): Promise<McpSnapshot | McpAuthStartResult> {
    const result = await this.command({
      type: "mcp.auth.start",
      serverName: this.toMcpServerName(serverName),
    });
    if (
      result &&
      typeof result === "object" &&
      "requiresUserAction" in result
    ) {
      return Value.Parse(McpAuthStartResultSchema, result);
    }
    return this.parseMcpResult(result);
  }

  async completeMcpAuth(input: {
    serverName: string;
    input: string;
  }): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.auth.complete",
        serverName: this.toMcpServerName(input.serverName),
        input: input.input,
      }),
    );
  }

  async logoutMcpAuth(serverName: string): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.auth.logout",
        serverName: this.toMcpServerName(serverName),
      }),
    );
  }

  async setMcpBearerToken(input: {
    serverName: string;
    token: string;
  }): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.bearer-token.set",
        serverName: this.toMcpServerName(input.serverName),
        token: input.token,
      }),
    );
  }

  async removeMcpBearerToken(serverName: string): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({
        type: "mcp.bearer-token.remove",
        serverName: this.toMcpServerName(serverName),
      }),
    );
  }

  async respondMcpApproval(input: {
    requestId: string;
    decision: "allow_once" | "allow_for_session" | "deny" | "abstain";
  }): Promise<McpSnapshot> {
    return this.parseMcpResult(
      await this.command({ type: "mcp.approval.respond", ...input }),
    );
  }

  subscribeMcpSnapshot(listener: (snapshot: McpSnapshot) => void): () => void {
    this.mcpSnapshotListeners.add(listener);
    return () => this.mcpSnapshotListeners.delete(listener);
  }

  async setSkillEnabled(input: {
    skillId: string;
    enabled: boolean;
  }): Promise<SkillCatalog> {
    const result = await this.command({
      type: "skill.set-enabled",
      skillId: input.skillId,
      enabled: input.enabled,
    });
    return Value.Parse(SkillCatalogSchema, result);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.command({
      type: "session.delete",
      sessionId: this.toSessionId(sessionId),
    });
  }

  async openSession(input: {
    sessionId: string;
    projectPath: string;
    provider?: string;
    model?: string;
    thinkingLevel?: ThinkingLevel;
  }): Promise<AgentSession> {
    const res = await this.command({
      type: "session.open",
      sessionId: this.toSessionId(input.sessionId),
      cwd: input.projectPath || "/Users/ckrvxr/Documents/KissWorker",
      provider: input.provider,
      model: input.model,
      thinkingLevel: input.thinkingLevel,
    });

    const snapshot =
      (res as ProtocolSessionSnapshot | undefined) ||
      (await this.get<ProtocolSessionSnapshot>(
        `/api/sessions/${input.sessionId}`,
      ));
    const historyMessages: AgentHistoryMessage[] = (
      snapshot.history?.messages || []
    ).map((m, idx: number) => ({
      id: `msg-${idx}`,
      role: m.role,
      content: m.content,
      ...(typeof m.createdAt === "string" && m.createdAt
        ? { createdAt: m.createdAt }
        : {}),
      tools: m.tools || [],
      ...(Array.isArray(m.timeline) ? { timeline: m.timeline } : {}),
      status: m.errorMessage ? "error" : "completed",
      error: m.errorMessage,
    }));

    const history: AgentSessionHistory = {
      messages: historyMessages,
    };

    const executionState =
      snapshot.executionState ?? (snapshot.isStreaming ? "running" : "idle");

    return {
      sessionId: input.sessionId,
      projectPath: snapshot.cwd || input.projectPath,
      state: executionState === "idle" ? "ready" : "running",
      history,
      executionState,
      attentionState: snapshot.attentionState ?? "none",
      ...(snapshot.activeTurnId ? { activeTurnId: snapshot.activeTurnId } : {}),
      ...(snapshot.attentionTurnId
        ? { attentionTurnId: snapshot.attentionTurnId }
        : {}),
      queue: snapshot.queue ?? [],
      ...(snapshot.model ? { selectedModel: snapshot.model } : {}),
      ...(snapshot.thinkingLevel
        ? { thinkingLevel: snapshot.thinkingLevel }
        : {}),
      ...(snapshot.liveTurn ? { liveTurn: snapshot.liveTurn } : {}),
    };
  }

  async prompt(input: {
    sessionId: string;
    message: string;
    turnId?: string;
    mode?: import("@kiss-worker/protocol").SessionPromptMode;
  }): Promise<import("@kiss-worker/protocol").SessionPromptDispatch> {
    const turnId = input.turnId || `turn-${crypto.randomUUID()}`;
    const result = await this.command({
      type: "session.prompt.enqueue",
      sessionId: this.toSessionId(input.sessionId),
      turnId: this.toTurnId(turnId),
      message: input.message,
      ...(input.mode ? { mode: input.mode } : {}),
    });
    const dispatch =
      result && typeof result === "object" && "dispatch" in result
        ? (result as { dispatch?: unknown }).dispatch
        : "direct";
    return Value.Parse(SessionPromptDispatchSchema, dispatch);
  }

  async deleteQueuedPrompt(input: {
    sessionId: string;
    turnId: string;
  }): Promise<void> {
    await this.command({
      type: "session.prompt.delete",
      sessionId: this.toSessionId(input.sessionId),
      turnId: this.toTurnId(input.turnId),
    });
  }

  async setModel(input: {
    sessionId: string;
    provider: string;
    model: string;
  }): Promise<void> {
    await this.command({
      type: "session.runtime.update",
      sessionId: this.toSessionId(input.sessionId),
      provider: input.provider,
      model: input.model,
    });
  }

  async setThinkingLevel(input: {
    sessionId: string;
    level: ThinkingLevel;
  }): Promise<void> {
    await this.command({
      type: "session.runtime.update",
      sessionId: this.toSessionId(input.sessionId),
      thinkingLevel: input.level,
    });
  }

  async abort(input: { sessionId: string }): Promise<void> {
    await this.command({
      type: "session.abort",
      sessionId: this.toSessionId(input.sessionId),
    });
  }

  async close(_input: { sessionId: string }): Promise<void> {
    // No-op
  }

  async markSessionRead(input: {
    sessionId: string;
    turnId?: string;
  }): Promise<void> {
    await this.command({
      type: "session.mark-read",
      sessionId: this.toSessionId(input.sessionId),
      ...(input.turnId ? { turnId: this.toTurnId(input.turnId) } : {}),
    });
  }

  subscribe(listener: (event: AgentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeSessionUpdates(
    listener: (session: AgentSessionRecord) => void,
  ): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  subscribeSessionQueueUpdates(
    listener: (update: AgentSessionQueueUpdate) => void,
  ): () => void {
    this.sessionQueueListeners.add(listener);
    return () => this.sessionQueueListeners.delete(listener);
  }

  subscribeModelCatalog(
    listener: (catalog: AgentModelCatalog) => void,
  ): () => void {
    this.catalogListeners.add(listener);
    return () => this.catalogListeners.delete(listener);
  }

  subscribeSkillCatalog(listener: (catalog: SkillCatalog) => void): () => void {
    this.skillCatalogListeners.add(listener);
    return () => this.skillCatalogListeners.delete(listener);
  }

  async getModelCatalog(providerId?: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.catalog.refresh",
      providerId,
    });
    return this.parseCatalog(res);
  }

  async addBuiltinProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.add_builtin",
      providerId,
    });
    return this.parseCatalog(res);
  }

  async deleteBuiltinProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.delete_builtin",
      providerId,
    });
    return this.parseCatalog(res);
  }

  async setProviderApiKey(input: {
    providerId: string;
    apiKey: string;
  }): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.set_api_key",
      providerId: input.providerId,
      apiKey: input.apiKey,
    });
    return this.parseCatalog(res);
  }

  async getProviderApiKey(providerId: string): Promise<string | undefined> {
    const res = await this.command({
      type: "model.provider.get_api_key",
      providerId,
    });
    return typeof res === "string" ? res : undefined;
  }

  async getProviderApiKeyLength(
    providerId: string,
  ): Promise<number | undefined> {
    const res = await this.command({
      type: "model.provider.get_api_key_length",
      providerId,
    });
    return typeof res === "number" && Number.isInteger(res) && res > 0
      ? res
      : undefined;
  }

  async loginProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.login",
      providerId,
    });
    return this.parseCatalog(res);
  }

  async logoutProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.logout",
      providerId,
    });
    return this.parseCatalog(res);
  }

  async saveCustomProvider(
    input: AgentProviderConfigInput,
  ): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.save_custom",
      config: {
        ...input,
        apiFormat: Value.Parse(ApiFormatSchema, input.apiFormat),
      },
    });
    return this.parseCatalog(res);
  }

  async deleteCustomProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.delete_custom",
      providerId,
    });
    return this.parseCatalog(res);
  }

  async setProviderEnabled(input: {
    providerId: string;
    enabled: boolean;
  }): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.set_enabled",
      providerId: input.providerId,
      enabled: input.enabled,
    });
    return this.parseCatalog(res);
  }

  async setProviderOrder(providerIds: string[]): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.set_order",
      providerIds,
    });
    return this.parseCatalog(res);
  }

  async setModelOrder(input: {
    providerId: string;
    mode: "manual" | "automatic";
    manual: string[];
    automatic: string[];
  }): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.set_model_order",
      providerId: input.providerId,
      mode: input.mode,
      manual: input.manual,
      automatic: input.automatic,
    });
    return this.parseCatalog(res);
  }

  async saveModel(input: AgentModelConfigInput): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.save_model",
      config: {
        providerId: input.providerId,
        id: input.modelId,
        alias: input.alias,
        contextWindow: input.contextWindow,
        maxTokens: input.maxTokens,
        input: input.input,
        reasoning: input.reasoning,
        ...(input.thinkingLevels
          ? { thinkingLevels: input.thinkingLevels }
          : {}),
        ...(input.defaultThinking
          ? { defaultThinking: input.defaultThinking }
          : {}),
        ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
      },
    });
    return this.parseCatalog(res);
  }

  async deleteModel(input: {
    providerId: string;
    modelId: string;
  }): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.delete_model",
      providerId: input.providerId,
      modelId: input.modelId,
    });
    return this.parseCatalog(res);
  }

  async setModelEnabled(input: {
    providerId: string;
    modelId: string;
    enabled: boolean;
  }): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.set_model_enabled",
      providerId: input.providerId,
      modelId: input.modelId,
      enabled: input.enabled,
    });
    return this.parseCatalog(res);
  }

  async pickProjectDirectory(): Promise<string | null> {
    const shell = await resolveNativeShell();
    if (!shell || typeof shell.pickProjectDirectory !== "function") {
      throw new Error("Native project directory picker is unavailable");
    }

    const result = shell.pickProjectDirectory!();
    return (await result) || null;
  }

  async openUserSkillsDirectory(): Promise<void> {
    await this.openSkillDirectory("openUserSkillsDirectory");
  }

  async openApplicationSkillsDirectory(): Promise<void> {
    await this.openSkillDirectory("openApplicationSkillsDirectory");
  }

  private async openSkillDirectory(
    methodName: "openUserSkillsDirectory" | "openApplicationSkillsDirectory",
  ): Promise<void> {
    const shell = await resolveNativeShell();
    const method = shell?.[methodName];
    if (typeof method !== "function") {
      throw new Error("Native skill directory opener is unavailable");
    }
    const result = await method.call(shell);
    if (result === false)
      throw new Error("Native skill directory opener failed");
  }

  private toSessionId(value: string): ProtocolSessionId {
    return Value.Parse(SessionIdSchema, value);
  }

  private toTurnId(value: string): ProtocolTurnId {
    return Value.Parse(TurnIdSchema, value);
  }

  private toRemoteDeviceId(value: string) {
    return Value.Parse(RemoteDeviceIdSchema, value);
  }

  private toScheduledTaskId(value: string) {
    return Value.Parse(ScheduledTaskIdSchema, value);
  }

  private toMcpServerName(value: string) {
    return Value.Parse(McpServerNameSchema, value);
  }

  private async command<C extends OfficialCommand>(
    command: C,
  ): Promise<CommandResult<C> | undefined> {
    const clientCommandId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const envelope = {
      clientCommandId,
      command,
    } satisfies CommandEnvelope;
    const receipt = Value.Parse(
      CommandReceiptSchema,
      await this.post<CommandReceipt>("/api/commands", envelope),
    );
    if (receipt.status === "failed") {
      throw new Error(receipt.error?.message || "Command failed");
    }
    return ("result" in receipt ? receipt.result : undefined) as
      CommandResult<C> | undefined;
  }

  private parseCatalog(value: unknown): AgentModelCatalog {
    const catalog = Value.Parse(AgentModelCatalogSchema, value);
    return catalog;
  }

  private parseMcpResult(value: unknown): McpSnapshot {
    return Value.Parse(McpSnapshotSchema, value);
  }

  private unwrapSuccess<T>(body: unknown): T {
    const response = Value.Parse(ApiSuccessSchema(Type.Unknown()), body);
    return response.data as T;
  }

  private async get<T>(path: string): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.sessionToken) {
      headers.Authorization = `Bearer ${this.sessionToken}`;
    }
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "GET",
      headers,
      credentials: "include",
    });
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      if (Value.Check(ErrorEnvelopeSchema, body)) {
        throw new Error(`${body.error.code}: ${body.error.message}`);
      }
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    return this.unwrapSuccess<T>(body);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (this.sessionToken) {
      headers.Authorization = `Bearer ${this.sessionToken}`;
    }
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify(body),
    });
    const responseBody = await response.json().catch(() => undefined);
    if (!response.ok && response.status !== 202) {
      if (Value.Check(ErrorEnvelopeSchema, responseBody)) {
        throw new Error(
          `${responseBody.error.code}: ${responseBody.error.message}`,
        );
      }
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    return this.unwrapSuccess<T>(responseBody);
  }
}
