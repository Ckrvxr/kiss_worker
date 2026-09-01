import { describe, expect, it } from "vitest";
import {
  appendLiveTurn,
  completeExecution,
  createConversationFromHistory,
  createLiveConversation,
  createConversationStreamState,
  failExecution,
  reduceConversationEvent,
  interruptActiveTurn,
  toggleExecutionProcess,
  type ExecutionStatus,
  type ExecutionProcess,
} from "../src/ui/features/conversation/conversation-state";

const streamLabels = {
  thinking: "Pi 思考",
  stepRunning: "正在运行",
  summary: (status: ExecutionStatus, count: number) => `${status}:${count}`,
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

  it("restores a partially streamed turn with text, thinking, and tools", () => {
    const messages = createConversationFromHistory(
      { messages: [] },
      {
        turnId: "turn-recovered" as any,
        prompt: "继续执行",
        status: "running",
        content: "已经输出的内容",
        thinking: "正在分析文件",
        tools: [
          {
            id: "tool-recovered",
            name: "read",
            arguments: '{"path":"README.md"}',
            output: "README.md 内容",
            isError: false,
          },
        ],
      },
    );

    expect(messages).toMatchObject([
      { role: "user", content: "继续执行" },
      {
        role: "assistant",
        content: "已经输出的内容",
        execution: {
          status: "running",
          isExpanded: true,
          steps: [
            { kind: "thinking", detail: "正在分析文件" },
            { kind: "tool", label: "read", detail: "README.md 内容" },
          ],
        },
      },
    ]);
  });

  it("restores an interrupted live turn without turning it into an error", () => {
    const [, message] = createConversationFromHistory(
      { messages: [] },
      {
        turnId: "turn-interrupted" as any,
        prompt: "停止这个任务",
        status: "interrupted",
        content: "已经输出的内容",
        thinking: "",
        tools: [],
        error: "OpenAI Responses stream ended before a terminal response event",
      },
    );

    expect(message).toMatchObject({
      role: "assistant",
      content: "已经输出的内容",
      execution: {
        status: "interrupted",
        summary: "已中断 · 0 个步骤",
      },
    });
    expect(message).not.toHaveProperty("error");
  });

  it("ignores a late model error after the user interrupts the active turn", () => {
    let state = createConversationStreamState(
      createLiveConversation("停止这个任务", "turn-interrupted", "turn-1"),
    );

    state = interruptActiveTurn(state);
    state = reduceConversationEvent(
      state,
      {
        type: "agent_error",
        sessionId: "session-1",
        turnId: "turn-1",
        code: "PI_AGENT_ERROR",
        message:
          "OpenAI Responses stream ended before a terminal response event",
      },
      streamLabels,
    );

    expect(state.status).toBe("interrupted");
    expect(state.messages).not.toContainEqual(
      expect.objectContaining({ error: expect.any(String) }),
    );
  });

  it("restores an ordered execution timeline after reopening a session", () => {
    const [message] = createConversationFromHistory({
      messages: [
        {
          id: "assistant-restored",
          role: "assistant",
          content: "阶段结果",
          tools: [],
          status: "completed",
          timeline: [
            { type: "thinking", content: "先分析" },
            {
              type: "tool",
              tool: {
                id: "tool-read",
                name: "read",
                output: "读取完成",
                isError: false,
              },
            },
            { type: "thinking", content: "再分析" },
            { type: "text", content: "阶段一" },
            {
              type: "tool",
              tool: {
                id: "tool-write",
                name: "write",
                output: "写入完成",
                isError: false,
              },
            },
            { type: "thinking", content: "最后确认" },
            { type: "text", content: "最终输出" },
          ],
        },
      ],
    });

    expect(message?.execution?.steps).toMatchObject([
      { kind: "thinking", detail: "先分析" },
      { kind: "tool", label: "read", detail: "读取完成" },
      { kind: "thinking", detail: "再分析" },
      { kind: "tool", label: "write", detail: "写入完成" },
      { kind: "thinking", detail: "最后确认" },
    ]);
    expect(message?.turnItems?.map((item) => item.type)).toEqual([
      "activity",
      "body",
      "activity",
      "final",
    ]);
    expect(message?.turnItems).toMatchObject([
      {
        type: "activity",
        execution: {
          steps: [
            { kind: "thinking", detail: "先分析" },
            { kind: "tool", label: "read", detail: "读取完成" },
            { kind: "thinking", detail: "再分析" },
          ],
        },
      },
      { type: "body", content: "阶段一" },
      {
        type: "activity",
        execution: {
          steps: [
            { kind: "tool", label: "write", detail: "写入完成" },
            { kind: "thinking", detail: "最后确认" },
          ],
        },
      },
      { type: "final", content: "最终输出" },
    ]);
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

  it("keeps an intermediate body before a trailing activity", () => {
    const [message] = createConversationFromHistory({
      messages: [
        {
          id: "assistant-trailing-activity",
          role: "assistant",
          content: "阶段一",
          tools: [],
          status: "completed",
          timeline: [
            { type: "thinking", content: "先分析" },
            {
              type: "tool",
              tool: {
                id: "tool-read-trailing",
                name: "read",
                output: "读取完成",
                isError: false,
              },
            },
            { type: "text", content: "阶段一" },
            { type: "thinking", content: "继续处理" },
          ],
        },
      ],
    });

    expect(message?.turnItems?.map((item) => item.type)).toEqual([
      "activity",
      "body",
      "activity",
    ]);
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
    expect(
      state.messages.find((message) => message.id === "turn-one-assistant")
        ?.execution?.steps[0],
    ).toMatchObject({ status: "running", detail: "第一帧" });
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
        status: "completed",
      },
    ]);
  });

  it("merges only adjacent thinking deltas and preserves tool order", () => {
    let state = createConversationStreamState(
      createLiveConversation("交错执行", "turn-one", "turn-1"),
    );
    const emit = (event: Parameters<typeof reduceConversationEvent>[1]) => {
      state = reduceConversationEvent(state, event, streamLabels);
    };

    emit({
      type: "agent_start",
      sessionId: "session-1",
      turnId: "turn-1",
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      delta: "先分析",
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      delta: "项目",
    });
    emit({
      type: "tool_start",
      sessionId: "session-1",
      turnId: "turn-1",
      toolCallId: "tool-read",
      toolName: "read",
    });
    emit({
      type: "tool_end",
      sessionId: "session-1",
      turnId: "turn-1",
      toolCallId: "tool-read",
      toolName: "read",
      output: "读取完成",
      isError: false,
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      delta: "再分析",
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      delta: "下一步",
    });
    emit({
      type: "text_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      delta: "阶段结果",
    });
    emit({
      type: "tool_start",
      sessionId: "session-1",
      turnId: "turn-1",
      toolCallId: "tool-write",
      toolName: "write",
    });
    emit({
      type: "tool_end",
      sessionId: "session-1",
      turnId: "turn-1",
      toolCallId: "tool-write",
      toolName: "write",
      output: "写入完成",
      isError: false,
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      delta: "最后思考",
    });

    const assistant = state.messages.find(({ role }) => role === "assistant");
    expect(assistant?.content).toBe("阶段结果");
    expect(
      assistant?.execution?.steps.map(({ kind, label, detail }) => ({
        kind,
        label,
        detail,
      })),
    ).toEqual([
      {
        kind: "thinking",
        label: "Pi 思考",
        detail: "先分析项目",
      },
      {
        kind: "tool",
        label: "read",
        detail: "读取完成",
      },
      {
        kind: "thinking",
        label: "Pi 思考",
        detail: "再分析下一步",
      },
      {
        kind: "tool",
        label: "write",
        detail: "写入完成",
      },
      {
        kind: "thinking",
        label: "Pi 思考",
        detail: "最后思考",
      },
    ]);
  });

  it("keeps activity cards and body text as sibling items in one turn", () => {
    let state = createConversationStreamState(
      createLiveConversation("多个正文", "turn-one", "turn-1"),
    );
    const emit = (event: Parameters<typeof reduceConversationEvent>[1]) => {
      state = reduceConversationEvent(state, event, streamLabels);
    };

    emit({ type: "agent_start", sessionId: "session-1", turnId: "turn-1" });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-1",
      delta: "先分析",
    });
    emit({
      type: "tool_end",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-1",
      toolCallId: "tool-1",
      toolName: "read",
      output: "读取完成",
      isError: false,
    });
    emit({
      type: "text_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-1",
      delta: "正文一",
    });
    emit({
      type: "assistant_final",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-1",
      content: "正文一",
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-2",
      delta: "再确认",
    });
    emit({
      type: "tool_end",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-2",
      toolCallId: "tool-2",
      toolName: "write",
      output: "写入完成",
      isError: false,
    });
    emit({
      type: "assistant_final",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-2",
      content: "正文二",
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-3",
      delta: "整理最终结果",
    });
    emit({
      type: "assistant_final",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "segment-3",
      content: "最终输出",
    });
    emit({ type: "agent_end", sessionId: "session-1", turnId: "turn-1" });

    const assistant = state.messages.find(({ role }) => role === "assistant");
    expect(assistant?.turnItems?.map((item) => item.type)).toEqual([
      "activity",
      "body",
      "activity",
      "body",
      "activity",
      "final",
    ]);
    expect(assistant?.turnItems).toMatchObject([
      {
        type: "activity",
        execution: {
          steps: [
            { kind: "thinking", detail: "先分析" },
            { kind: "tool", label: "read", detail: "读取完成" },
          ],
        },
      },
      { type: "body", content: "正文一" },
      {
        type: "activity",
        execution: {
          steps: [
            { kind: "thinking", detail: "再确认" },
            { kind: "tool", label: "write", detail: "写入完成" },
          ],
        },
      },
      { type: "body", content: "正文二" },
      {
        type: "activity",
        execution: {
          steps: [{ kind: "thinking", detail: "整理最终结果" }],
        },
      },
      { type: "final", content: "最终输出" },
    ]);
  });

  it("creates a new body when the same message resumes after an activity", () => {
    let state = createConversationStreamState(
      createLiveConversation("相同消息 ID", "turn-one", "turn-1"),
    );
    const emit = (event: Parameters<typeof reduceConversationEvent>[1]) => {
      state = reduceConversationEvent(state, event, streamLabels);
    };

    emit({ type: "agent_start", sessionId: "session-1", turnId: "turn-1" });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "assistant-segment",
      delta: "先分析",
    });
    emit({
      type: "text_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "assistant-segment",
      delta: "阶段一",
    });
    emit({
      type: "thinking_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "assistant-segment",
      delta: "再确认",
    });
    emit({
      type: "text_delta",
      sessionId: "session-1",
      turnId: "turn-1",
      messageId: "assistant-segment",
      delta: "最终输出",
    });
    emit({ type: "agent_end", sessionId: "session-1", turnId: "turn-1" });

    const assistant = state.messages.find(({ role }) => role === "assistant");
    expect(assistant?.turnItems?.map((item) => item.type)).toEqual([
      "activity",
      "body",
      "activity",
      "final",
    ]);
    expect(assistant?.turnItems?.[1]).toMatchObject({
      type: "body",
      content: "阶段一",
    });
    expect(assistant?.turnItems?.[3]).toMatchObject({
      type: "final",
      content: "最终输出",
    });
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
        status: "completed",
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
