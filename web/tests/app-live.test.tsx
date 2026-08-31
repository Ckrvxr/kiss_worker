import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { TurnId } from "@kiss-worker/protocol";
import type {
  AgentClient,
  AgentEvent,
  AgentSessionRecord,
} from "../src/client/agent-contract";
import { App } from "../src/ui/app/App";

function createBridge(): AgentClient {
  const listeners = new Set<(event: AgentEvent) => void>();
  return {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(
      async () => "/Users/ckrvxr/Documents/KissWorker",
    ),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    openSession: vi.fn(async ({ projectPath, sessionId }) => ({
      sessionId,
      projectPath,
      state: "ready" as const,
    })),
    prompt: vi.fn(async ({ sessionId }) => {
      for (const listener of listeners) {
        listener({ type: "agent_start", sessionId });
        listener({
          type: "text_delta",
          sessionId,
          delta: "App received Pi output",
        });
        listener({ type: "agent_end", sessionId });
      }
    }),
    abort: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function createStreamingBridgeWithSessionUpdates() {
  const streamingTurnId = "turn-streaming" as TurnId;
  const listeners = new Set<(event: AgentEvent) => void>();
  const sessionListeners = new Set<(session: AgentSessionRecord) => void>();
  let releaseStatusUpdate: () => void = () => undefined;
  const statusUpdateReady = new Promise<void>((resolve) => {
    releaseStatusUpdate = resolve;
  });
  let releasePrompt: () => void = () => undefined;
  const promptReady = new Promise<void>((resolve) => {
    releasePrompt = resolve;
  });
  let openCount = 0;

  const emit = (event: AgentEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const emitSessionUpdate = (sessionId: string) => {
    for (const listener of [...sessionListeners]) {
      listener({
        id: sessionId,
        title: "流式任务",
        prompt: "流式任务",
        folderPath: "/Users/me/kiss-worker",
        status: "recent",
        executionState: "running",
        attentionState: "none",
        activeTurnId: streamingTurnId,
      });
    }
  };

  const bridge: AgentClient = {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(async () => "/Users/me/kiss-worker"),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    deleteQueuedPrompt: vi.fn(async () => undefined),
    openSession: vi.fn(async ({ sessionId, projectPath }) => {
      openCount += 1;
      return {
        sessionId,
        projectPath,
        state: openCount === 1 ? ("ready" as const) : ("running" as const),
        executionState:
          openCount === 1 ? ("idle" as const) : ("running" as const),
        history: { messages: [] },
        ...(openCount > 1
          ? {
              liveTurn: {
                turnId: streamingTurnId,
                prompt: "流式任务",
                status: "running" as const,
                content: "",
                thinking: "",
                tools: [],
              },
            }
          : {}),
      };
    }),
    prompt: vi.fn(async ({ sessionId }) => {
      await statusUpdateReady;
      emitSessionUpdate(sessionId);
      emit({ type: "agent_start", sessionId });
      emit({
        type: "text_delta",
        sessionId,
        delta: "第一帧",
      });
      emit({
        type: "text_delta",
        sessionId,
        delta: "第二帧",
      });
      await new Promise<void>((resolve) => {
        releasePrompt = resolve;
      });
      emit({ type: "agent_end", sessionId });
    }),
    abort: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeSessionUpdates(listener) {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
  };

  return {
    bridge,
    startStatusUpdate: () => releaseStatusUpdate(),
    finishPrompt: () => releasePrompt(),
  };
}

describe("App with AgentClient", () => {
  it("routes a Home task into a real project session", async () => {
    const bridge = createBridge();
    render(() => (
      <App
        agentBridge={bridge}
        folderPicker={{ pick: async () => "/Users/me/kiss-worker" }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "打开项目文件夹" }),
    );
    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "Connect this project" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() =>
      expect(screen.getByText("App received Pi output")).toBeTruthy(),
    );
    expect(bridge.openSession).toHaveBeenCalledWith({
      projectPath: "/Users/me/kiss-worker",
      sessionId: expect.any(String),
    });
    expect(bridge.prompt).toHaveBeenCalledWith({
      sessionId: expect.any(String),
      message: "Connect this project",
      turnId: expect.any(String),
    });
    expect(bridge.saveSession).toHaveBeenCalledWith({
      id: expect.any(String),
      title: "Connect this project",
      prompt: "Connect this project",
      folderPath: "/Users/me/kiss-worker",
      status: "recent",
    });
  });

  it("loads persisted sessions into the real sidebar", async () => {
    const bridge = createBridge();
    vi.mocked(bridge.listSessions).mockResolvedValue([
      {
        id: "persisted-task",
        title: "恢复的真实任务",
        prompt: "继续恢复",
        folderPath: "/Users/me/kiss-worker",
        status: "recent",
      },
    ]);

    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "恢复的真实任务" }).length,
      ).toBeGreaterThan(0),
    );
    expect(bridge.listSessions).toHaveBeenCalledOnce();
  });

  it("switches between sessions without reusing the active project session", async () => {
    const firstSession = {
      id: "session-first",
      title: "第一个会话",
      prompt: "第一个会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const secondSession = {
      id: "session-second",
      title: "第二个会话",
      prompt: "第二个会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const bridge = createBridge();
    vi.mocked(bridge.listSessions).mockResolvedValue([
      firstSession,
      secondSession,
    ]);
    vi.mocked(bridge.openSession).mockImplementation(
      async ({ projectPath, sessionId }) => ({
        sessionId,
        projectPath,
        state: "ready" as const,
        history: {
          messages: [
            {
              id: `${sessionId}-message`,
              role: "assistant",
              content: `${sessionId} 的历史回答`,
              tools: [],
              status: "completed",
            },
          ],
        },
      }),
    );

    render(() => <App agentBridge={bridge} />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: firstSession.title }),
      ).toBeTruthy(),
    );

    await fireEvent.click(
      screen.getByRole("button", { name: firstSession.title }),
    );
    await waitFor(() =>
      expect(screen.getByText("session-first 的历史回答")).toBeTruthy(),
    );

    await fireEvent.click(
      screen.getByRole("button", { name: secondSession.title }),
    );
    await waitFor(() =>
      expect(screen.getByText("session-second 的历史回答")).toBeTruthy(),
    );
    expect(screen.queryByText("session-first 的历史回答")).toBeNull();
    expect(bridge.close).not.toHaveBeenCalled();
    expect(bridge.openSession).toHaveBeenNthCalledWith(2, {
      projectPath: secondSession.folderPath,
      sessionId: secondSession.id,
    });
  });

  it("restores the ordered execution steps after switching away and back", async () => {
    const firstSession = {
      id: "session-timeline-first",
      title: "第一个交错会话",
      prompt: "第一个交错会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const secondSession = {
      id: "session-timeline-second",
      title: "第二个交错会话",
      prompt: "第二个交错会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const bridge = createBridge();
    vi.mocked(bridge.listSessions).mockResolvedValue([
      firstSession,
      secondSession,
    ]);
    vi.mocked(bridge.openSession).mockImplementation(
      async ({ projectPath, sessionId }) => ({
        sessionId,
        projectPath,
        state: "ready" as const,
        history: {
          messages: [
            {
              id: `${sessionId}-user`,
              role: "user" as const,
              content: "交错执行",
              tools: [],
              status: "completed" as const,
            },
            {
              id: `${sessionId}-assistant`,
              role: "assistant" as const,
              content: "阶段结果\n\n最终输出",
              tools: [],
              status: "completed" as const,
              timeline: [
                { type: "thinking" as const, content: "先分析" },
                {
                  type: "tool" as const,
                  tool: {
                    id: `${sessionId}-read`,
                    name: "read",
                    output: "读取完成",
                    isError: false,
                  },
                },
                { type: "thinking" as const, content: "再分析" },
                { type: "text" as const, content: "阶段结果" },
                {
                  type: "tool" as const,
                  tool: {
                    id: `${sessionId}-write`,
                    name: "write",
                    output: "写入完成",
                    isError: false,
                  },
                },
                { type: "thinking" as const, content: "最后思考" },
                { type: "text" as const, content: "最终输出" },
              ],
            },
          ],
        },
      }),
    );

    render(() => <App agentBridge={bridge} />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: firstSession.title }),
      ).toBeTruthy(),
    );

    const expectedKinds = ["thinking", "tool", "thinking", "tool", "thinking"];
    const readStepKinds = () =>
      Array.from(
        document.querySelectorAll(
          ".conversation-message--assistant .conversation-process__step",
        ),
      ).map((step) => step.getAttribute("data-kind"));
    const readTurnItemKinds = () =>
      Array.from(
        document.querySelectorAll(
          ".conversation-message--assistant [data-turn-item]",
        ),
      ).map((item) => item.getAttribute("data-turn-item"));

    await fireEvent.click(
      screen.getByRole("button", { name: firstSession.title }),
    );
    await waitFor(() => expect(screen.getByText("阶段结果")).toBeTruthy());
    await fireEvent.click(
      screen.getAllByRole("button", { name: "展开执行过程" })[0],
    );
    expect(readStepKinds()).toEqual(expectedKinds);
    expect(readTurnItemKinds()).toEqual([
      "activity",
      "body",
      "activity",
      "final",
    ]);

    await fireEvent.click(
      screen.getByRole("button", { name: secondSession.title }),
    );
    await waitFor(() => expect(screen.getByText("阶段结果")).toBeTruthy());
    await fireEvent.click(
      screen.getByRole("button", { name: firstSession.title }),
    );
    await waitFor(() => expect(screen.getByText("阶段结果")).toBeTruthy());
    await fireEvent.click(
      screen.getAllByRole("button", { name: "展开执行过程" })[0],
    );
    expect(readStepKinds()).toEqual(expectedKinds);
    expect(readTurnItemKinds()).toEqual([
      "activity",
      "body",
      "activity",
      "final",
    ]);
  });

  it("keeps the streaming conversation mounted across session status updates", async () => {
    const session = {
      id: "session-streaming",
      title: "流式任务",
      prompt: "流式任务",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const { bridge, startStatusUpdate, finishPrompt } =
      createStreamingBridgeWithSessionUpdates();
    vi.mocked(bridge.listSessions).mockResolvedValue([session]);

    render(() => <App agentBridge={bridge} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: session.title })).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: session.title }));
    await waitFor(() => expect(bridge.prompt).toHaveBeenCalledOnce());

    const assistantCard = document.querySelector(
      ".conversation-message--assistant",
    );
    expect(assistantCard).toBeTruthy();
    startStatusUpdate();

    await waitFor(() => {
      expect(screen.getByText("第一帧第二帧")).toBeTruthy();
    });
    expect(document.querySelector(".conversation-message--assistant")).toBe(
      assistantCard,
    );
    expect(bridge.openSession).toHaveBeenCalledOnce();

    finishPrompt();
  });

  it("clears current-session attention after the three-second feedback window", async () => {
    vi.useFakeTimers();
    const session = {
      id: "session-attention",
      title: "需要查看的会话",
      prompt: "需要查看",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const updates = new Set<(value: AgentSessionRecord) => void>();
    const bridge = createBridge();
    vi.mocked(bridge.listSessions).mockResolvedValue([session]);
    bridge.subscribeSessionUpdates = (listener) => {
      updates.add(listener);
      return () => updates.delete(listener);
    };
    bridge.markSessionRead = vi.fn(async () => undefined);

    render(() => <App agentBridge={bridge} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: session.title })).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: session.title }));

    for (const listener of updates) {
      listener({
        ...session,
        attentionState: "completed",
        attentionTurnId: "turn-1",
      });
    }
    expect(
      document.querySelector(".sidebar-session-indicator--completed"),
    ).toBeTruthy();

    await vi.advanceTimersByTimeAsync(3_000);
    await waitFor(() =>
      expect(bridge.markSessionRead).toHaveBeenCalledWith({
        sessionId: session.id,
        turnId: "turn-1",
      }),
    );
    expect(
      document.querySelector(".sidebar-session-indicator--completed"),
    ).toBeNull();
    vi.useRealTimers();
  });
});
