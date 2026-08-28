import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { AgentBridge, AgentEvent } from "../src/bridge/agent-contract";
import { App } from "../src/ui/app/App";

function createBridge(): AgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  return {
    listSessions: vi.fn(async () => []),
    suggestNewSessionFolder: vi.fn(
      async () => "/Users/ckrvxr/Documents/KissWorker",
    ),
    saveSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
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

describe("App with AgentBridge", () => {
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
    expect(bridge.openSession).toHaveBeenNthCalledWith(2, {
      projectPath: secondSession.folderPath,
      sessionId: secondSession.id,
    });
  });
});
