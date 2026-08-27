import type {
  AgentBridge,
  AgentEvent,
  AgentSession,
  AgentSessionHistory,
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
  openProjectSession(projectPath: string): void;
  prompt(
    sessionId: string,
    message: string,
    callback: (accepted: boolean) => void,
  ): void;
  abort(sessionId: string, callback: (accepted: boolean) => void): void;
  close(sessionId: string): void;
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
        resolve: (session: AgentSession) => void;
        reject: (error: Error) => void;
      }
    | undefined;

  constructor(private readonly native: QWebChannelNativeBridge) {
    native.sessionReady.connect((sessionId, projectPath, history) => {
      const pendingOpen = this.pendingOpen;
      if (!pendingOpen) return;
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
      this.pendingOpen?.reject(new Error(`${code}: ${message}`));
      this.pendingOpen = undefined;
      this.emit({ type: "agent_error", sessionId, code, message });
    });
  }

  openProjectSession(input: { projectPath: string }): Promise<AgentSession> {
    if (this.pendingOpen) {
      return Promise.reject(new Error("A project session is already opening"));
    }

    const promise = new Promise<AgentSession>((resolve, reject) => {
      this.pendingOpen = { resolve, reject };
      try {
        this.native.openProjectSession(input.projectPath);
      } catch (error) {
        this.pendingOpen = undefined;
        reject(asError(error));
      }
    });
    return promise;
  }

  prompt(input: { sessionId: string; message: string }): Promise<void> {
    return this.callBoolean((callback) =>
      this.native.prompt(input.sessionId, input.message, callback),
    );
  }

  abort(input: { sessionId: string }): Promise<void> {
    return this.callBoolean((callback) =>
      this.native.abort(input.sessionId, callback),
    );
  }

  async close(input: { sessionId: string }): Promise<void> {
    this.native.close(input.sessionId);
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
    invoke: (callback: (accepted: boolean) => void) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        invoke((accepted) => {
          if (accepted) {
            resolve();
          } else {
            reject(new Error("Agent bridge rejected prompt"));
          }
        });
      } catch (error) {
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
  return createMockAgentBridge();
}

export function createMockAgentBridge(): AgentBridge {
  const sessions = new Map<string, AgentSession>();
  const listeners = new Set<AgentEventListener>();
  let messageSequence = 0;

  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    async openProjectSession(input) {
      const sessionId = `mock-${stableProjectKey(input.projectPath)}`;
      const session = sessions.get(sessionId) ?? {
        sessionId,
        projectPath: input.projectPath,
        state: "ready",
        history: { messages: [] },
      };
      sessions.set(sessionId, session);
      emit({ type: "session_ready", sessionId });
      return session;
    },
    async prompt(input) {
      const session = sessions.get(input.sessionId);
      if (!session) {
        throw new Error("Session is not open");
      }
      const userMessageId = `mock-user-${++messageSequence}`;
      const assistantMessageId = `mock-assistant-${++messageSequence}`;
      session.history?.messages.push({
        id: userMessageId,
        role: "user",
        content: input.message,
        tools: [],
        status: "completed",
      });
      emit({ type: "agent_start", sessionId: input.sessionId });
      emit({
        type: "text_delta",
        sessionId: input.sessionId,
        delta: "mock response",
      });
      emit({ type: "agent_end", sessionId: input.sessionId });
      session.history?.messages.push({
        id: assistantMessageId,
        role: "assistant",
        content: "mock response",
        tools: [],
        status: "completed",
      });
    },
    async abort(input) {
      if (!sessions.has(input.sessionId))
        throw new Error("Session is not open");
      emit({ type: "agent_end", sessionId: input.sessionId });
    },
    async close(input) {
      if (!sessions.has(input.sessionId)) {
        throw new Error("Session is not open");
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function stableProjectKey(projectPath: string): string {
  let hash = 2166136261;
  for (const character of projectPath) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
