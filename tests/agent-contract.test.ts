import { describe, expect, it } from "vitest";
import type {
  AgentBridge,
  AgentEvent,
  AgentSession,
  AgentTask,
} from "../src/bridge/agent-contract";

describe("AgentBridge contract", () => {
  it("keeps the UI-facing session contract independent from Pi RPC", () => {
    const session: AgentSession = {
      sessionId: "session-1",
      projectPath: "/Users/me/project",
      state: "ready",
    };
    const event: AgentEvent = {
      type: "text_delta",
      sessionId: session.sessionId,
      delta: "hello",
    };
    const task: AgentTask = {
      id: "task-1",
      title: "Inspect project",
      prompt: "Inspect project",
      folderPath: "/Users/me/project",
      status: "recent",
    };
    const bridge: AgentBridge = {
      listTasks: async () => [task],
      saveTask: async () => undefined,
      openProjectSession: async () => session,
      prompt: async () => undefined,
      abort: async () => undefined,
      close: async () => undefined,
      subscribe: () => () => undefined,
    };

    expect(session.state).toBe("ready");
    expect(event.type).toBe("text_delta");
    expect(bridge).toBeDefined();
  });
});
