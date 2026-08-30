import { describe, expect, it } from "vitest";
import {
  appendLiveTurn,
  completeExecution,
  createConversationFromHistory,
  createLiveConversation,
  createConversationStreamState,
  failExecution,
  reduceConversationEvent,
  toggleExecutionProcess,
  type ExecutionProcess,
} from "../src/ui/features/conversation/conversation-state";

const streamLabels = {
  thinking: "Pi 思考",
  stepRunning: "正在运行",
  summary: (status: "running" | "completed" | "error", count: number) =>
    `${status}:${count}`,
};

describe("conversation state", () => {
  it("starts a live assistant response with an empty execution process", () => {
    const messages = createLiveConversation("Polish the home experience");
    const assistantMessage = messages.find(({ role }) => role === "assistant");

    expect(messages[0]).toMatchObject({
      role: "user",
      content: "Polish the home experience",
    });
    expect(messages[0]?.createdAt).toEqual(expect.any(String));
    expect(messages[1]?.createdAt).toBeUndefined();
    expect(assistantMessage?.execution).toMatchObject({
      status: "running",
      isExpanded: true,
    });
    expect(assistantMessage?.execution?.steps).toHaveLength(0);
  });

  it("timestamps the assistant when the live response starts", () => {
    const [user, assistant] = createLiveConversation("检查项目", "turn-one");
    const state = reduceConversationEvent(
      createConversationStreamState([user, assistant]),
      {
        type: "agent_start",
        sessionId: "session-1",
        turnId: "turn-1",
      },
      streamLabels,
    );

    expect(state.messages[0]?.createdAt).toEqual(expect.any(String));
    expect(state.messages[1]?.createdAt).toEqual(expect.any(String));
  });

  it("collapses the execution process when the response completes", () => {
    const runningProcess: ExecutionProcess = {
      status: "running",
      isExpanded: true,
      steps: [],
      summary: "正在执行 0 个步骤",
    };

    expect(completeExecution(runningProcess)).toMatchObject({
      status: "completed",
      isExpanded: false,
    });
  });

  it("allows a completed execution process to be opened and closed manually", () => {
    const completedProcess: ExecutionProcess = {
      status: "completed",
      isExpanded: false,
      steps: [],
      summary: "已完成 · 0 个步骤",
    };

    const expanded = toggleExecutionProcess(completedProcess);

    expect(expanded.isExpanded).toBe(true);
    expect(toggleExecutionProcess(expanded).isExpanded).toBe(false);
  });

  it("turns persisted Pi messages into displayable conversation messages", () => {
    expect(
      createConversationFromHistory({
        messages: [
          {
            id: "user-1",
            role: "user",
            content: "先检查项目",
            createdAt: "2026-08-29T03:32:00.000Z",
            tools: [],
            status: "completed",
          },
          {
            id: "assistant-1",
            role: "assistant",
            content: "我检查好了。",
            createdAt: "2026-08-29T03:33:00.000Z",
            tools: [
              {
                id: "tool-1",
                name: "read",
                arguments: JSON.stringify({ path: "package.json" }),
                output: "package.json",
                isError: false,
              },
            ],
            status: "completed",
          },
        ],
      }),
    ).toEqual([
      {
        id: "history-user-1",
        role: "user",
        content: "先检查项目",
        createdAt: "2026-08-29T03:32:00.000Z",
      },
      {
        id: "history-assistant-1",
        role: "assistant",
        content: "我检查好了。",
        createdAt: "2026-08-29T03:33:00.000Z",
        execution: {
          status: "completed",
          isExpanded: false,
          summary: "已完成 · 1 个步骤",
          steps: [
            {
              id: "tool-1",
              kind: "tool",
              label: "read",
              arguments: JSON.stringify({ path: "package.json" }),
              detail: "package.json",
            },
          ],
        },
      },
    ]);
  });

  it("keeps persisted assistant errors visible", () => {
    const [message] = createConversationFromHistory({
      messages: [
        {
          id: "assistant-error",
          role: "assistant",
          content: "",
          tools: [],
          status: "error",
          error: "模型请求失败",
        },
      ],
    });

    expect(message).toMatchObject({
      role: "assistant",
      content: "",
      error: "模型请求失败",
      execution: {
        status: "error",
        summary: "执行失败 · 0 个步骤",
      },
    });
  });

  it("marks a failed execution separately from a completed execution", () => {
    const process: ExecutionProcess = {
      status: "running",
      isExpanded: true,
      steps: [],
      summary: "正在执行 · 0 个步骤",
    };

    expect(failExecution(process)).toMatchObject({
      status: "error",
      isExpanded: false,
      summary: "执行失败 · 0 个步骤",
    });
  });

  it("merges streaming events by message identity and ignores duplicate event ids", () => {
    let state = createConversationStreamState(
      createLiveConversation("检查项目", "turn-one"),
    );

    state = reduceConversationEvent(
      state,
      {
        type: "agent_start",
        sessionId: "session-1",
        eventId: "event-start",
        turnId: "turn-1",
      },
      streamLabels,
    );
    const messageId = "turn-one-assistant";
    const delta = {
      type: "text_delta" as const,
      sessionId: "session-1",
      eventId: "event-text",
      turnId: "turn-1",
      messageId,
      delta: "第一段",
    };
    state = reduceConversationEvent(state, delta, streamLabels);
    state = reduceConversationEvent(state, delta, streamLabels);

    expect(
      state.messages.find((message) => message.id === messageId),
    ).toMatchObject({
      content: "第一段",
      turnId: "turn-1",
    });
  });

  it("does not let a settled old turn mutate the next turn", () => {
    let state = createConversationStreamState(
      createLiveConversation("第一轮", "turn-one"),
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_start",
        sessionId: "session-1",
        eventId: "turn-1-start",
        turnId: "turn-1",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_end",
        sessionId: "session-1",
        eventId: "turn-1-end",
        turnId: "turn-1",
      },
      streamLabels,
    );
    state = appendLiveTurn(state, "第二轮", "turn-two");
    state = reduceConversationEvent(
      state,
      {
        type: "agent_start",
        sessionId: "session-1",
        eventId: "turn-2-start",
        turnId: "turn-2",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "text_delta",
        sessionId: "session-1",
        eventId: "late-old-text",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        delta: "不应该出现",
      },
      streamLabels,
    );

    expect(
      state.messages.find((message) => message.id === "turn-one-assistant")
        ?.content,
    ).toBe("");
    expect(state.status).toBe("running");
    expect(state.activeTurnId).toBe("turn-2");
  });

  it("upserts tool updates that arrive without a start event", () => {
    let state = createConversationStreamState(
      createLiveConversation("运行命令", "turn-one"),
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_start",
        sessionId: "session-1",
        eventId: "turn-1-start",
        turnId: "turn-1",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "tool_update",
        sessionId: "session-1",
        eventId: "tool-update",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        toolCallId: "tool-1",
        toolName: "bash",
        output: "第一帧",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "tool_end",
        sessionId: "session-1",
        eventId: "tool-end",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        toolCallId: "tool-1",
        toolName: "bash",
        output: "完成",
        isError: false,
      },
      streamLabels,
    );

    expect(
      state.messages.find((message) => message.id === "turn-one-assistant")
        ?.execution?.steps,
    ).toEqual([
      {
        id: "tool-1",
        kind: "tool",
        label: "bash",
        detail: "完成",
      },
    ]);
  });

  it("keeps an errored turn errored when a late normal close arrives", () => {
    let state = createConversationStreamState(
      createLiveConversation("请求失败", "turn-one", "turn-1"),
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_error",
        sessionId: "session-1",
        eventId: "turn-1-error",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        code: "PI_AGENT_ERROR",
        message: "模型请求失败",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_end",
        sessionId: "session-1",
        eventId: "turn-1-late-end",
        turnId: "turn-1",
      },
      streamLabels,
    );

    expect(state.status).toBe("error");
    expect(state.messages[1]).toMatchObject({
      error: "模型请求失败",
      execution: { status: "error" },
    });
  });

  it("reopens a turn when an automatic retry follows an intermediate error", () => {
    let state = createConversationStreamState(
      createLiveConversation("重试请求", "turn-one", "turn-1"),
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_error",
        sessionId: "session-1",
        eventId: "turn-1-error",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        code: "MODEL_ERROR",
        message: "临时失败",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_retry",
        sessionId: "session-1",
        eventId: "turn-1-retry",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 10,
        errorMessage: "临时失败",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "assistant_final",
        sessionId: "session-1",
        eventId: "turn-1-recovered",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        content: "重试成功",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_end",
        sessionId: "session-1",
        eventId: "turn-1-end",
        turnId: "turn-1",
      },
      streamLabels,
    );

    expect(state.status).toBe("completed");
    expect(state.messages[1]).toMatchObject({
      content: "重试成功",
      error: undefined,
      execution: { status: "completed" },
    });
  });

  it("keeps a successful empty tool result distinct from a tool failure", () => {
    let state = createConversationStreamState(
      createLiveConversation("运行命令", "turn-one", "turn-1"),
    );
    state = reduceConversationEvent(
      state,
      {
        type: "tool_end",
        sessionId: "session-1",
        eventId: "tool-empty-end",
        turnId: "turn-1",
        messageId: "turn-one-assistant",
        toolCallId: "tool-1",
        toolName: "bash",
        output: "",
        isError: false,
      },
      streamLabels,
    );

    expect(state.messages[1]?.execution?.steps).toEqual([
      {
        id: "tool-1",
        kind: "tool",
        label: "bash",
        detail: "",
      },
    ]);
  });

  it("renders one assistant response when one turn emits multiple final snapshots", () => {
    let state = createConversationStreamState(
      createLiveConversation("分段回答", "turn-one"),
    );
    state = reduceConversationEvent(
      state,
      {
        type: "agent_start",
        sessionId: "session-1",
        eventId: "turn-1-start",
        turnId: "turn-1",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "assistant_final",
        sessionId: "session-1",
        eventId: "segment-1-end",
        turnId: "turn-1",
        messageId: "segment-1",
        content: "先做检查。",
      },
      streamLabels,
    );
    state = reduceConversationEvent(
      state,
      {
        type: "assistant_final",
        sessionId: "session-1",
        eventId: "segment-2-end",
        turnId: "turn-1",
        messageId: "segment-2",
        content: "检查完成。",
      },
      streamLabels,
    );

    expect(
      state.messages.filter((message) => message.role === "assistant"),
    ).toEqual([
      expect.objectContaining({
        id: "turn-one-assistant",
        content: "先做检查。检查完成。",
        turnId: "turn-1",
      }),
    ]);
  });
});
