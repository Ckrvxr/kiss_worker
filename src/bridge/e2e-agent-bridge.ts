import type { AgentBridge, AgentEvent, AgentTask } from "./agent-contract";
import type { RuntimeAgentBridge } from "./agent-bridge";

export function createE2EAgentBridge(): RuntimeAgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  const tasks: AgentTask[] = [];
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    listTasks: async () => [...tasks],
    saveTask: async (task) => {
      const existingIndex = tasks.findIndex((item) => item.id === task.id);
      if (existingIndex >= 0) tasks.splice(existingIndex, 1);
      tasks.unshift(task);
    },
    openProjectSession: async ({ projectPath }) => ({
      sessionId: "e2e-session",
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
