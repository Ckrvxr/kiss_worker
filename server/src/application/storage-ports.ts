import type {
  SessionAttentionState,
  SessionExecutionState,
  SessionLiveTurn,
} from "@kiss-worker/protocol";

export interface TaskRecord {
  id: string;
  title: string;
  cwd: string;
  piSessionFile: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskPageQuery {
  cursor?: string;
  pageSize: number;
}

export interface TaskPage {
  items: TaskRecord[];
  nextCursor: string | null;
}

export type SessionRuntimeRecord = {
  sessionId: string;
  executionState: SessionExecutionState;
  attentionState: SessionAttentionState;
  activeTurnId: string | null;
  attentionTurnId?: string | null;
  attentionOccurredAt?: string | null;
  liveTurn: SessionLiveTurn | null;
  updatedAt: string;
};

export interface SessionTaskStore {
  getTask(id: string): TaskRecord | undefined;
  upsertTask(task: TaskRecord): void;
  deleteTask(id: string): boolean;
  listTasks(): TaskRecord[];
  listTaskPage(query: TaskPageQuery): TaskPage;
}

export interface SessionArtifactStore {
  moveToTrash(path: string): Promise<void>;
}

export interface SessionDeletionStore {
  deleteSession(sessionId: string): boolean;
}

export interface SessionRuntimeStore {
  getSessionRuntime(sessionId: string): SessionRuntimeRecord | undefined;
  upsertSessionRuntime(record: SessionRuntimeRecord): void;
  deleteSessionRuntime(sessionId: string): boolean;
  listSessionRuntimes(): SessionRuntimeRecord[];
  markSessionAttentionRead(
    sessionId: string,
    turnId: string | undefined,
    updatedAt: string,
  ): boolean;
}

export type SessionStateStore = SessionRuntimeStore &
  Pick<SessionTaskStore, "getTask">;

export interface SettingsReader {
  getAllSettings(): Record<string, string | boolean>;
}

export interface SettingsStore extends SettingsReader {
  setSetting(key: string, value: unknown, updatedAt: string): void;
}

export interface SkillPreferenceStore {
  getSkillPreferences(): Record<string, boolean>;
  setSkillPreference(
    skillId: string,
    enabled: boolean,
    updatedAt: string,
  ): void;
}
