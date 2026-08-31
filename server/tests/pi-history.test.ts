import { describe, expect, it } from "vitest";
import type { SessionId } from "@kiss-worker/protocol";

import {
  createTurnContext,
  serializeAgentEvent,
  serializeHistory,
} from "../src/pi/pi-sdk-adapter.js";

describe("Pi history serialization", () => {
  it("preserves user timestamps and uses the first timestamp for merged assistant segments", () => {
    expect(
      serializeHistory([
        {
          role: "user",
          content: "hello",
          timestamp: 1_756_441_920_000,
        },
        {
          role: "assistant",
          content: [{ type: "text", text: "first" }],
          timestamp: 1_756_441_921_000,
        },
        {
          role: "assistant",
          content: [{ type: "text", text: "second" }],
          timestamp: 1_756_441_922_000,
        },
      ]),
    ).toEqual({
      messages: [
        {
          role: "user",
          content: "hello",
          createdAt: "2025-08-29T04:32:00.000Z",
        },
        {
          role: "assistant",
          content: "first\n\nsecond",
          tools: [],
          createdAt: "2025-08-29T04:32:01.000Z",
        },
      ],
    });
  });

  it("omits invalid or missing timestamps", () => {
    expect(
      serializeHistory([
        { role: "user", content: "missing" },
        { role: "assistant", content: "invalid", timestamp: "not-a-date" },
      ]),
    ).toEqual({
      messages: [
        { role: "user", content: "missing" },
        { role: "assistant", content: "invalid", tools: [] },
      ],
    });
  });

  it("preserves tool arguments and structured result details", () => {
    const history = serializeHistory([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "call-edit",
            name: "edit",
            arguments: { path: "src/app.ts", oldText: "old", newText: "new" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "call-edit",
        toolName: "edit",
        content: [{ type: "text", text: "Successfully replaced 1 block" }],
        details: {
          diff: "-old\n+new",
          patch: "@@ -1 +1 @@",
        },
        isError: false,
      },
    ]);

    const tool =
      history.messages[0]?.role === "assistant"
        ? history.messages[0].tools?.[0]
        : undefined;

    expect(tool).toMatchObject({
      id: "call-edit",
      name: "edit",
      arguments: JSON.stringify({
        path: "src/app.ts",
        oldText: "old",
        newText: "new",
      }),
      isError: false,
    });
    expect(JSON.parse(tool?.output ?? "null")).toEqual({
      content: [{ type: "text", text: "Successfully replaced 1 block" }],
      details: {
        diff: "-old\n+new",
        patch: "@@ -1 +1 @@",
      },
    });
  });

  it("preserves the order of interleaved thinking, tools, and text", () => {
    const history = serializeHistory([
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "先分析" },
          {
            type: "toolCall",
            id: "call-read",
            name: "read",
            arguments: { path: "README.md" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "call-read",
        toolName: "read",
        content: "读取完成",
        isError: false,
      },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "再分析" },
          { type: "text", text: "阶段结果" },
          {
            type: "toolCall",
            id: "call-write",
            name: "write",
            arguments: { path: "README.md" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "call-write",
        toolName: "write",
        content: "写入完成",
        isError: false,
      },
      {
        role: "assistant",
        content: [{ type: "thinking", thinking: "最后思考" }],
      },
      {
        role: "assistant",
        content: [{ type: "text", text: "最终答案" }],
      },
    ]);

    expect(history.messages[0]).toMatchObject({
      timeline: [
        { type: "thinking", content: "先分析" },
        { type: "tool", tool: { id: "call-read", output: "读取完成" } },
        { type: "thinking", content: "再分析" },
        { type: "text", content: "阶段结果" },
        { type: "tool", tool: { id: "call-write", output: "写入完成" } },
        { type: "thinking", content: "最后思考" },
        { type: "text", content: "最终答案" },
      ],
    });
  });

  it("does not keep a transient assistant error after a successful retry", () => {
    const history = serializeHistory([
      {
        role: "assistant",
        content: [],
        errorMessage: "temporary model failure",
        stopReason: "error",
      },
      {
        role: "assistant",
        content: [{ type: "text", text: "Recovered successfully" }],
        stopReason: "stop",
      },
    ]);

    expect(history.messages[0]).toMatchObject({
      content: "Recovered successfully",
      stopReason: "stop",
    });
    expect(history.messages[0]).not.toHaveProperty("errorMessage");
  });

  it("serializes structured live tool events and settles only at agent_settled", () => {
    const sessionId = "session-1" as SessionId;
    const context = createTurnContext(sessionId, "turn-1");
    const start = serializeAgentEvent(
      {
        type: "tool_execution_start",
        toolCallId: "call-bash",
        toolName: "bash",
        args: { command: "ls -la" },
      },
      sessionId,
      context,
    );
    const end = serializeAgentEvent(
      {
        type: "tool_execution_end",
        toolCallId: "call-bash",
        toolName: "bash",
        result: {
          content: [{ type: "text", text: "total 48" }],
          details: { exitCode: 0 },
        },
        isError: false,
      },
      sessionId,
      context,
    );
    const lowLevelEnd = serializeAgentEvent(
      { type: "agent_end" },
      sessionId,
      context,
    );
    const settled = serializeAgentEvent(
      { type: "agent_settled" },
      sessionId,
      context,
    );

    expect(start).toMatchObject({
      type: "tool_execution_start",
      arguments: JSON.stringify({ command: "ls -la" }),
    });
    expect(end).toMatchObject({
      type: "tool_execution_end",
      result: JSON.stringify({
        content: [{ type: "text", text: "total 48" }],
        details: { exitCode: 0 },
      }),
    });
    expect(lowLevelEnd).toBeNull();
    expect(settled).toMatchObject({ type: "agent_end" });
  });

  it("settles an aborted stream as an agent end instead of surfacing its transport error", () => {
    const sessionId = "session-1" as SessionId;
    const context = createTurnContext(sessionId, "turn-aborted");
    (context as typeof context & { aborted: boolean }).aborted = true;

    expect(
      serializeAgentEvent(
        {
          type: "message_end",
          message: {
            role: "assistant",
            content: [{ type: "text", text: "已输出的内容" }],
            stopReason: "error",
            errorMessage:
              "OpenAI Responses stream ended before a terminal response event",
          },
        },
        sessionId,
        context,
      ),
    ).toBeNull();

    expect(
      serializeAgentEvent({ type: "agent_settled" }, sessionId, context),
    ).toMatchObject({ type: "agent_end" });
  });

  it("does not surface a failed model attempt before retry is exhausted", () => {
    const sessionId = "session-1" as SessionId;
    const context = createTurnContext(sessionId, "turn-retry");
    const attemptError = serializeAgentEvent(
      {
        type: "message_end",
        message: {
          role: "assistant",
          content: [],
          stopReason: "error",
          errorMessage: "temporary model failure",
        },
      },
      sessionId,
      context,
    );
    const retry = serializeAgentEvent(
      {
        type: "auto_retry_start",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 10,
        errorMessage: "temporary model failure",
      },
      sessionId,
      context,
    );
    const recovered = serializeAgentEvent(
      {
        type: "message_end",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "recovered" }],
          stopReason: "stop",
        },
      },
      sessionId,
      context,
    );
    const settled = serializeAgentEvent(
      { type: "agent_settled" },
      sessionId,
      context,
    );

    expect(attemptError).toBeNull();
    expect(retry).toMatchObject({ type: "agent_retry" });
    expect(recovered).toMatchObject({
      type: "assistant_message_end",
      content: "recovered",
    });
    expect(settled).toMatchObject({ type: "agent_end" });
  });

  it("surfaces the final retry error only when the agent settles unsuccessfully", () => {
    const sessionId = "session-1" as SessionId;
    const context = createTurnContext(sessionId, "turn-failed");

    expect(
      serializeAgentEvent(
        {
          type: "message_end",
          message: {
            role: "assistant",
            content: [],
            stopReason: "error",
            errorMessage: "temporary model failure",
          },
        },
        sessionId,
        context,
      ),
    ).toBeNull();
    expect(
      serializeAgentEvent(
        {
          type: "auto_retry_end",
          success: false,
          finalError: "retry exhausted",
        },
        sessionId,
        context,
      ),
    ).toBeNull();

    expect(
      serializeAgentEvent({ type: "agent_settled" }, sessionId, context),
    ).toMatchObject({
      type: "agent_error",
      code: "MODEL_RETRY_EXHAUSTED",
      message: "retry exhausted",
    });
  });
});
