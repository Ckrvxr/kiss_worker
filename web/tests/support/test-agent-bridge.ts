import { vi } from "vitest";
import type {
  AgentSettings,
  AgentBridge,
  AgentEvent,
  AgentSessionHistory,
  AgentSessionRecord,
} from "../../src/bridge/agent-contract";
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
): AgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  const sessions = [...(options.sessions ?? [])];
  let settings = { ...(options.settings ?? {}) };
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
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
    loadSettings: vi.fn(async () => ({ ...settings })),
    saveSettings: vi.fn(async (nextSettings: AgentSettings) => {
      settings = { ...nextSettings };
    }),
    openSession: vi.fn(async ({ projectPath, sessionId }) => ({
      sessionId,
      projectPath,
      state: "ready" as const,
      history: options.history ?? { messages: [] },
    })),
    prompt: vi.fn(async ({ sessionId }) => {
      emit({ type: "agent_start", sessionId });
      if (options.response) {
        emit({
          type: "text_delta",
          sessionId,
          delta: options.response,
        });
      }
      if (options.completePrompt !== false) {
        emit({ type: "agent_end", sessionId });
      }
    }),
    abort: vi.fn(async ({ sessionId }) => {
      emit({ type: "agent_end", sessionId });
    }),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
