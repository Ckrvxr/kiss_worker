import { vi } from "vitest";
import type {
  AgentSettings,
  AgentClient,
  AgentEvent,
  AgentSessionHistory,
  AgentSessionRecord,
  AgentSessionQueueUpdate,
  SessionPromptQueueItem,
} from "../../src/client/agent-contract";
import { DEFAULT_PROJECT_FOLDER } from "../../src/ui/features/home/task-state";

type TestBridgeOptions = {
  settings?: AgentSettings;
  sessions?: AgentSessionRecord[];
  suggestedFolder?: string;
  history?: AgentSessionHistory;
  response?: string;
  completePrompt?: boolean;
};

export function createExplicitTestBridge(
  options: TestBridgeOptions = {},
): AgentClient {
  const listeners = new Set<(event: AgentEvent) => void>();
  const queueListeners = new Set<(update: AgentSessionQueueUpdate) => void>();
  const queueItems = new Map<string, SessionPromptQueueItem[]>();
  const runningSessions = new Set<string>();
  const sessions = [...(options.sessions ?? [])];
  let settings = { ...(options.settings ?? {}) };
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };
  const emitQueue = (sessionId: string, items: SessionPromptQueueItem[]) => {
    queueItems.set(sessionId, items);
    for (const listener of queueListeners) listener({ sessionId, items });
  };

  return {
    listSessions: vi.fn(async () => [...sessions]),
    suggestNewSessionFolder: vi.fn(
      async () =>
        options.suggestedFolder ??
        sessions[0]?.folderPath ??
        DEFAULT_PROJECT_FOLDER,
    ),
    saveSession: vi.fn(async (session: AgentSessionRecord) => {
      const existingIndex = sessions.findIndex(
        (currentSession) => currentSession.id === session.id,
      );
      if (existingIndex >= 0) sessions.splice(existingIndex, 1);
      sessions.unshift(session);
    }),
    deleteSession: vi.fn(async (sessionId: string) => {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index >= 0) sessions.splice(index, 1);
    }),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    loadSettings: vi.fn(async () => ({ ...settings })),
    saveSettings: vi.fn(async (nextSettings: AgentSettings) => {
      settings = { ...nextSettings };
    }),
    openSession: vi.fn(async ({ projectPath, sessionId }) => ({
      sessionId,
      projectPath,
      state: "ready" as const,
      history: options.history ?? { messages: [] },
      queue: queueItems.get(sessionId) ?? [],
    })),
    prompt: vi.fn(async ({ sessionId, message, mode, turnId }) => {
      const currentTurnId = turnId ?? `turn-${crypto.randomUUID()}`;
      if (mode === "queue" && runningSessions.has(sessionId)) {
        const timestamp = new Date().toISOString();
        const queuedItem: SessionPromptQueueItem = {
          sessionId: sessionId as SessionPromptQueueItem["sessionId"],
          turnId: currentTurnId as SessionPromptQueueItem["turnId"],
          message,
          mode: "queue",
          status: "queued",
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        emitQueue(sessionId, [
          ...(queueItems.get(sessionId) ?? []).filter(
            (item) => item.turnId !== queuedItem.turnId,
          ),
          queuedItem,
        ]);
        return "queued";
      }

      runningSessions.add(sessionId);
      emit({ type: "agent_start", sessionId, turnId: currentTurnId });
      if (options.response) {
        emit({
          type: "text_delta",
          sessionId,
          turnId: currentTurnId,
          delta: options.response,
        });
      }
      if (options.completePrompt !== false) {
        emit({ type: "agent_end", sessionId, turnId: currentTurnId });
        runningSessions.delete(sessionId);
      }
      return "direct";
    }),
    abort: vi.fn(async ({ sessionId }) => {
      runningSessions.delete(sessionId);
      emit({ type: "agent_end", sessionId });
    }),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeSessionQueueUpdates(listener) {
      queueListeners.add(listener);
      return () => queueListeners.delete(listener);
    },
  };
}
