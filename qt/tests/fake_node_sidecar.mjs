import { createInterface } from "node:readline";

let activeSessionId = "";
let activeTurnId = "";
let eventSequence = 0;

function write(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

write({ type: "ready" });

function streamEvent(type, fields = {}) {
  return {
    type,
    sessionId: activeSessionId,
    eventId: `${activeTurnId}:event-${++eventSequence}`,
    turnId: activeTurnId,
    ...fields,
  };
}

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
              {
                role: "user",
                content: "历史问题",
                createdAt: "2026-08-29T15:18:00.000Z",
              },
              {
                role: "assistant",
                content: [
                  { type: "text", text: "历史回答" },
                  { type: "toolCall", id: "call-1", name: "read" },
                ],
                stopReason: "stop",
                createdAt: "2026-08-29T15:19:00.000Z",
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
      activeTurnId = command.turnId ?? `fake-turn-${id}`;
      write({ type: "response", scope: "session", id, command: "prompt", success: true });
      write(streamEvent("agent_start"));
      if (command.message === "emit error") {
        write(streamEvent("assistant_message_end", {
          messageId: `${activeTurnId}-assistant-0`,
          content: "",
          stopReason: "error",
          errorMessage: "fake model error",
        }));
      } else {
        write(streamEvent("message_update", {
          messageId: `${activeTurnId}-assistant-0`,
          assistantMessageEvent: { type: "text_delta", delta: "fake response" },
        }));
        write(streamEvent("tool_execution_start", {
          messageId: `${activeTurnId}-assistant-0`,
          toolCallId: "fake-tool",
          toolName: "edit",
        }));
        write(streamEvent("tool_execution_end", {
          messageId: `${activeTurnId}-assistant-0`,
          toolCallId: "fake-tool",
          toolName: "edit",
          result: {
            content: [{ type: "text", text: "工具结果" }],
            details: { diff: "-旧内容\n+新内容", patch: "完整 patch" },
          },
          isError: false,
        }));
        write(streamEvent("assistant_message_end", {
          messageId: `${activeTurnId}-assistant-0`,
          content: "fake response",
          stopReason: "stop",
        }));
      }
      write(streamEvent("agent_settled"));
      break;
    case "abort":
      write({ type: "response", scope: "session", id, command: "abort", success: true });
      write(streamEvent("agent_end"));
      break;
    default:
      write({ type: "response", scope: "model", id, command: command.type, success: false, error: "unknown command" });
  }
});
