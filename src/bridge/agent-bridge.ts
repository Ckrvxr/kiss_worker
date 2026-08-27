import type {
  AgentBridge,
  AgentEvent,
  AgentSession,
  AgentSessionHistory,
  AgentTask,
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
  listTasks(callback: (response: unknown) => void): void;
  saveTask(
    id: string,
    title: string,
    prompt: string,
    folderPath: string,
    callback: (accepted: boolean) => void,
  ): void;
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

  listTasks(): Promise<AgentTask[]> {
    return new Promise((resolve, reject) => {
      try {
        this.native.listTasks((response) => {
          try {
            resolve(parseTaskListResponse(response));
          } catch (error) {
            reject(asError(error));
          }
        });
      } catch (error) {
        reject(asError(error));
      }
    });
  }

  saveTask(task: AgentTask): Promise<void> {
    return this.callBoolean("saveTask", (callback) =>
      this.native.saveTask(
        task.id,
        task.title,
        task.prompt,
        task.folderPath,
        callback,
      ),
    );
  }

  prompt(input: { sessionId: string; message: string }): Promise<void> {
    return this.callBoolean("prompt", (callback) =>
      this.native.prompt(input.sessionId, input.message, callback),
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

function parseTaskListResponse(value: unknown): AgentTask[] {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid persisted task data");
  }
  const response = value as Record<string, unknown>;
  if (response.ok !== true) {
    const message =
      typeof response.error === "string" && response.error.trim()
        ? response.error
        : "Unable to load persisted tasks";
    throw new Error(message);
  }
  if (!Array.isArray(response.tasks)) {
    throw new Error("Invalid persisted task data");
  }

  return response.tasks.map((task) => {
    if (!task || typeof task !== "object") {
      throw new Error("Invalid persisted task data");
    }
    const candidate = task as Record<string, unknown>;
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
      throw new Error("Invalid persisted task data");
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
