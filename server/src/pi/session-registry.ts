import type {
  SessionHistory,
  SessionId,
  SessionSelectedModel,
  ThinkingLevel,
} from "@kiss-worker/protocol";

export interface ManagedSession<Event> {
  readonly sessionId: string;
  readonly sessionFile: string | undefined;
  bindExtensions(bindings: Record<string, never>): Promise<void>;
  reloadSkills(): Promise<void>;
  mcpAuthenticate?(serverName: string): Promise<{
    ok: boolean;
    message?: string;
    authorizationUrl?: string;
  }>;
  mcpAuthenticateComplete?(
    serverName: string,
    input: string,
  ): Promise<{
    ok: boolean;
    message?: string;
  }>;
  mcpLogout?(serverName: string): Promise<void>;
  setBuiltinTools(toolNames: readonly string[]): void;
  subscribe(listener: (event: Event) => void): () => void;
  prompt?(message: string, turnId?: string): Promise<void>;
  abort?(): Promise<void>;
  setModel?(provider: string, modelId: string): Promise<void>;
  setThinkingLevel?(level: ThinkingLevel): Promise<void>;
  getHistory?(): SessionHistory;
  getSelectedModel?(): SessionSelectedModel | null;
  getThinkingLevel?(): ThinkingLevel | null;
}

export interface ManagedRuntime<Event> {
  readonly session: ManagedSession<Event>;
  dispose(): Promise<void>;
}

export type SessionRuntimeSession = Omit<ManagedSession<never>, "subscribe">;

export interface SessionRuntime {
  readonly session: SessionRuntimeSession;
  dispose(): Promise<void>;
}

export interface OpenSessionInput {
  sessionId: SessionId;
  cwd: string;
  sessionFile?: string;
  provider?: string;
  model?: string;
  thinkingLevel?: ThinkingLevel;
}

export interface ManagedRuntimeFactory<Event> {
  create(input: OpenSessionInput): Promise<ManagedRuntime<Event>>;
}

export interface SessionRegistrySnapshot {
  sessionId: SessionId;
  piSessionId: string;
  sessionFile: string | undefined;
}

export interface SessionRegistryPort {
  open(input: OpenSessionInput): Promise<SessionRegistrySnapshot>;
  list(): SessionRegistrySnapshot[];
  updateBuiltinTools(toolNames: readonly string[]): void;
  reloadSkills(): Promise<void>;
  mcpAuthenticate?(serverName: string): Promise<{
    ok: boolean;
    message?: string;
    authorizationUrl?: string;
  }>;
  mcpAuthenticateComplete?(
    serverName: string,
    input: string,
  ): Promise<{
    ok: boolean;
    message?: string;
  }>;
  mcpLogout?(serverName: string): Promise<void>;
  execute<Result>(
    sessionId: SessionId,
    operation: (runtime: SessionRuntime) => Result | Promise<Result>,
  ): Promise<Result>;
  inspect<Result>(
    sessionId: SessionId,
    operation: (runtime: SessionRuntime) => Result | Promise<Result>,
  ): Promise<Result>;
  interrupt<Result>(
    sessionId: SessionId,
    operation: (runtime: SessionRuntime) => Result | Promise<Result>,
  ): Promise<Result>;
  close(sessionId: SessionId): Promise<void>;
  dispose(): Promise<void>;
}

interface RegistryEntry<Event> {
  runtime: ManagedRuntime<Event>;
  boundSession: ManagedSession<Event>;
  unsubscribe: () => void;
  tail: Promise<void>;
}

export class SessionRegistry<Event> implements SessionRegistryPort {
  readonly #entries = new Map<SessionId, RegistryEntry<Event>>();
  readonly #opening = new Set<SessionId>();
  readonly #factory: ManagedRuntimeFactory<Event>;
  readonly #onEvent: (sessionId: SessionId, event: Event) => void;
  #disposed = false;

  constructor(
    factory: ManagedRuntimeFactory<Event>,
    onEvent: (sessionId: SessionId, event: Event) => void,
  ) {
    this.#factory = factory;
    this.#onEvent = onEvent;
  }

  async open(input: OpenSessionInput): Promise<SessionRegistrySnapshot> {
    this.#assertActive();
    const existing = this.#entries.get(input.sessionId);
    if (existing) {
      return this.#snapshot(input.sessionId, existing.runtime.session);
    }
    if (this.#opening.has(input.sessionId)) {
      throw new Error(`Session is currently opening: ${input.sessionId}`);
    }

    this.#opening.add(input.sessionId);
    let runtime: ManagedRuntime<Event> | undefined;
    try {
      runtime = await this.#factory.create(input);
      const entry = await this.#createEntry(input.sessionId, runtime);
      this.#entries.set(input.sessionId, entry);
      return this.#snapshot(input.sessionId, runtime.session);
    } catch (error) {
      await runtime?.dispose();
      throw error;
    } finally {
      this.#opening.delete(input.sessionId);
    }
  }

  list(): SessionRegistrySnapshot[] {
    return [...this.#entries].map(([sessionId, entry]) =>
      this.#snapshot(sessionId, entry.runtime.session),
    );
  }

  updateBuiltinTools(toolNames: readonly string[]): void {
    this.#assertActive();
    for (const entry of this.#entries.values()) {
      entry.runtime.session.setBuiltinTools(toolNames);
    }
  }

  reloadSkills(): Promise<void> {
    this.#assertActive();
    const sessionIds = [...this.#entries.keys()];
    return Promise.all(
      sessionIds.map((sessionId) =>
        this.execute(sessionId, (runtime) => runtime.session.reloadSkills()),
      ),
    ).then(() => undefined);
  }

  mcpAuthenticate(serverName: string): Promise<{
    ok: boolean;
    message?: string;
    authorizationUrl?: string;
  }> {
    this.#assertActive();
    const entry = this.#entries.values().next().value as
      RegistryEntry<Event> | undefined;
    if (!entry?.runtime.session.mcpAuthenticate) {
      return Promise.resolve({
        ok: false,
        message: "MCP runtime is not available",
      });
    }
    return entry.runtime.session.mcpAuthenticate(serverName);
  }

  mcpLogout(serverName: string): Promise<void> {
    this.#assertActive();
    const entry = this.#entries.values().next().value as
      RegistryEntry<Event> | undefined;
    if (!entry?.runtime.session.mcpLogout) {
      return Promise.reject(new Error("MCP runtime is not available"));
    }
    return entry.runtime.session.mcpLogout(serverName);
  }

  mcpAuthenticateComplete(
    serverName: string,
    input: string,
  ): Promise<{ ok: boolean; message?: string }> {
    this.#assertActive();
    const entry = this.#entries.values().next().value as
      RegistryEntry<Event> | undefined;
    if (!entry?.runtime.session.mcpAuthenticateComplete) {
      return Promise.resolve({
        ok: false,
        message: "MCP runtime is not available",
      });
    }
    return entry.runtime.session.mcpAuthenticateComplete(serverName, input);
  }

  execute<Result>(
    sessionId: SessionId,
    operation: (runtime: SessionRuntime) => Result | Promise<Result>,
  ): Promise<Result> {
    this.#assertActive();
    const entry = this.#entries.get(sessionId);
    if (entry === undefined)
      throw new Error(`Session is not open: ${sessionId}`);

    const execution = entry.tail.then(async () => {
      try {
        return await operation(entry.runtime);
      } finally {
        await this.#rebindIfReplaced(sessionId, entry);
      }
    });
    entry.tail = execution.then(
      () => undefined,
      () => undefined,
    );
    return execution;
  }

  inspect<Result>(
    sessionId: SessionId,
    operation: (runtime: SessionRuntime) => Result | Promise<Result>,
  ): Promise<Result> {
    this.#assertActive();
    const entry = this.#entries.get(sessionId);
    if (entry === undefined)
      throw new Error(`Session is not open: ${sessionId}`);
    return Promise.resolve(operation(entry.runtime));
  }

  interrupt<Result>(
    sessionId: SessionId,
    operation: (runtime: SessionRuntime) => Result | Promise<Result>,
  ): Promise<Result> {
    this.#assertActive();
    const entry = this.#entries.get(sessionId);
    if (entry === undefined)
      throw new Error(`Session is not open: ${sessionId}`);
    return Promise.resolve(operation(entry.runtime));
  }

  async close(sessionId: SessionId): Promise<void> {
    const entry = this.#entries.get(sessionId);
    if (entry === undefined) return;
    this.#entries.delete(sessionId);
    await entry.tail;
    entry.unsubscribe();
    await entry.runtime.dispose();
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    const sessionIds = [...this.#entries.keys()];
    await Promise.all(sessionIds.map((sessionId) => this.close(sessionId)));
  }

  async #createEntry(
    sessionId: SessionId,
    runtime: ManagedRuntime<Event>,
  ): Promise<RegistryEntry<Event>> {
    const session = runtime.session;
    await session.bindExtensions({});
    return {
      runtime,
      boundSession: session,
      unsubscribe: session.subscribe((event) =>
        this.#onEvent(sessionId, event),
      ),
      tail: Promise.resolve(),
    };
  }

  async #rebindIfReplaced(
    sessionId: SessionId,
    entry: RegistryEntry<Event>,
  ): Promise<void> {
    const current = entry.runtime.session;
    if (current === entry.boundSession) return;

    entry.unsubscribe();
    await current.bindExtensions({});
    entry.boundSession = current;
    entry.unsubscribe = current.subscribe((event) =>
      this.#onEvent(sessionId, event),
    );
  }

  #snapshot(
    sessionId: SessionId,
    session: ManagedSession<Event>,
  ): SessionRegistrySnapshot {
    return {
      sessionId,
      piSessionId: session.sessionId,
      sessionFile: session.sessionFile,
    };
  }

  #assertActive(): void {
    if (this.#disposed) throw new Error("Session registry is disposed");
  }
}
