import type {
  AgentBridge,
  AgentModelConfigInput,
  AgentEvent,
  AgentModelCatalog,
  AgentProviderConfigInput,
  AgentSettings,
  AgentSession,
  AgentSessionHistory,
  AgentSessionRecord,
} from "./agent-contract";

export type RuntimeAgentBridge = AgentBridge & {
  pickProjectDirectory?: () => Promise<string | null>;
};

export interface QWebChannelSignal<T extends (...args: never[]) => void> {
  connect(listener: T): void;
}

export interface QWebChannelNativeBridge {
  sessionReady: QWebChannelSignal<
    (
      sessionId: string,
      projectPath: string,
      history?: AgentSessionHistory,
    ) => void
  >;
  agentEvent: QWebChannelSignal<(event: AgentEvent) => void>;
  agentError: QWebChannelSignal<
    (sessionId: string, code: string, message: string) => void
  >;
  sessionClosed: QWebChannelSignal<(sessionId: string) => void>;
  modelResponse?: QWebChannelSignal<
    (requestId: string, response: unknown) => void
  >;
  modelAuthEvent?: QWebChannelSignal<
    (requestId: string, event: unknown) => void
  >;
  listSessions(callback: (response: unknown) => void): void;
  suggestNewSessionFolder(callback: (projectPath: string) => void): void;
  saveSession(
    id: string,
    title: string,
    prompt: string,
    folderPath: string,
    callback: (accepted: boolean) => void,
  ): void;
  deleteSession(sessionId: string, callback: (accepted: boolean) => void): void;
  loadSettings?(callback: (response: unknown) => void): void;
  saveSettings?(
    settings: AgentSettings,
    callback: (accepted: boolean) => void,
  ): void;
  openSession(
    projectPath: string,
    sessionId: string,
    provider?: string,
    model?: string,
    thinkingLevel?: string,
  ): void;
  openSessionWithModel?(
    projectPath: string,
    sessionId: string,
    provider: string,
    model: string,
    thinkingLevel: string,
  ): void;
  prompt(
    sessionId: string,
    message: string,
    turnId: string,
    callback: (accepted: boolean) => void,
  ): void;
  abort(sessionId: string, callback: (accepted: boolean) => void): void;
  close(sessionId: string): void;
  setModel?(
    sessionId: string,
    provider: string,
    model: string,
    callback: (accepted: boolean) => void,
  ): void;
  setThinkingLevel?(
    sessionId: string,
    level: string,
    callback: (accepted: boolean) => void,
  ): void;
  getModelCatalog?(requestId: string, providerId?: string): void;
  addBuiltinProvider?(requestId: string, providerId: string): void;
  setProviderApiKey?(
    requestId: string,
    providerId: string,
    apiKey: string,
  ): void;
  loginProvider?(requestId: string, providerId: string): void;
  logoutProvider?(requestId: string, providerId: string): void;
  saveCustomProvider?(
    requestId: string,
    config: AgentProviderConfigInput,
  ): void;
  deleteCustomProvider?(requestId: string, providerId: string): void;
  setProviderEnabled?(
    requestId: string,
    providerId: string,
    enabled: boolean,
  ): void;
  saveModel?(requestId: string, config: AgentModelConfigInput): void;
  setModelEnabled?(
    requestId: string,
    providerId: string,
    modelId: string,
    enabled: boolean,
  ): void;
  pickProjectDirectory?(callback: (projectPath: string) => void): void;
}

type QWebChannelConstructor = new (
  transport: unknown,
  callback: (channel: { objects: Record<string, unknown> }) => void,
) => unknown;

type QWebChannelOptions = {
  native?: QWebChannelNativeBridge;
  transport?: unknown;
  QWebChannel?: QWebChannelConstructor;
  objectName?: string;
};

type AgentEventListener = (event: AgentEvent) => void;

class QWebChannelAgentBridge implements RuntimeAgentBridge {
  private readonly listeners = new Set<AgentEventListener>();
  private pendingOpen:
    | {
        expectedSessionId: string;
        resolve: (session: AgentSession) => void;
        reject: (error: Error) => void;
      }
    | undefined;
  private readonly pendingModelRequests = new Map<
    string,
    {
      resolve: (catalog: AgentModelCatalog) => void;
      reject: (error: Error) => void;
    }
  >();

  constructor(private readonly native: QWebChannelNativeBridge) {
    native.sessionReady.connect((sessionId, projectPath, history) => {
      const pendingOpen = this.pendingOpen;
      if (!pendingOpen || pendingOpen.expectedSessionId !== sessionId) return;
      this.pendingOpen = undefined;
      pendingOpen.resolve({
        sessionId,
        projectPath,
        state: "ready",
        history: history ?? { messages: [] },
      });
    });
    native.agentEvent.connect((event) => this.emit(event));
    native.agentError.connect((sessionId, code, message) => {
      if (
        this.pendingOpen &&
        sessionId &&
        sessionId !== this.pendingOpen.expectedSessionId
      ) {
        return;
      }
      this.pendingOpen?.reject(new Error(`${code}: ${message}`));
      this.pendingOpen = undefined;
      this.emit({ type: "agent_error", sessionId, code, message });
    });
    native.modelResponse?.connect((requestId, response) => {
      const pending = requestId
        ? this.pendingModelRequests.get(requestId)
        : undefined;
      if (!pending && !requestId) {
        const error = new Error(parseModelError(response));
        for (const current of this.pendingModelRequests.values())
          current.reject(error);
        this.pendingModelRequests.clear();
        return;
      }
      if (!pending) return;
      this.pendingModelRequests.delete(requestId);
      try {
        const parsed = parseModelResponse(response);
        pending.resolve(parsed);
      } catch (error) {
        pending.reject(asError(error));
      }
    });
  }

  openSession(input: {
    sessionId: string;
    projectPath: string;
    provider?: string;
    model?: string;
    thinkingLevel?: string;
  }): Promise<AgentSession> {
    if (this.pendingOpen) {
      this.pendingOpen.reject(new Error("Session open superseded"));
      this.pendingOpen = undefined;
    }

    const promise = new Promise<AgentSession>((resolve, reject) => {
      this.pendingOpen = {
        expectedSessionId: input.sessionId,
        resolve,
        reject,
      };
      try {
        const openSessionWithModel = this.native.openSessionWithModel;
        if (input.provider && input.model && openSessionWithModel) {
          openSessionWithModel(
            input.projectPath,
            input.sessionId,
            input.provider,
            input.model,
            input.thinkingLevel ?? "",
          );
        } else {
          this.native.openSession(input.projectPath, input.sessionId);
        }
      } catch (error) {
        this.pendingOpen = undefined;
        reject(asError(error));
      }
    });
    return promise;
  }

  listSessions(): Promise<AgentSessionRecord[]> {
    return new Promise((resolve, reject) => {
      try {
        this.native.listSessions((response) => {
          try {
            resolve(parseSessionListResponse(response));
          } catch (error) {
            reject(asError(error));
          }
        });
      } catch (error) {
        reject(asError(error));
      }
    });
  }

  suggestNewSessionFolder(): Promise<string> {
    return new Promise((resolve, reject) => {
      try {
        this.native.suggestNewSessionFolder((projectPath) =>
          resolve(projectPath),
        );
      } catch (error) {
        reject(asError(error));
      }
    });
  }

  saveSession(session: AgentSessionRecord): Promise<void> {
    return this.callBoolean("saveSession", (callback) =>
      this.native.saveSession(
        session.id,
        session.title,
        session.prompt,
        session.folderPath,
        callback,
      ),
    );
  }

  deleteSession(sessionId: string): Promise<void> {
    return this.callBoolean("deleteSession", (callback) =>
      this.native.deleteSession(sessionId, callback),
    );
  }

  loadSettings(): Promise<AgentSettings> {
    const loadSettings = this.native.loadSettings;
    if (!loadSettings) {
      return Promise.reject(new Error("App settings are unavailable"));
    }
    return new Promise((resolve, reject) => {
      try {
        loadSettings((response) => {
          try {
            resolve(parseSettingsResponse(response));
          } catch (error) {
            reject(asError(error));
          }
        });
      } catch (error) {
        reject(asError(error));
      }
    });
  }

  saveSettings(settings: AgentSettings): Promise<void> {
    const saveSettings = this.native.saveSettings;
    if (!saveSettings) {
      return Promise.reject(new Error("App settings are unavailable"));
    }
    return this.callBoolean("saveSettings", (callback) =>
      saveSettings(settings, callback),
    );
  }

  prompt(input: {
    sessionId: string;
    message: string;
    turnId?: string;
  }): Promise<void> {
    return this.callBoolean("prompt", (callback) =>
      this.native.prompt(
        input.sessionId,
        input.message,
        input.turnId ?? "",
        callback,
      ),
    );
  }

  abort(input: { sessionId: string }): Promise<void> {
    return this.callBoolean("abort", (callback) =>
      this.native.abort(input.sessionId, callback),
    );
  }

  async close(input: { sessionId: string }): Promise<void> {
    this.native.close(input.sessionId);
  }

  setModel(input: { sessionId: string; provider: string; model: string }) {
    if (!this.native.setModel) {
      return Promise.reject(new Error("Model switching is unavailable"));
    }
    return this.callBoolean("setModel", (callback) =>
      this.native.setModel!(
        input.sessionId,
        input.provider,
        input.model,
        callback,
      ),
    );
  }

  setThinkingLevel(input: { sessionId: string; level: string }) {
    if (!this.native.setThinkingLevel) {
      return Promise.reject(
        new Error("Thinking level switching is unavailable"),
      );
    }
    return this.callBoolean("setThinkingLevel", (callback) =>
      this.native.setThinkingLevel!(input.sessionId, input.level, callback),
    );
  }

  getModelCatalog(providerId?: string) {
    if (!this.native.getModelCatalog) {
      return Promise.reject(new Error("Pi model catalog is unavailable"));
    }
    return this.callModelRequest("getModelCatalog", (requestId) =>
      providerId === undefined
        ? this.native.getModelCatalog!(requestId)
        : this.native.getModelCatalog!(requestId, providerId),
    );
  }

  addBuiltinProvider(providerId: string) {
    if (!this.native.addBuiltinProvider) {
      return Promise.reject(new Error("Pi provider presets are unavailable"));
    }
    return this.callModelRequest("addBuiltinProvider", (requestId) =>
      this.native.addBuiltinProvider!(requestId, providerId),
    );
  }

  setProviderApiKey(input: { providerId: string; apiKey: string }) {
    if (!this.native.setProviderApiKey) {
      return Promise.reject(new Error("Pi API key access is unavailable"));
    }
    return this.callModelRequest("setProviderApiKey", (requestId) =>
      this.native.setProviderApiKey!(requestId, input.providerId, input.apiKey),
    );
  }

  loginProvider(providerId: string) {
    if (!this.native.loginProvider) {
      return Promise.reject(new Error("Pi OAuth is unavailable"));
    }
    return this.callModelRequest("loginProvider", (requestId) =>
      this.native.loginProvider!(requestId, providerId),
    );
  }

  logoutProvider(providerId: string) {
    if (!this.native.logoutProvider) {
      return Promise.reject(new Error("Pi credential access is unavailable"));
    }
    return this.callModelRequest("logoutProvider", (requestId) =>
      this.native.logoutProvider!(requestId, providerId),
    );
  }

  saveCustomProvider(input: AgentProviderConfigInput) {
    if (!this.native.saveCustomProvider) {
      return Promise.reject(
        new Error("Pi custom provider access is unavailable"),
      );
    }
    return this.callModelRequest("saveCustomProvider", (requestId) =>
      this.native.saveCustomProvider!(requestId, input),
    );
  }

  deleteCustomProvider(providerId: string) {
    if (!this.native.deleteCustomProvider) {
      return Promise.reject(
        new Error("Pi custom provider access is unavailable"),
      );
    }
    return this.callModelRequest("deleteCustomProvider", (requestId) =>
      this.native.deleteCustomProvider!(requestId, providerId),
    );
  }

  setProviderEnabled(input: { providerId: string; enabled: boolean }) {
    if (!this.native.setProviderEnabled) {
      return Promise.reject(new Error("Pi provider settings are unavailable"));
    }
    return this.callModelRequest("setProviderEnabled", (requestId) =>
      this.native.setProviderEnabled!(
        requestId,
        input.providerId,
        input.enabled,
      ),
    );
  }

  saveModel(input: AgentModelConfigInput) {
    if (!this.native.saveModel) {
      return Promise.reject(new Error("Pi model settings are unavailable"));
    }
    return this.callModelRequest("saveModel", (requestId) =>
      this.native.saveModel!(requestId, input),
    );
  }

  setModelEnabled(input: {
    providerId: string;
    modelId: string;
    enabled: boolean;
  }) {
    if (!this.native.setModelEnabled) {
      return Promise.reject(new Error("Pi model settings are unavailable"));
    }
    return this.callModelRequest("setModelEnabled", (requestId) =>
      this.native.setModelEnabled!(
        requestId,
        input.providerId,
        input.modelId,
        input.enabled,
      ),
    );
  }

  pickProjectDirectory(): Promise<string | null> {
    const pickProjectDirectory = this.native.pickProjectDirectory;
    if (!pickProjectDirectory) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      try {
        pickProjectDirectory((projectPath) => resolve(projectPath || null));
      } catch (error) {
        reject(asError(error));
      }
    });
  }

  subscribe(listener: AgentEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private callBoolean(
    operation: string,
    invoke: (callback: (accepted: boolean) => void) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        invoke((accepted) => {
          if (accepted) {
            resolve();
          } else {
            reject(new Error(`Agent bridge rejected ${operation}`));
          }
        });
      } catch (error) {
        reject(asError(error));
      }
    });
  }

  private callModelRequest(
    operation: string,
    invoke: (requestId: string) => void,
  ): Promise<AgentModelCatalog> {
    if (!this.native.modelResponse) {
      return Promise.reject(new Error("Pi model access is unavailable"));
    }
    const requestId = `model-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve, reject) => {
      this.pendingModelRequests.set(requestId, { resolve, reject });
      try {
        invoke(requestId);
        if (!this.native.getModelCatalog && operation === "getModelCatalog") {
          throw new Error("Pi model catalog is unavailable");
        }
      } catch (error) {
        this.pendingModelRequests.delete(requestId);
        reject(asError(error));
      }
    });
  }

  private emit(event: AgentEvent) {
    for (const listener of this.listeners) listener(event);
  }
}

export async function createQWebChannelAgentBridge(
  options: QWebChannelOptions = {},
): Promise<RuntimeAgentBridge> {
  if (options.native) return new QWebChannelAgentBridge(options.native);
  if (typeof window === "undefined") {
    throw new Error("QWebChannel is only available in a browser host");
  }

  const hostWindow = window as typeof window & {
    qt?: { webChannelTransport?: unknown };
    QWebChannel?: QWebChannelConstructor;
  };
  const transport = options.transport ?? hostWindow.qt?.webChannelTransport;
  const QWebChannel = options.QWebChannel ?? hostWindow.QWebChannel;
  if (!transport || !QWebChannel) {
    throw new Error("QWebChannel transport is unavailable");
  }

  const objectName = options.objectName ?? "agentBridge";
  return new Promise((resolve, reject) => {
    try {
      new QWebChannel(transport, (channel) => {
        const native = channel.objects[objectName] as
          QWebChannelNativeBridge | undefined;
        if (!native) {
          reject(
            new Error(`QWebChannel object '${objectName}' is unavailable`),
          );
          return;
        }
        resolve(new QWebChannelAgentBridge(native));
      });
    } catch (error) {
      reject(asError(error));
    }
  });
}

export async function createRuntimeAgentBridge(): Promise<RuntimeAgentBridge> {
  if (typeof window !== "undefined") {
    const hostWindow = window as typeof window & {
      qt?: { webChannelTransport?: unknown };
      QWebChannel?: QWebChannelConstructor;
    };
    if (hostWindow.qt?.webChannelTransport && hostWindow.QWebChannel) {
      return createQWebChannelAgentBridge();
    }
  }
  throw new Error(
    "Kiss Worker requires the native Qt host; the mock bridge is disabled",
  );
}

function parseSessionListResponse(value: unknown): AgentSessionRecord[] {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid persisted session data");
  }
  const response = value as Record<string, unknown>;
  if (response.ok !== true) {
    const message =
      typeof response.error === "string" && response.error.trim()
        ? response.error
        : "Unable to load persisted sessions";
    throw new Error(message);
  }
  if (!Array.isArray(response.sessions)) {
    throw new Error("Invalid persisted session data");
  }

  return response.sessions.map((session) => {
    if (!session || typeof session !== "object") {
      throw new Error("Invalid persisted session data");
    }
    const candidate = session as Record<string, unknown>;
    if (
      typeof candidate.id !== "string" ||
      !candidate.id.trim() ||
      typeof candidate.title !== "string" ||
      !candidate.title.trim() ||
      typeof candidate.prompt !== "string" ||
      !candidate.prompt.trim() ||
      typeof candidate.folderPath !== "string" ||
      !candidate.folderPath.startsWith("/") ||
      candidate.status !== "recent"
    ) {
      throw new Error("Invalid persisted session data");
    }
    return {
      id: candidate.id,
      title: candidate.title,
      prompt: candidate.prompt,
      folderPath: candidate.folderPath,
      status: "recent",
    };
  });
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function parseModelResponse(value: unknown): AgentModelCatalog {
  if (!value || typeof value !== "object") throw new Error("Pi 返回了无效响应");
  const response = value as Record<string, unknown>;
  if (response.success !== true) throw new Error(parseModelError(value));
  const data = response.data;
  if (!data || typeof data !== "object")
    throw new Error("Pi 返回了无效模型目录");
  const candidate = data as Record<string, unknown>;
  if (
    !Array.isArray(candidate.providers) ||
    !Array.isArray(candidate.providerPresets) ||
    !Array.isArray(candidate.models) ||
    !Array.isArray(candidate.availableModels)
  ) {
    throw new Error("Pi 返回了无效模型目录");
  }
  return candidate as unknown as AgentModelCatalog;
}

function parseSettingsResponse(value: unknown): AgentSettings {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid persisted app settings");
  }
  const response = value as Record<string, unknown>;
  if (response.ok !== true) {
    const message =
      typeof response.error === "string" && response.error.trim()
        ? response.error
        : "Unable to load app settings";
    throw new Error(message);
  }
  if (
    !response.settings ||
    typeof response.settings !== "object" ||
    Array.isArray(response.settings)
  ) {
    throw new Error("Invalid persisted app settings");
  }
  const settings: AgentSettings = {};
  for (const [key, setting] of Object.entries(response.settings)) {
    if (typeof setting !== "string" && typeof setting !== "boolean") {
      throw new Error("Invalid persisted app settings");
    }
    settings[key] = setting;
  }
  return settings;
}

function parseModelError(value: unknown): string {
  if (value && typeof value === "object") {
    const error = (value as Record<string, unknown>).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return "Pi 模型操作失败";
}
