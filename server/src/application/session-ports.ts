import type {
  AgentSettings,
  SessionId,
  SessionPromptDispatch,
  SessionSnapshot,
  SessionPromptMode,
  ThinkingLevel,
  TurnId,
} from "@kiss-worker/protocol";
import type {
  CreateSessionOptions,
  OpenSessionOptions,
} from "./session-service.js";

export interface SessionCommandTarget {
  createSession(options: CreateSessionOptions): Promise<unknown>;
  openSession(options: OpenSessionOptions): Promise<unknown>;
  prompt(
    sessionId: SessionId,
    turnId: TurnId,
    message: string,
    mode?: SessionPromptMode,
  ): Promise<SessionPromptDispatch>;
  deletePrompt(sessionId: SessionId, turnId: TurnId): Promise<void>;
  abort(sessionId: SessionId): Promise<void>;
  markRead(sessionId: SessionId, turnId?: TurnId): Promise<void>;
  deleteSession(sessionId: SessionId): Promise<void>;
  updateRuntime(
    sessionId: SessionId,
    provider?: string,
    model?: string,
    thinkingLevel?: ThinkingLevel,
  ): Promise<void>;
}

export interface SessionSettingsTarget {
  updateBuiltinTools(settings: Readonly<AgentSettings>): void;
  reloadSkills(): Promise<void>;
}

export interface SessionApplicationPort
  extends SessionCommandTarget, SessionSettingsTarget {
  getSessionSnapshot(sessionId: SessionId): Promise<SessionSnapshot>;
  suggestNewSessionFolder(): string;
}
