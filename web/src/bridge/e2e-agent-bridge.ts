import type {
  AgentBridge,
  AgentEvent,
  AgentSessionRecord,
} from "./agent-contract";
import type { RuntimeAgentBridge } from "./agent-bridge";

export function createE2EAgentBridge(): RuntimeAgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  const sessions: AgentSessionRecord[] = [];
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    listSessions: async () => [...sessions],
    suggestNewSessionFolder: async () => "/tmp/kiss-worker-e2e-project",
    saveSession: async (session) => {
      const existingIndex = sessions.findIndex(
        (item) => item.id === session.id,
      );
      if (existingIndex >= 0) sessions.splice(existingIndex, 1);
      sessions.unshift(session);
    },
    deleteSession: async (sessionId) => {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index >= 0) sessions.splice(index, 1);
    },
    openSession: async ({ projectPath, sessionId }) => ({
      sessionId,
      projectPath,
      state: "ready" as const,
      history: { messages: [] },
    }),
    prompt: async ({ sessionId, message }) => {
      window.setTimeout(() => {
        emit({ type: "agent_start", sessionId });
        emit({
          type: "thinking_delta",
          sessionId,
          delta: "先确认当前项目状态",
        });
        const toolCallId = `e2e-tool-${Date.now()}`;
        emit({
          type: "tool_start",
          sessionId,
          toolCallId,
          toolName: "inspect",
        });
        emit({
          type: "tool_end",
          sessionId,
          toolCallId,
          toolName: "inspect",
          output: "项目状态已读取",
          isError: false,
        });
        window.setTimeout(() => {
          emit({
            type: "text_delta",
            sessionId,
            delta: `Pi 已处理：${message}`,
          });
          emit({ type: "agent_end", sessionId });
        }, 80);
      }, 30);
    },
    abort: async ({ sessionId }) => {
      emit({ type: "agent_end", sessionId });
    },
    close: async () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pickProjectDirectory: async () => {
      return "/tmp/kiss-worker-e2e-project";
    },
  };
}
