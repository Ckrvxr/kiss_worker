export type AgentSessionState = "ready" | "running" | "stopped" | "error";

export type AgentHistoryTool = {
  id: string;
  name: string;
  output: string;
  isError: boolean;
};

export type AgentHistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools: AgentHistoryTool[];
  status: "completed" | "error";
  error?: string;
};

export type AgentSessionHistory = {
  messages: AgentHistoryMessage[];
};

export type AgentSession = {
  sessionId: string;
  projectPath: string;
  state: AgentSessionState;
  history?: AgentSessionHistory;
};

export type AgentSessionRecord = {
  id: string;
  title: string;
  prompt: string;
  folderPath: string;
  status: "recent";
};

export type AgentEvent =
  | { type: "session_ready"; sessionId: string }
  | { type: "agent_start"; sessionId: string }
  | { type: "text_delta"; sessionId: string; delta: string }
  | { type: "thinking_delta"; sessionId: string; delta: string }
  | {
      type: "tool_start";
      sessionId: string;
      toolCallId: string;
      toolName: string;
    }
  | {
      type: "tool_update";
      sessionId: string;
      toolCallId: string;
      toolName: string;
      output: string;
    }
  | {
      type: "tool_end";
      sessionId: string;
      toolCallId: string;
      toolName: string;
      output: string;
      isError: boolean;
    }
  | { type: "agent_end"; sessionId: string }
  | {
      type: "agent_error";
      sessionId: string;
      code: string;
      message: string;
    };

export interface AgentBridge {
  listSessions(): Promise<AgentSessionRecord[]>;
  suggestNewSessionFolder(): Promise<string>;
  saveSession(session: AgentSessionRecord): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  openSession(input: {
    sessionId: string;
    projectPath: string;
  }): Promise<AgentSession>;
  prompt(input: { sessionId: string; message: string }): Promise<void>;
  abort(input: { sessionId: string }): Promise<void>;
  close(input: { sessionId: string }): Promise<void>;
  subscribe(listener: (event: AgentEvent) => void): () => void;
}
