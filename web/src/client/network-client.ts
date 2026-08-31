import type {
  AgentBridge,
  AgentEvent,
  AgentHistoryMessage,
  AgentModelCatalog,
  AgentModelConfigInput,
  AgentProviderConfigInput,
  AgentSession,
  AgentSessionHistory,
  AgentSessionRecord,
  AgentSettings,
  EnvironmentIntegrityResponse,
  SkillCatalog,
  StartupWindowMode,
  ThinkingLevel,
} from "../bridge/agent-contract";

export interface NativeShell {
  bootstrapToken?: string;
  getBootstrapToken?: (
    callback?: (token: string) => void,
  ) => string | Promise<string>;
  pickProjectDirectory?: () => string | null | Promise<string | null>;
  beginWindowMove?: () => void | Promise<void>;
  minimizeWindow?: () => void;
  hideWindow?: () => void;
  quitApp?: () => void;
  applyStartupWindowMode?: (mode: StartupWindowMode) => void | Promise<void>;
  openUserSkillsDirectory?: () => boolean | void | Promise<boolean | void>;
  openApplicationSkillsDirectory?: () =>
    boolean | void | Promise<boolean | void>;
}

declare global {
  interface Window {
    nativeShell?: NativeShell;
    QWebChannel?: any;
    qt?: { webChannelTransport?: any };
  }
}

async function resolveNativeShell(): Promise<NativeShell | undefined> {
  if (typeof window === "undefined") return undefined;
  if (window.nativeShell) return window.nativeShell;

  const hostWindow = window as any;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (hostWindow.nativeShell) return hostWindow.nativeShell;
    if (hostWindow.qt?.webChannelTransport && hostWindow.QWebChannel) {
      const shell = await new Promise<NativeShell | undefined>((resolve) => {
        try {
          new hostWindow.QWebChannel(
            hostWindow.qt.webChannelTransport,
            (channel: any) => {
              if (channel?.objects?.nativeShell) {
                hostWindow.nativeShell = channel.objects.nativeShell;
                resolve(hostWindow.nativeShell);
              } else {
                resolve(undefined);
              }
            },
          );
        } catch {
          resolve(undefined);
        }
      });
      if (shell) return shell;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return undefined;
}

export class NetworkAgentClient implements AgentBridge {
  private readonly listeners = new Set<(event: AgentEvent) => void>();
  private readonly sessionListeners = new Set<
    (session: AgentSessionRecord) => void
  >();
  private readonly baseUrl: string;
  private ws: WebSocket | null = null;
  private serverInstanceId: string = "";
  private sessionToken: string = "";
  private lastSequence: number = 0;
  private pendingEventBuffer: any[] = [];
  private isSnapshotLoaded = false;
  private snapshotRequest: Promise<any> | null = null;
  private reconnectTimer: any = null;

  constructor(baseUrl?: string) {
    if (baseUrl) {
      this.baseUrl = baseUrl.replace(/\/$/, "");
    } else if (typeof window !== "undefined" && window.location) {
      this.baseUrl = window.location.origin;
    } else {
      this.baseUrl = "http://127.0.0.1:4173";
    }
  }

  async initialize(): Promise<void> {
    await this.authenticate();
    this.connectWebSocket();
    await this.fetchSnapshot();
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
            } else if (res && typeof (res as any).then === "function") {
              (res as Promise<string>)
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
        const res = await this.post("/api/auth/bootstrap", { token });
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
    const tokenParam = this.sessionToken
      ? `?token=${encodeURIComponent(this.sessionToken)}`
      : "";
    const wsUrl = `${wsProtocol}://${host}/api/events${tokenParam}`;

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

  private handleServerEvent(event: any): void {
    if (!this.isSnapshotLoaded) {
      this.pendingEventBuffer.push(event);
      return;
    }

    if (
      event.serverInstanceId &&
      this.serverInstanceId &&
      event.serverInstanceId !== this.serverInstanceId
    ) {
      // Server restarted, re-fetch snapshot
      this.serverInstanceId = event.serverInstanceId;
      void this.fetchSnapshot();
      return;
    }

    if (event.sequence && event.sequence <= this.lastSequence) {
      return; // Deduplicate
    }

    if (event.sequence && event.sequence > this.lastSequence + 1) {
      // Sequence gap detected, resync snapshot
      this.pendingEventBuffer.push(event);
      void this.fetchSnapshot(this.lastSequence);
      return;
    }

    if (event.sequence) {
      this.lastSequence = event.sequence;
    }

    this.dispatchServerEvent(event);
  }

  private readonly catalogListeners = new Set<
    (catalog: AgentModelCatalog) => void
  >();
  private readonly skillCatalogListeners = new Set<
    (catalog: SkillCatalog) => void
  >();

  private dispatchServerEvent(serverEvent: any): void {
    if (serverEvent.type === "session.updated" && serverEvent.payload) {
      const session = this.mapSessionRecord(serverEvent.payload);
      for (const listener of this.sessionListeners) listener(session);
    } else if (serverEvent.type === "agent.event" && serverEvent.payload) {
      const payload = serverEvent.payload;
      const mapped = this.mapAgentEvent(payload);
      if (mapped) {
        for (const listener of this.listeners) {
          listener(mapped);
        }
      }
    } else if (
      serverEvent.type === "model.catalog.updated" &&
      serverEvent.payload
    ) {
      for (const listener of this.catalogListeners) {
        listener(serverEvent.payload as AgentModelCatalog);
      }
    } else if (serverEvent.type === "skills.updated" && serverEvent.payload) {
      for (const listener of this.skillCatalogListeners) {
        listener(serverEvent.payload as SkillCatalog);
      }
    }
  }

  private mapSessionRecord(payload: any): AgentSessionRecord {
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

  private mapAgentEvent(payload: any): AgentEvent | null {
    const { type, sessionId, turnId, messageId, eventId } = payload;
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

  private async fetchSnapshot(resumeFromSequence?: number): Promise<any> {
    if (this.snapshotRequest) return this.snapshotRequest;
    const request = this.loadSnapshot(resumeFromSequence);
    this.snapshotRequest = request.finally(() => {
      this.snapshotRequest = null;
    });
    return this.snapshotRequest;
  }

  private async loadSnapshot(resumeFromSequence?: number): Promise<any> {
    try {
      const previousServerInstanceId = this.serverInstanceId;
      const snapshot = await this.get("/api/snapshot");
      this.serverInstanceId = snapshot.serverInstanceId;
      this.isSnapshotLoaded = true;

      const canResume =
        resumeFromSequence !== undefined &&
        previousServerInstanceId === snapshot.serverInstanceId &&
        resumeFromSequence < snapshot.eventSequence;

      if (canResume) {
        try {
          const replay = await this.get(
            `/api/events/recent/${resumeFromSequence}`,
          );
          if (
            replay?.serverInstanceId === snapshot.serverInstanceId &&
            replay?.replayable === true &&
            Array.isArray(replay.events)
          ) {
            this.lastSequence = resumeFromSequence;
            const eventsBySequence = new Map<number, any>();
            for (const event of replay.events) {
              if (typeof event?.sequence === "number") {
                eventsBySequence.set(event.sequence, event);
              }
            }
            for (const event of this.pendingEventBuffer) {
              if (
                event?.serverInstanceId === snapshot.serverInstanceId &&
                typeof event.sequence === "number" &&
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
    const data = await this.get("/api/sessions");
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((task: any) => this.mapSessionRecord(task));
  }

  async suggestNewSessionFolder(): Promise<string> {
    try {
      const res = await this.get("/api/folder/suggest");
      return res.suggestedFolder || "";
    } catch {
      return "";
    }
  }

  async saveSession(session: AgentSessionRecord): Promise<void> {
    await this.command({
      type: "session.create",
      sessionId: session.id,
      title: session.title || "New session",
      cwd: session.folderPath || "/Users/ckrvxr/Documents/KissWorker",
    });
  }

  async loadSettings(): Promise<AgentSettings> {
    const snapshot = await this.get("/api/snapshot");
    return snapshot.settings || {};
  }

  async saveSettings(settings: AgentSettings): Promise<void> {
    await this.command({
      type: "settings.update",
      settings,
    });
  }

  async getEnvironmentIntegrity(): Promise<EnvironmentIntegrityResponse> {
    return (await this.get(
      "/api/environment/integrity",
    )) as EnvironmentIntegrityResponse;
  }

  async getSkillCatalog(): Promise<SkillCatalog> {
    return (await this.get("/api/skills")) as SkillCatalog;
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
    return result as SkillCatalog;
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.command({
      type: "session.delete",
      sessionId,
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
      sessionId: input.sessionId,
      cwd: input.projectPath || "/Users/ckrvxr/Documents/KissWorker",
      provider: input.provider,
      model: input.model,
      thinkingLevel: input.thinkingLevel,
    });

    const snapshot =
      res || (await this.get(`/api/sessions/${input.sessionId}`));
    const historyMessages: AgentHistoryMessage[] = (
      snapshot.history?.messages || []
    ).map((m: any, idx: number) => ({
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
      ...(snapshot.liveTurn ? { liveTurn: snapshot.liveTurn } : {}),
    };
  }

  async prompt(input: {
    sessionId: string;
    message: string;
    turnId?: string;
  }): Promise<void> {
    const turnId = input.turnId || `turn-${crypto.randomUUID()}`;
    await this.command({
      type: "session.prompt.enqueue",
      sessionId: input.sessionId,
      turnId,
      message: input.message,
    });
  }

  async setModel(input: {
    sessionId: string;
    provider: string;
    model: string;
  }): Promise<void> {
    await this.command({
      type: "session.runtime.update",
      sessionId: input.sessionId,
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
      sessionId: input.sessionId,
      thinkingLevel: input.level,
    });
  }

  async abort(input: { sessionId: string }): Promise<void> {
    await this.command({
      type: "session.abort",
      sessionId: input.sessionId,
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
      sessionId: input.sessionId,
      ...(input.turnId ? { turnId: input.turnId } : {}),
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
    return res as AgentModelCatalog;
  }

  async addBuiltinProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.add_builtin",
      providerId,
    });
    return res as AgentModelCatalog;
  }

  async deleteBuiltinProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.delete_builtin",
      providerId,
    });
    return res as AgentModelCatalog;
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
    return res as AgentModelCatalog;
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
    return res as AgentModelCatalog;
  }

  async logoutProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.logout",
      providerId,
    });
    return res as AgentModelCatalog;
  }

  async saveCustomProvider(
    input: AgentProviderConfigInput,
  ): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.save_custom",
      config: input as any,
    });
    return res as AgentModelCatalog;
  }

  async deleteCustomProvider(providerId: string): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.delete_custom",
      providerId,
    });
    return res as AgentModelCatalog;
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
    return res as AgentModelCatalog;
  }

  async setProviderOrder(providerIds: string[]): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.provider.set_order",
      providerIds,
    });
    return res as AgentModelCatalog;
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
    return res as AgentModelCatalog;
  }

  async saveModel(input: AgentModelConfigInput): Promise<AgentModelCatalog> {
    const res = await this.command({
      type: "model.save_model",
      config: input as any,
    });
    return res as AgentModelCatalog;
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
    return res as AgentModelCatalog;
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
    return res as AgentModelCatalog;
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

  private async command(command: any): Promise<any> {
    const clientCommandId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const receipt = await this.post("/api/commands", {
      clientCommandId,
      command,
    });
    if (receipt.state === "failed") {
      throw new Error(receipt.error?.message || "Command failed");
    }
    return receipt.result;
  }

  private async get(path: string): Promise<any> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.sessionToken) {
      headers.Authorization = `Bearer ${this.sessionToken}`;
    }
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "GET",
      headers,
      credentials: "include",
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    return response.json();
  }

  private async post(path: string, body: any): Promise<any> {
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
    if (!response.ok && response.status !== 202) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error?.message || `HTTP ${response.status}`);
    }
    return response.json();
  }
}
