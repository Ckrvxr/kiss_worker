import { describe, expect, it } from "vitest";
import { parsePiRpcLine } from "../src/bridge/pi-rpc-events";

describe("Pi RPC event mapping", () => {
  it("maps session headers to a session-ready event", () => {
    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "session",
          id: "pi-session-1",
          cwd: "/Users/me/project",
        }),
        "opening-session",
      ),
    ).toEqual({
      kind: "event",
      event: { type: "session_ready", sessionId: "pi-session-1" },
    });
  });

  it("maps assistant text deltas without exposing the Pi event shape", () => {
    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "message_update",
          assistantMessageEvent: {
            type: "text_delta",
            delta: "hello",
          },
        }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: { type: "text_delta", sessionId: "session-1", delta: "hello" },
    });
  });

  it("preserves an empty text delta as a valid stream event", () => {
    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "message_update",
          assistantMessageEvent: { type: "text_delta", delta: "" },
        }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: { type: "text_delta", sessionId: "session-1", delta: "" },
    });
  });

  it("maps thinking deltas into a stable process event", () => {
    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "message_update",
          assistantMessageEvent: {
            type: "thinking_delta",
            delta: "先检查项目结构",
          },
        }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: {
        type: "thinking_delta",
        sessionId: "session-1",
        delta: "先检查项目结构",
      },
    });
  });

  it("maps tool lifecycle events into stable UI events", () => {
    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "tool_execution_start",
          toolCallId: "call-1",
          toolName: "read",
          args: { path: "src/main.tsx" },
        }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: {
        type: "tool_start",
        sessionId: "session-1",
        toolCallId: "call-1",
        toolName: "read",
      },
    });

    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "tool_execution_update",
          toolCallId: "call-1",
          toolName: "read",
          partialResult: { content: [{ type: "text", text: "line 1" }] },
        }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: {
        type: "tool_update",
        sessionId: "session-1",
        toolCallId: "call-1",
        toolName: "read",
        output: "line 1",
      },
    });

    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "tool_execution_end",
          toolCallId: "call-1",
          toolName: "read",
          result: { content: [{ type: "text", text: "done" }] },
          isError: false,
        }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: {
        type: "tool_end",
        sessionId: "session-1",
        toolCallId: "call-1",
        toolName: "read",
        output: "done",
        isError: false,
      },
    });
  });

  it("maps agent completion and ignores responses", () => {
    expect(
      parsePiRpcLine(
        JSON.stringify({ type: "agent_end", messages: [] }),
        "session-1",
      ),
    ).toEqual({
      kind: "event",
      event: { type: "agent_end", sessionId: "session-1" },
    });

    expect(
      parsePiRpcLine(
        JSON.stringify({
          type: "response",
          command: "prompt",
          success: true,
        }),
        "session-1",
      ),
    ).toEqual({ kind: "ignored", reason: "command_response" });
  });

  it("rejects malformed and unknown lines without throwing", () => {
    expect(parsePiRpcLine("not-json", "session-1")).toEqual({
      kind: "ignored",
      reason: "malformed_json",
    });
    expect(
      parsePiRpcLine(JSON.stringify({ type: "future_event" }), "session-1"),
    ).toEqual({ kind: "ignored", reason: "unknown_event" });
  });
});
