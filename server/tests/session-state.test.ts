import { describe, expect, it } from "vitest";
import type {
  EventId,
  MessageId,
  ServerInstanceId,
  SessionId,
  TurnId,
} from "@kiss-worker/protocol";

import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { SessionStateService } from "../src/application/session-state-service.js";
import { AppDatabase } from "../src/storage/database.js";

function sessionId(value: string): SessionId {
  return value as SessionId;
}

function turnId(value: string): TurnId {
  return value as TurnId;
}

function eventId(value: string): EventId {
  return value as EventId;
}

function messageId(value: string): MessageId {
  return value as MessageId;
}

describe("SessionStateService", () => {
  it("projects streaming text and tool progress into a durable live turn", () => {
    const database = new AppDatabase(":memory:");
    const service = new SessionStateService(
      database,
      new EventBroadcaster("server-state" as ServerInstanceId),
    );
    const id = sessionId("session-live");

    service.startTurn(id, "turn-1", "Read the file");
    service.applyAgentEvent({
      type: "agent_start",
      sessionId: id,
      turnId: turnId("turn-1"),
      eventId: eventId("event-start"),
    });
    service.applyAgentEvent({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-1"),
      messageId: messageId("message-1"),
      eventId: eventId("event-text"),
      assistantMessageEvent: { type: "text_delta", delta: "hello" },
    });
    service.applyAgentEvent({
      type: "tool_execution_start",
      sessionId: id,
      turnId: turnId("turn-1"),
      messageId: messageId("message-1"),
      eventId: eventId("event-tool-start"),
      toolCallId: "tool-1",
      toolName: "read",
      arguments: '{"path":"README.md"}',
    });
    service.applyAgentEvent({
      type: "tool_execution_update",
      sessionId: id,
      turnId: turnId("turn-1"),
      messageId: messageId("message-1"),
      eventId: eventId("event-tool-update"),
      toolCallId: "tool-1",
      toolName: "read",
      partialResult: "partial output",
    });

    expect(database.getSessionRuntime(id)).toMatchObject({
      executionState: "running",
      attentionState: "none",
      activeTurnId: "turn-1",
      liveTurn: {
        turnId: "turn-1",
        prompt: "Read the file",
        status: "running",
        content: "hello",
        tools: [
          {
            id: "tool-1",
            name: "read",
            arguments: '{"path":"README.md"}',
            output: "partial output",
            isError: false,
          },
        ],
      },
    });
    database.close();
  });

  it("persists the ordered thinking, tool, and text timeline", () => {
    const database = new AppDatabase(":memory:");
    const service = new SessionStateService(
      database,
      new EventBroadcaster("server-state" as ServerInstanceId),
    );
    const id = sessionId("session-timeline");
    const emit = (
      event: Parameters<SessionStateService["applyAgentEvent"]>[0],
    ) => service.applyAgentEvent(event);

    service.startTurn(id, "turn-timeline", "交错执行");
    emit({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      eventId: eventId("thinking-1"),
      messageId: messageId("message-1"),
      assistantMessageEvent: { type: "thinking_delta", delta: "先分析" },
    });
    emit({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      eventId: eventId("thinking-2"),
      messageId: messageId("message-1"),
      assistantMessageEvent: { type: "thinking_delta", delta: "项目" },
    });
    emit({
      type: "tool_execution_start",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      messageId: messageId("message-1"),
      eventId: eventId("tool-1-start"),
      toolCallId: "tool-1",
      toolName: "read",
    });
    emit({
      type: "tool_execution_end",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      messageId: messageId("message-1"),
      eventId: eventId("tool-1-end"),
      toolCallId: "tool-1",
      toolName: "read",
      result: "读取完成",
      isError: false,
    });
    emit({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      eventId: eventId("thinking-3"),
      messageId: messageId("message-1"),
      assistantMessageEvent: { type: "thinking_delta", delta: "再分析" },
    });
    emit({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      eventId: eventId("text-1"),
      messageId: messageId("message-1"),
      assistantMessageEvent: { type: "text_delta", delta: "阶段结果" },
    });
    emit({
      type: "tool_execution_start",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      messageId: messageId("message-1"),
      eventId: eventId("tool-2-start"),
      toolCallId: "tool-2",
      toolName: "write",
    });
    emit({
      type: "tool_execution_end",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      messageId: messageId("message-1"),
      eventId: eventId("tool-2-end"),
      toolCallId: "tool-2",
      toolName: "write",
      result: "写入完成",
      isError: false,
    });
    emit({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-timeline"),
      eventId: eventId("thinking-4"),
      messageId: messageId("message-1"),
      assistantMessageEvent: { type: "thinking_delta", delta: "最后思考" },
    });

    expect(database.getSessionRuntime(id)?.liveTurn).toMatchObject({
      content: "阶段结果",
      thinking: "先分析项目再分析最后思考",
      timeline: [
        { type: "thinking", content: "先分析项目" },
        {
          type: "tool",
          tool: {
            id: "tool-1",
            name: "read",
            output: "读取完成",
            isError: false,
          },
        },
        { type: "thinking", content: "再分析" },
        { type: "text", content: "阶段结果" },
        {
          type: "tool",
          tool: {
            id: "tool-2",
            name: "write",
            output: "写入完成",
            isError: false,
          },
        },
        { type: "thinking", content: "最后思考" },
      ],
    });
    database.close();
  });

  it("uses settled success and final error as attention states", () => {
    const database = new AppDatabase(":memory:");
    const service = new SessionStateService(
      database,
      new EventBroadcaster("server-state" as ServerInstanceId),
    );
    const id = sessionId("session-result");

    service.startTurn(id, "turn-success", "Finish");
    service.applyAgentEvent({
      type: "agent_end",
      sessionId: id,
      turnId: turnId("turn-success"),
      eventId: eventId("event-end"),
    });
    expect(database.getSessionRuntime(id)).toMatchObject({
      executionState: "idle",
      attentionState: "completed",
      activeTurnId: null,
    });

    service.applyAgentEvent({
      type: "agent_start",
      sessionId: id,
      turnId: turnId("turn-success"),
      eventId: eventId("late-start"),
    });
    expect(database.getSessionRuntime(id)).toMatchObject({
      executionState: "idle",
      attentionState: "completed",
      activeTurnId: null,
    });

    service.startTurn(id, "turn-error", "Fail");
    service.applyAgentEvent({
      type: "agent_error",
      sessionId: id,
      turnId: turnId("turn-error"),
      eventId: eventId("event-error"),
      code: "MODEL_ERROR",
      message: "No response",
    });
    expect(database.getSessionRuntime(id)).toMatchObject({
      executionState: "idle",
      attentionState: "error",
      liveTurn: { status: "error", error: "No response" },
    });
    database.close();
  });

  it("keeps an abort-time model error as an interrupted turn", () => {
    const database = new AppDatabase(":memory:");
    const service = new SessionStateService(
      database,
      new EventBroadcaster("server-state" as ServerInstanceId),
    );
    const id = sessionId("session-aborted");

    service.startTurn(id, "turn-aborted", "停止这个任务");
    service.beginAbort(id);
    service.applyAgentEvent({
      type: "agent_error",
      sessionId: id,
      turnId: turnId("turn-aborted"),
      eventId: eventId("event-aborted-error"),
      code: "PI_AGENT_ERROR",
      message: "OpenAI Responses stream ended before a terminal response event",
    });

    expect(database.getSessionRuntime(id)).toMatchObject({
      executionState: "idle",
      attentionState: "interrupted",
      activeTurnId: null,
      liveTurn: {
        turnId: "turn-aborted",
        status: "interrupted",
        prompt: "停止这个任务",
      },
    });
    expect(database.getSessionRuntime(id)?.liveTurn).not.toHaveProperty(
      "error",
    );
    database.close();
  });

  it("converts stale activity to unknown without resubmitting the prompt", () => {
    const database = new AppDatabase(":memory:");
    const service = new SessionStateService(
      database,
      new EventBroadcaster("server-state" as ServerInstanceId),
    );
    const id = sessionId("session-recovered");
    service.startTurn(id, "turn-stale", "Do not retry");
    service.applyAgentEvent({
      type: "message_update",
      sessionId: id,
      turnId: turnId("turn-stale"),
      messageId: messageId("message-1"),
      eventId: eventId("event-text"),
      assistantMessageEvent: { type: "text_delta", delta: "saved" },
    });

    service.recoverStaleActivity("2026-08-31T00:00:00.000Z");

    expect(database.getSessionRuntime(id)).toMatchObject({
      executionState: "idle",
      attentionState: "unknown",
      activeTurnId: null,
      liveTurn: {
        status: "unknown",
        content: "saved",
      },
    });
    database.close();
  });
});
