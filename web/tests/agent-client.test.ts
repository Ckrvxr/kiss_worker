import { describe, expect, it } from "vitest";
import type {
  AgentClient,
  AgentEvent,
  AgentSession,
  AgentSessionRecord,
} from "../src/client/agent-contract";

describe("AgentClient contract", () => {
  it("keeps the UI-facing session contract independent from Pi internals", () => {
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
    const sessionRecord: AgentSessionRecord = {
      id: "session-1",
      title: "Inspect project",
      prompt: "Inspect project",
      folderPath: "/Users/me/project",
      status: "recent",
    };
    const bridge: AgentClient = {
      listSessions: async () => [sessionRecord],
      suggestNewSessionFolder: async () => "/Users/ckrvxr/Documents/KissWorker",
      saveSession: async () => undefined,
      deleteSession: async () => undefined,
      openSession: async () => session,
      prompt: async () => undefined,
      deleteQueuedPrompt: async () => undefined,
      abort: async () => undefined,
      close: async () => undefined,
      subscribe: () => () => undefined,
    };

    expect(session.state).toBe("ready");
    expect(event.type).toBe("text_delta");
    expect(bridge).toBeDefined();
  });
});
