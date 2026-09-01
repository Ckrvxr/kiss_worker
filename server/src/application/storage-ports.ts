import type {
  SessionAttentionState,
  SessionExecutionState,
  SessionLiveTurn,
  SessionPromptMode,
  SessionPromptQueueItem,
  ScheduledExecution,
  ScheduledExecutionStatus,
  ScheduledTask,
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

export type SessionPromptQueueInput = {
  sessionId: string;
  turnId: string;
  message: string;
  mode: SessionPromptMode;
  createdAt: string;
  updatedAt: string;
};

export interface SessionPromptQueueStore {
  enqueueSessionPrompt(input: SessionPromptQueueInput): SessionPromptQueueItem;
  listSessionPromptQueue(sessionId: string): SessionPromptQueueItem[];
  claimNextSessionPrompt(
    sessionId: string,
    updatedAt?: string,
  ): SessionPromptQueueItem | undefined;
  markSessionPromptCompleted(
    sessionId: string,
    turnId: string,
    updatedAt: string,
  ): boolean;
  markSessionPromptFailed(
    sessionId: string,
    turnId: string,
    errorMessage: string,
    updatedAt: string,
  ): boolean;
  markSessionPromptInterrupted(
    sessionId: string,
    turnId: string,
    updatedAt: string,
  ): boolean;
  deleteQueuedSessionPrompt(sessionId: string, turnId: string): boolean;
  recoverSessionPromptQueue(updatedAt: string): string[];
}

export type SessionStateStore = SessionRuntimeStore &
  Pick<SessionTaskStore, "getTask">;

export interface SettingsReader {
  getAllSettings(): Record<string, string | boolean>;
}

export const CONTEXT_SYSTEM_PROMPT_SETTING_KEY = "context.system-prompt";
export const CONTEXT_PROMPT_IDENTITY_SETTING_KEY = "context.prompt.identity";
export const CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY =
  "context.prompt.documentation";
export const CONTEXT_PROMPT_APPEND_SETTING_KEY = "context.prompt.append";

export interface SettingsStore extends SettingsReader {
  setSetting(key: string, value: unknown, updatedAt: string): void;
}

export interface ContextSettingsStore {
  getSetting(key: string): unknown;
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

export interface ScheduledTaskStore {
  getScheduledTask(id: string): ScheduledTask | undefined;
  listScheduledTasks(): ScheduledTask[];
  upsertScheduledTask(task: ScheduledTask): void;
  deleteScheduledTask(id: string): boolean;
  claimScheduledTask(
    id: string,
    expectedNextRunAt: string,
    now: string,
    nextRunAt: string | null,
  ): boolean;
  claimTriggeredScheduledTask(id: string, now: string): boolean;
  recoverScheduledExecutions(now: string): number;
  addScheduledExecution(execution: ScheduledExecution): void;
  finishScheduledExecution(
    id: string,
    status: Exclude<ScheduledExecutionStatus, "running">,
    finishedAt: string,
    error?: string,
    sessionId?: string,
    completeTask?: boolean,
  ): boolean;
  listScheduledExecutions(taskId: string, limit?: number): ScheduledExecution[];
}

export type RemoteDeviceRecord = {
  id: string;
  name: string;
  platform: string;
  tokenHash: string;
  sessionExpiresAt: string;
  createdAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
};

export type RemotePairingRecord = {
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
  revokedAt: string | null;
};

export interface RemoteDeviceStore {
  listRemoteDevices(): RemoteDeviceRecord[];
  getRemoteDevice(id: string): RemoteDeviceRecord | undefined;
  getRemoteDeviceByTokenHash(tokenHash: string): RemoteDeviceRecord | undefined;
  upsertRemoteDevice(device: RemoteDeviceRecord): void;
  touchRemoteDevice(id: string, lastSeenAt: string): boolean;
  revokeRemoteDevice(id: string, revokedAt: string): boolean;
  createRemotePairing(pairing: RemotePairingRecord): void;
  consumeRemotePairing(tokenHash: string, now: string): boolean;
}
