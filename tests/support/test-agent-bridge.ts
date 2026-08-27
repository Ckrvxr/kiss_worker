import { vi } from "vitest";
import type {
  AgentBridge,
  AgentEvent,
  AgentSessionHistory,
  AgentTask,
} from "../../src/bridge/agent-contract";

type TestBridgeOptions = {
  tasks?: AgentTask[];
  history?: AgentSessionHistory;
  response?: string;
  completePrompt?: boolean;
};

export function createExplicitTestBridge(
  options: TestBridgeOptions = {},
): AgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  const tasks = [...(options.tasks ?? [])];
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    listTasks: vi.fn(async () => [...tasks]),
    saveTask: vi.fn(async (task: AgentTask) => {
      const existingIndex = tasks.findIndex(
        (currentTask) => currentTask.id === task.id,
      );
      if (existingIndex >= 0) tasks.splice(existingIndex, 1);
      tasks.unshift(task);
    }),
    openProjectSession: vi.fn(async ({ projectPath }) => ({
      sessionId: "test-session",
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
