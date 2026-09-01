import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionId, TurnId } from "@kiss-worker/protocol";
import type {
  AgentClient,
  AgentEvent,
  AgentSessionHistory,
  SessionPromptQueueItem,
} from "../src/client/agent-contract";
import { ConversationView } from "../src/ui/features/conversation/ConversationView";

const task = {
  id: "task-live",
  title: "Use the private Pi session",
  prompt: "Use the private Pi session",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

const localTimestamp = (
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
) => new Date(year, month - 1, day, hour, minute).toISOString();

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function createLiveBridge(
  completePrompt = true,
  history: AgentSessionHistory = { messages: [] },
  streamingText?: string,
  errorMessage?: string,
  tool?: {
    name: string;
    arguments?: string;
    output: string;
    isError: boolean;
  },
  thinkingText?: string,
  finalText?: string,
): AgentClient {
  const listeners = new Set<(event: AgentEvent) => void>();
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(
      async () => "/Users/ckrvxr/Documents/KissWorker",
    ),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    openSession: vi.fn(async ({ sessionId }) => ({
      sessionId,
      projectPath: task.folderPath,
      state: "ready" as const,
      history,
    })),
    prompt: vi.fn(async ({ sessionId }) => {
      emit({ type: "agent_start", sessionId });
      if (tool) {
        emit({
          type: "tool_start",
          sessionId,
          toolCallId: "tool-live",
          toolName: tool.name,
          arguments: tool.arguments,
        });
      }
      if (thinkingText) {
        emit({
          type: "thinking_delta",
          sessionId,
          delta: thinkingText,
        });
      }
      if (streamingText) {
        emit({ type: "text_delta", sessionId, delta: streamingText });
      }
      if (tool) {
        emit({
          type: "tool_end",
          sessionId,
          toolCallId: "tool-live",
          toolName: tool.name,
          arguments: tool.arguments,
          output: tool.output,
          isError: tool.isError,
        });
      }
      if (errorMessage) {
        emit({
          type: "agent_error",
          sessionId,
          code: "PI_AGENT_ERROR",
          message: errorMessage,
        });
      }
      if (finalText) {
        emit({ type: "assistant_final", sessionId, content: finalText });
      }
      if (!completePrompt) return;
      emit({
        type: "text_delta",
        sessionId,
        delta: "来自 Pi 的真实响应",
      });
      emit({ type: "agent_end", sessionId });
    }),
    abort: vi.fn(async ({ sessionId }) => {
      emit({
        type: "agent_error",
        sessionId,
        code: "PI_AGENT_ERROR",
        message:
          "OpenAI Responses stream ended before a terminal response event",
      });
      emit({ type: "agent_end", sessionId });
    }),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function createFrameBridge() {
  const listeners = new Set<(event: AgentEvent) => void>();
  let releasePrompt: () => void = () => {};
  let promptStarted: () => void = () => {};
  const promptReady = new Promise<void>((resolve) => {
    promptStarted = resolve;
  });
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };
  const bridge: AgentClient = {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(async () => task.folderPath),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    openSession: vi.fn(async ({ sessionId }) => ({
      sessionId,
      projectPath: task.folderPath,
      state: "ready" as const,
      history: { messages: [] },
    })),
    prompt: vi.fn(async ({ sessionId }) => {
      emit({ type: "agent_start", sessionId });
      promptStarted();
      await new Promise<void>((resolve) => {
        releasePrompt = resolve;
      });
    }),
    abort: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    bridge,
    emit,
    finish: (sessionId: string) => {
      emit({ type: "agent_end", sessionId });
      releasePrompt();
    },
    promptReady,
  };
}

function createSegmentedBridge(): AgentClient {
  const listeners = new Set<(event: AgentEvent) => void>();
  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  return {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(async () => task.folderPath),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    openSession: vi.fn(async ({ sessionId }) => ({
      sessionId,
      projectPath: task.folderPath,
      state: "ready" as const,
      history: { messages: [] },
    })),
    prompt: vi.fn(async ({ sessionId, turnId }) => {
      const currentTurnId = turnId ?? "segmented-turn";
      emit({
        type: "agent_start",
        sessionId,
        eventId: "segmented-start",
        turnId: currentTurnId,
      });
      emit({
        type: "thinking_delta",
        sessionId,
        eventId: "segmented-thinking-1",
        turnId: currentTurnId,
        messageId: "segment-1",
        delta: "先检查",
      });
      emit({
        type: "tool_end",
        sessionId,
        eventId: "segmented-tool-1",
        turnId: currentTurnId,
        messageId: "segment-1",
        toolCallId: "tool-1",
        toolName: "read",
        output:
          '{"content":[{"type":"text","text":"第一份结果"}],"details":{"diff":"完整 diff"}}',
        isError: false,
      });
      emit({
        type: "assistant_final",
        sessionId,
        eventId: "segmented-final-1",
        turnId: currentTurnId,
        messageId: "segment-1",
        content: "阶段一",
      });
      emit({
        type: "thinking_delta",
        sessionId,
        eventId: "segmented-thinking-2",
        turnId: currentTurnId,
        messageId: "segment-2",
        delta: "再确认",
      });
      emit({
        type: "tool_end",
        sessionId,
        eventId: "segmented-tool-2",
        turnId: currentTurnId,
        messageId: "segment-2",
        toolCallId: "tool-2",
        toolName: "write",
        output: "第二份结果",
        isError: false,
      });
      emit({
        type: "assistant_final",
        sessionId,
        eventId: "segmented-final-2",
        turnId: currentTurnId,
        messageId: "segment-2",
        content: "最终回答",
      });
      emit({
        type: "agent_end",
        sessionId,
        eventId: "segmented-end",
        turnId: currentTurnId,
      });
    }),
    abort: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function createQueueBridge(initialQueue: SessionPromptQueueItem[] = []) {
  const eventListeners = new Set<(event: AgentEvent) => void>();
  const queueListeners = new Set<
    (update: { sessionId: string; items: SessionPromptQueueItem[] }) => void
  >();
  const emit = (event: AgentEvent) => {
    for (const listener of eventListeners) listener(event);
  };
  const emitQueue = (items: SessionPromptQueueItem[]) => {
    for (const listener of queueListeners) {
      listener({ sessionId: task.id, items });
    }
  };
  const bridge: AgentClient = {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(async () => task.folderPath),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    openSession: vi.fn(async ({ sessionId }) => ({
      sessionId,
      projectPath: task.folderPath,
      state: "ready" as const,
      history: { messages: [] },
      queue: initialQueue,
    })),
    prompt: vi.fn(async () => undefined),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    subscribeSessionQueueUpdates(listener) {
      queueListeners.add(listener);
      return () => queueListeners.delete(listener);
    },
  };
  return { bridge, emit, emitQueue };
}

describe("ConversationView with AgentClient", () => {
  it("opens the project session and renders Pi response events", async () => {
    const bridge = createLiveBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("来自 Pi 的真实响应")).toBeTruthy();
    });
    expect(bridge.openSession).toHaveBeenCalledWith({
      projectPath: task.folderPath,
      sessionId: task.id,
    });
    expect(bridge.prompt).toHaveBeenCalledWith({
      sessionId: task.id,
      message: task.prompt,
      turnId: expect.any(String),
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("sends follow-up prompts through the same project session", async () => {
    const bridge = createLiveBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);
    await waitFor(() => expect(bridge.prompt).toHaveBeenCalledTimes(1));

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "继续检查一下" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

    await waitFor(() => expect(bridge.prompt).toHaveBeenCalledTimes(2));
    expect(bridge.prompt).toHaveBeenLastCalledWith({
      sessionId: task.id,
      message: "继续检查一下",
      turnId: expect.any(String),
    });
    expect(screen.getByText("继续检查一下")).toBeTruthy();
  });

  it("does not render secondary message metadata", async () => {
    const bridge = createLiveBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);
    await waitFor(() => expect(bridge.prompt).toHaveBeenCalledTimes(1));

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "继续检查一下" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

    await waitFor(() => expect(bridge.prompt).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("刚刚")).toBeNull();
    expect(screen.queryByText("AI 回复")).toBeNull();
  });

  it("lets the user abort a running Pi turn", async () => {
    const bridge = createLiveBridge(false);
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "停止执行" })).toBeTruthy(),
    );
    const stopButton = screen.getByRole("button", { name: "停止执行" });
    expect(stopButton.classList.contains("send-button")).toBe(true);
    expect(stopButton.querySelector('[data-icon="square"]')).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "任务提示" })).toHaveProperty(
      "disabled",
      false,
    );
    await fireEvent.click(stopButton);
    expect(bridge.abort).toHaveBeenCalledWith({ sessionId: task.id });
    expect(bridge.prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows streamed assistant text before the Pi turn finishes", async () => {
    const bridge = createLiveBridge(false, { messages: [] }, "流式片段");
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("流式片段")).toBeTruthy();
    });
  });

  it("renders each streamed frame before the turn finishes", async () => {
    const { bridge, emit, finish, promptReady } = createFrameBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await promptReady;
    emit({ type: "text_delta", sessionId: task.id, delta: "第一帧" });
    await waitFor(() => expect(screen.getByText("第一帧")).toBeTruthy());
    expect(screen.getByRole("button", { name: "停止执行" })).toBeTruthy();

    emit({ type: "text_delta", sessionId: task.id, delta: "第二帧" });
    await waitFor(() => expect(screen.getByText("第一帧第二帧")).toBeTruthy());
    expect(screen.getByRole("button", { name: "停止执行" })).toBeTruthy();

    finish(task.id);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "停止执行" })).toBeNull(),
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the assistant card mounted while streamed frames update", async () => {
    const { bridge, emit, finish, promptReady } = createFrameBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await promptReady;
    emit({ type: "text_delta", sessionId: task.id, delta: "第一帧" });
    await waitFor(() => expect(screen.getByText("第一帧")).toBeTruthy());

    const assistantCard = document.querySelector(
      ".conversation-message--assistant",
    );
    expect(assistantCard).toBeTruthy();

    emit({ type: "text_delta", sessionId: task.id, delta: "第二帧" });
    await waitFor(() => expect(screen.getByText("第一帧第二帧")).toBeTruthy());

    expect(document.querySelector(".conversation-message--assistant")).toBe(
      assistantCard,
    );

    finish(task.id);
  });

  it("does not pull the reader back to the bottom after they scroll up", async () => {
    const { bridge, emit, finish, promptReady } = createFrameBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await promptReady;
    const messageLog = screen.getByRole("log", { name: "对话" });
    Object.defineProperties(messageLog, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1200 },
    });
    messageLog.scrollTop = 120;
    await fireEvent.scroll(messageLog);

    emit({ type: "text_delta", sessionId: task.id, delta: "继续输出" });
    await waitFor(() => expect(screen.getByText("继续输出")).toBeTruthy());
    await Promise.resolve();

    expect(messageLog.scrollTop).toBe(120);
    finish(task.id);
  });

  it("follows content after a frame-batched Markdown update changes its height", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const { bridge, emit, finish, promptReady } = createFrameBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await promptReady;
    const messageLog = screen.getByRole("log", { name: "对话" });
    let scrollHeight = 1_000;
    Object.defineProperties(messageLog, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, get: () => scrollHeight },
    });
    frames.splice(0).forEach((frame) => frame(0));
    messageLog.scrollTop = 600;
    await fireEvent.scroll(messageLog);

    emit({ type: "text_delta", sessionId: task.id, delta: "第一帧" });
    await Promise.resolve();
    emit({ type: "text_delta", sessionId: task.id, delta: "第二帧" });
    await Promise.resolve();
    expect(messageLog.scrollTop).toBe(600);
    expect(frames.length).toBeGreaterThan(0);

    scrollHeight = 1_100;
    frames.splice(0).forEach((frame) => frame(16));
    await waitFor(() => expect(messageLog.scrollTop).toBe(1_100));
    finish(task.id);
  });

  it("renders a final assistant snapshot when no text delta arrived", async () => {
    const bridge = createLiveBridge(
      false,
      { messages: [] },
      undefined,
      undefined,
      undefined,
      undefined,
      "只有最终快照",
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("只有最终快照")).toBeTruthy();
    });
  });

  it("renders one assistant card for multiple message segments in one turn", async () => {
    const bridge = createSegmentedBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("阶段一")).toBeTruthy();
      expect(screen.getByText("最终回答")).toBeTruthy();
    });

    expect(
      document.querySelectorAll(".conversation-message--assistant"),
    ).toHaveLength(1);
    const activityToggles = screen.getAllByRole("button", {
      name: "展开执行过程",
    });
    expect(activityToggles).toHaveLength(2);
    await fireEvent.click(activityToggles[0]);
    const activityCards = document.querySelectorAll(
      ".conversation-activity-card",
    );
    await fireEvent.click(
      within(activityCards[0] as HTMLElement).getAllByRole("button", {
        name: "展开步骤",
      })[1]!,
    );
    await fireEvent.click(activityToggles[1]!);
    await fireEvent.click(
      within(activityCards[1] as HTMLElement).getAllByRole("button", {
        name: "展开步骤",
      })[1]!,
    );
    expect(screen.getByText(/完整 diff/)).toBeTruthy();
    expect(screen.getByText("第二份结果")).toBeTruthy();
    expect(
      Array.from(document.querySelectorAll("[data-turn-item]"), (item) =>
        item.getAttribute("data-turn-item"),
      ),
    ).toEqual(["activity", "body", "activity", "final"]);
  });

  it("keeps runtime errors visible after partial assistant output", async () => {
    const bridge = createLiveBridge(
      false,
      { messages: [] },
      "已经输出的内容",
      "模型请求失败",
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("模型请求失败", { exact: false })).toBeTruthy();
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a session startup error instead of waiting forever", async () => {
    const bridge = createLiveBridge();
    bridge.openSession = vi.fn(async () => {
      throw new Error("Runtime client unavailable");
    });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(
        screen.getByText("Runtime client unavailable", { exact: false }),
      ).toBeTruthy();
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does not submit an empty prompt when restoring a session without history", async () => {
    const bridge = createLiveBridge();
    const emptyPromptTask = { ...task, prompt: "" };
    render(() => (
      <ConversationView session={emptyPromptTask} agentBridge={bridge} />
    ));

    await waitFor(() => expect(bridge.openSession).toHaveBeenCalled());
    await Promise.resolve();
    expect(bridge.prompt).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows live tool names and results in the execution process", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      {
        name: "read",
        output: "文件内容",
        isError: false,
      },
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    const activity = document.querySelector(".conversation-activity-card");
    await fireEvent.click(
      within(activity as HTMLElement).getByRole("button", {
        name: "展开步骤",
      }),
    );
    expect(screen.getByText("read")).toBeTruthy();
    expect(screen.getByText("文件内容")).toBeTruthy();
  });

  it("shows a completed read as an explicit one-line activity", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      {
        name: "read",
        arguments: JSON.stringify({ path: "web/src/App.tsx" }),
        output: "first\nsecond",
        isError: false,
      },
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));

    expect(screen.getByText("已读取")).toBeTruthy();
    expect(screen.getByText("web/src/App.tsx")).toBeTruthy();
    expect(screen.getByText("2 行")).toBeTruthy();
    expect(screen.queryByText("工具结果")).toBeNull();
  });

  it("keeps activity steps collapsed and independently expandable", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      {
        name: "bash",
        output: "文件内容",
        isError: false,
      },
      "先检查项目结构",
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));

    const activity = document.querySelector(".conversation-activity-card");
    expect(activity).toBeTruthy();
    const stepToggles = within(activity as HTMLElement).getAllByRole("button", {
      name: "展开步骤",
    });
    expect(stepToggles).toHaveLength(2);
    expect(
      stepToggles.every(
        (toggle) => toggle.getAttribute("aria-expanded") === "false",
      ),
    ).toBe(true);
    expect(screen.getByText("先检查项目结构")).toBeTruthy();
    expect(screen.queryByText("文件内容")).toBeNull();

    await fireEvent.click(stepToggles[0]!);
    expect(stepToggles[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("文件内容")).toBeTruthy();
    expect(screen.getByText("先检查项目结构")).toBeTruthy();

    await fireEvent.click(stepToggles[1]!);
    expect(screen.getAllByText("先检查项目结构")).toHaveLength(2);

    await fireEvent.click(stepToggles[0]!);
    expect(stepToggles[0]!.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("文件内容")).toBeNull();
    expect(screen.getAllByText("先检查项目结构")).toHaveLength(2);
  });

  it("shows tool arguments alongside structured live results", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      {
        name: "bash",
        arguments: JSON.stringify({ command: "ls -la" }),
        output: JSON.stringify({
          content: [{ type: "text", text: "total 48" }],
          details: { exitCode: 0 },
        }),
        isError: false,
      },
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    const activity = document.querySelector(".conversation-activity-card");
    await fireEvent.click(
      within(activity as HTMLElement).getByRole("button", {
        name: "展开步骤",
      }),
    );

    expect(screen.getByText("参数")).toBeTruthy();
    expect(screen.getByText("command")).toBeTruthy();
    expect(screen.getByText("ls -la")).toBeTruthy();
    expect(screen.getByText("details.exitCode")).toBeTruthy();
    expect(screen.getByText("0")).toBeTruthy();
  });

  it("does not label a successful empty tool result as a failure", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      { name: "bash", output: "", isError: false },
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    const activity = document.querySelector(".conversation-activity-card");
    await fireEvent.click(
      within(activity as HTMLElement).getByRole("button", {
        name: "展开步骤",
      }),
    );

    expect(screen.getByText("已完成，没有返回内容")).toBeTruthy();
    expect(screen.queryByText("工具执行失败")).toBeNull();
  });

  it("shows every field from structured tool results without raw JSON noise", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      {
        name: "edit",
        output: JSON.stringify({
          content: [{ type: "text", text: "Successfully replaced 1 block" }],
          details: {
            diff: "-旧内容\n+新内容",
            patch: "@@ -1 +1 @@",
            firstChangedLine: 1,
          },
        }),
        isError: false,
      },
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    const activity = document.querySelector(".conversation-activity-card");
    await fireEvent.click(
      within(activity as HTMLElement).getByRole("button", {
        name: "展开步骤",
      }),
    );

    for (const field of [
      "content[0].type",
      "content[0].text",
      "details.diff",
      "details.patch",
      "details.firstChangedLine",
    ]) {
      expect(screen.getByText(field)).toBeTruthy();
    }
    expect(screen.getByText("Successfully replaced 1 block")).toBeTruthy();
    expect(
      screen
        .getByText("details.diff")
        .closest(".conversation-tool-result__field")?.textContent,
    ).toContain("-旧内容\n+新内容");
    expect(document.querySelector(".conversation-tool-result")).toBeTruthy();
    expect(
      document.querySelector('.conversation-process__step[data-kind="tool"]'),
    ).toBeTruthy();
  });

  it("keeps a running tool row mounted while its output updates", async () => {
    const { bridge, emit, finish, promptReady } = createFrameBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await promptReady;
    emit({
      type: "tool_start",
      sessionId: task.id,
      toolCallId: "streaming-tool",
      toolName: "bash",
    });
    await waitFor(() => expect(screen.getByText("执行")).toBeTruthy());
    const toolRow = document.querySelector(
      '.conversation-process__step[data-kind="tool"]',
    );
    expect(toolRow).toBeTruthy();
    await fireEvent.click(
      within(toolRow as HTMLElement).getByRole("button", {
        name: "展开步骤",
      }),
    );

    emit({
      type: "tool_update",
      sessionId: task.id,
      toolCallId: "streaming-tool",
      toolName: "bash",
      output: "正在输出第一行",
    });
    await waitFor(() =>
      expect(screen.getByText("正在输出第一行")).toBeTruthy(),
    );

    expect(
      document.querySelector('.conversation-process__step[data-kind="tool"]'),
    ).toBe(toolRow);
    finish(task.id);
  });

  it("shows streamed thinking inside the execution process", async () => {
    const thinkingText = `开头标记${"中".repeat(600)}结尾标记`;
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      undefined,
      thinkingText,
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    const thinkingWindow = document.querySelector(
      ".conversation-process__thinking-window",
    );
    expect(thinkingWindow?.getAttribute("data-follow")).toBe("false");
    expect(thinkingWindow?.textContent?.startsWith("开头标记")).toBe(true);
    expect(thinkingWindow?.textContent).not.toContain("结尾标记");
  });

  it("marks an actively streaming thought as a trailing window", async () => {
    const { bridge, emit, finish, promptReady } = createFrameBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await promptReady;
    const thinkingText = `开头标记${"中".repeat(600)}结尾标记`;
    emit({
      type: "thinking_delta",
      sessionId: task.id,
      delta: thinkingText,
    });

    await waitFor(() => {
      expect(
        document.querySelector(".conversation-process__thinking-window"),
      ).toBeTruthy();
    });
    const thinkingWindow = document.querySelector(
      ".conversation-process__thinking-window",
    );
    expect(thinkingWindow?.getAttribute("data-follow")).toBe("true");
    expect(thinkingWindow?.textContent).not.toContain("开头标记");
    expect(thinkingWindow?.textContent?.endsWith("结尾标记")).toBe(true);
    finish(task.id);
  });

  it("restores persisted history and does not resend the first prompt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 7, 30, 12));
    const bridge = createLiveBridge(true, {
      messages: [
        {
          id: "old-user",
          role: "user",
          content: "之前的问题",
          createdAt: localTimestamp(2026, 8, 29, 23, 18),
          tools: [],
          status: "completed",
        },
        {
          id: "old-assistant",
          role: "assistant",
          content: "之前的回答",
          createdAt: localTimestamp(2026, 8, 29, 23, 19),
          tools: [
            {
              id: "old-tool",
              name: "read",
              output: "历史工具结果",
              isError: false,
            },
          ],
          status: "completed",
        },
      ],
    });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("之前的问题")).toBeTruthy();
      expect(screen.getByText("之前的回答")).toBeTruthy();
      expect(screen.getByText("昨天 23:18")).toBeTruthy();
    });
    expect(bridge.prompt).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    const activity = document.querySelector(".conversation-activity-card");
    await fireEvent.click(
      within(activity as HTMLElement).getByRole("button", {
        name: "展开步骤",
      }),
    );
    expect(screen.getByText("历史工具结果")).toBeTruthy();
  });

  it("renders sanitized GitHub-flavored Markdown in assistant answers", async () => {
    const bridge = createLiveBridge(true, {
      messages: [
        {
          id: "markdown-answer",
          role: "assistant",
          content: [
            "## 检查结果",
            "",
            "- **构建**通过",
            "- 支持 `inline code`",
            "",
            "| 工具 | 状态 |",
            "| --- | --- |",
            "| read | 完成 |",
            "",
            "```ts",
            "const ready = true;",
            "```",
            "",
            "[安全链接](https://example.com)",
            "[危险链接](javascript:alert(1))",
            '<img src="x" onerror="alert(1)">',
            "<script>alert(1)</script>",
          ].join("\n"),
          tools: [],
          status: "completed",
        },
      ],
    });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 2, name: "检查结果" }),
      ).toBeTruthy();
    });
    expect(screen.getByText("构建").tagName).toBe("STRONG");
    expect(screen.getByText("inline code").tagName).toBe("CODE");
    expect(screen.getByRole("table")).toBeTruthy();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "CODE" &&
          element.textContent?.includes("const ready = true;"),
      ),
    ).toBeTruthy();

    const safeLink = screen.getByRole("link", { name: "安全链接" });
    expect(safeLink.getAttribute("href")).toBe("https://example.com");
    expect(safeLink.getAttribute("target")).toBe("_blank");
    expect(safeLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.queryByRole("link", { name: "危险链接" })).toBeNull();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("[onerror]")).toBeNull();
  });

  it("keeps historical errors visible without blocking a new turn", async () => {
    const bridge = createLiveBridge(true, {
      messages: [
        {
          id: "old-error",
          role: "assistant",
          content: "",
          tools: [],
          status: "error",
          error: "历史错误",
        },
      ],
    });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("历史错误", { exact: false })).toBeTruthy();
    });
    expect(screen.queryByRole("status")).toBeNull();

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "继续处理" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

    await waitFor(() => {
      expect(bridge.prompt).toHaveBeenCalledWith({
        sessionId: task.id,
        message: "继续处理",
        turnId: expect.any(String),
      });
    });
  });

  it("sends an interrupt-mode prompt while the current turn is running", async () => {
    const { bridge, emit } = createQueueBridge();
    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
      />
    ));

    await waitFor(() => expect(bridge.openSession).toHaveBeenCalled());
    emit({
      type: "agent_start",
      sessionId: task.id,
      turnId: "running-turn",
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "停止执行" })).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "打断" }));
    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "立即处理这个操作" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "打断并发送" }));

    expect(bridge.prompt).toHaveBeenCalledWith({
      sessionId: task.id,
      message: "立即处理这个操作",
      turnId: expect.any(String),
      mode: "interrupt",
    });
  });

  it("renders server queue snapshots and deletes a pending operation", async () => {
    const queuedItem: SessionPromptQueueItem = {
      sessionId: task.id as SessionId,
      turnId: "queued-turn" as TurnId,
      message: "等待执行的操作",
      mode: "queue",
      status: "queued",
      createdAt: "2026-08-31T10:00:00.000Z",
      updatedAt: "2026-08-31T10:00:00.000Z",
    };
    const { bridge, emitQueue } = createQueueBridge([queuedItem]);
    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
      />
    ));

    await waitFor(() => {
      const queue = screen.getByRole("region", { name: "排队操作" });
      expect(within(queue).getByText("等待执行的操作")).toBeTruthy();
      expect(within(queue).getByText("排队中")).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "删除排队操作" }));
    expect(bridge.deleteQueuedPrompt).toHaveBeenCalledWith({
      sessionId: task.id,
      turnId: "queued-turn",
    });

    emitQueue([
      {
        ...queuedItem,
        status: "running",
        updatedAt: "2026-08-31T10:00:30.000Z",
      },
    ]);
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "排队操作" })).toBeNull();
      expect(screen.getByText("等待执行的操作")).toBeTruthy();
    });

    emitQueue([
      {
        ...queuedItem,
        turnId: "interrupted-turn" as TurnId,
        status: "interrupted",
        updatedAt: "2026-08-31T10:01:00.000Z",
      },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "排队操作" })).toBeNull(),
    );
  });

  it("shows a running-time queue submission before its command is acknowledged", async () => {
    const { bridge, emit } = createQueueBridge();
    let releasePrompt: () => void = () => undefined;
    bridge.prompt = vi.fn(
      () =>
        new Promise<"queued">((resolve) => {
          releasePrompt = () => resolve("queued");
        }),
    );
    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
      />
    ));
    await waitFor(() => expect(bridge.openSession).toHaveBeenCalledOnce());
    emit({
      type: "agent_start",
      sessionId: task.id,
      turnId: "running-turn",
    });
    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "稍后执行这个操作" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

    const queue = screen.getByRole("region", { name: "排队操作" });
    expect(within(queue).getByText("稍后执行这个操作")).toBeTruthy();
    expect(within(queue).getByText("正在加入队列…")).toBeTruthy();
    releasePrompt();
  });

  it("submits queue deletion once and exposes its pending state", async () => {
    const queuedItem: SessionPromptQueueItem = {
      sessionId: task.id as SessionId,
      turnId: "delete-once" as TurnId,
      message: "只删除一次",
      mode: "queue",
      status: "queued",
      createdAt: "2026-08-31T10:00:00.000Z",
      updatedAt: "2026-08-31T10:00:00.000Z",
    };
    const { bridge } = createQueueBridge([queuedItem]);
    let releaseDelete: () => void = () => undefined;
    bridge.deleteQueuedPrompt = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseDelete = resolve;
        }),
    );
    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
      />
    ));
    const deleteButton = await screen.findByRole("button", {
      name: "删除排队操作",
    });

    await fireEvent.click(deleteButton);
    await fireEvent.click(deleteButton);

    expect(bridge.deleteQueuedPrompt).toHaveBeenCalledOnce();
    expect(deleteButton).toHaveProperty("disabled", true);
    expect(deleteButton.getAttribute("aria-label")).toBe("正在删除排队操作");
    releaseDelete();
  });
});
