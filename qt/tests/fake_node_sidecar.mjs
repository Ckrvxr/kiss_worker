import { createInterface } from "node:readline";

let activeSessionId = "";

function write(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

write({ type: "ready" });

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", (line) => {
  if (!line.trim()) return;
  const command = JSON.parse(line);
  const id = command.id ?? "";
  switch (command.type) {
    case "open_session": {
      activeSessionId = command.sessionId;
      const messages =
        activeSessionId === "session-history"
          ? [
              { role: "user", content: "历史问题" },
              {
                role: "assistant",
                content: [
                  { type: "text", text: "历史回答" },
                  { type: "toolCall", id: "call-1", name: "read" },
                ],
                stopReason: "stop",
              },
              {
                role: "toolResult",
                toolCallId: "call-1",
                toolName: "read",
                content: [{ type: "text", text: "历史内容" }],
                isError: false,
              },
              {
                role: "assistant",
                content: [],
                stopReason: "error",
                errorMessage: "历史错误",
              },
            ]
          : [];
      write({
        type: "session_ready",
        sessionId: activeSessionId,
        projectPath: command.projectPath,
        history: { messages },
        model: null,
        thinkingLevel: command.thinkingLevel ?? "off",
      });
      write({ type: "response", scope: "session", id, command: "open_session", success: true });
      break;
    }
    case "close_session":
      activeSessionId = "";
      write({ type: "response", scope: "session", id, command: "close_session", success: true });
      break;
    case "set_model":
      write({ type: "response", scope: "session", id, command: "set_model", success: true });
      break;
    case "set_thinking_level":
      write({ type: "response", scope: "session", id, command: "set_thinking_level", success: true });
      break;
    case "prompt":
      write({ type: "response", scope: "session", id, command: "prompt", success: true });
      write({ type: "agent_start", sessionId: activeSessionId });
      if (command.message === "emit error") {
        write({
          type: "assistant_message_end",
          sessionId: activeSessionId,
          content: "",
          stopReason: "error",
          errorMessage: "fake model error",
        });
      } else {
        write({
          type: "message_update",
          sessionId: activeSessionId,
          assistantMessageEvent: { type: "text_delta", delta: "fake response" },
        });
        write({
          type: "assistant_message_end",
          sessionId: activeSessionId,
          content: "fake response",
          stopReason: "stop",
        });
      }
      write({ type: "agent_end", sessionId: activeSessionId });
      break;
    case "abort":
      write({ type: "response", scope: "session", id, command: "abort", success: true });
      write({ type: "agent_end", sessionId: activeSessionId });
      break;
    default:
      write({ type: "response", scope: "model", id, command: command.type, success: false, error: "unknown command" });
  }
});
