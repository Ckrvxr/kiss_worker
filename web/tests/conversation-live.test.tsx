import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type {
  AgentBridge,
  AgentEvent,
  AgentSessionHistory,
} from "../src/bridge/agent-contract";
import { ConversationView } from "../src/ui/features/conversation/ConversationView";

const task = {
  id: "task-live",
  title: "Use the private Pi session",
  prompt: "Use the private Pi session",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

function createLiveBridge(
  completePrompt = true,
  history: AgentSessionHistory = { messages: [] },
  streamingText?: string,
  errorMessage?: string,
  tool?: { name: string; output: string; isError: boolean },
  thinkingText?: string,
  finalText?: string,
): AgentBridge {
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
  const bridge: AgentBridge = {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(async () => task.folderPath),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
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

describe("ConversationView with AgentBridge", () => {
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
    });
    expect(
      screen.getByRole("status", { name: "运行状态：已完成" }),
    ).toBeTruthy();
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
    });
  });

  it("lets the user abort a running Pi turn", async () => {
    const bridge = createLiveBridge(false);
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "停止执行" })).toBeTruthy(),
    );
    expect(screen.getByRole("textbox", { name: "任务提示" })).toHaveProperty(
      "disabled",
      true,
    );
    await fireEvent.click(screen.getByRole("button", { name: "停止执行" }));
    expect(bridge.abort).toHaveBeenCalledWith({ sessionId: task.id });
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
      expect(
        screen.getByRole("status", { name: "运行状态：已完成" }),
      ).toBeTruthy(),
    );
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

  it("keeps runtime errors visible after partial assistant output", async () => {
    const bridge = createLiveBridge(
      false,
      { messages: [] },
      "已经输出的内容",
      "模型请求失败",
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(
        screen.getByText("执行失败：模型请求失败", { exact: false }),
      ).toBeTruthy();
    });
    expect(
      screen.getByRole("status", { name: "运行状态：出现错误" }),
    ).toBeTruthy();
  });

  it("shows a session startup error instead of waiting forever", async () => {
    const bridge = createLiveBridge();
    bridge.openSession = vi.fn(async () => {
      throw new Error("QWebChannel unavailable");
    });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(
        screen.getByText("执行失败：QWebChannel unavailable", { exact: false }),
      ).toBeTruthy();
    });
    expect(
      screen.getByRole("status", { name: "运行状态：出现错误" }),
    ).toBeTruthy();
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
    expect(screen.getByText("read")).toBeTruthy();
    expect(screen.getByText("文件内容")).toBeTruthy();
  });

  it("shows streamed thinking inside the execution process", async () => {
    const bridge = createLiveBridge(
      true,
      { messages: [] },
      undefined,
      undefined,
      undefined,
      "先检查项目结构",
    );
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    expect(screen.getByText("先检查项目结构")).toBeTruthy();
  });

  it("restores persisted history and does not resend the first prompt", async () => {
    const bridge = createLiveBridge(true, {
      messages: [
        {
          id: "old-user",
          role: "user",
          content: "之前的问题",
          tools: [],
          status: "completed",
        },
        {
          id: "old-assistant",
          role: "assistant",
          content: "之前的回答",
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
    });
    expect(bridge.prompt).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));
    expect(screen.getByText("历史工具结果")).toBeTruthy();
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
      expect(screen.getByText("执行失败：历史错误")).toBeTruthy();
    });
    expect(
      screen.getByRole("status", { name: "运行状态：已完成" }),
    ).toBeTruthy();

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "继续处理" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

    await waitFor(() => {
      expect(bridge.prompt).toHaveBeenCalledWith({
        sessionId: task.id,
        message: "继续处理",
      });
    });
  });
});
