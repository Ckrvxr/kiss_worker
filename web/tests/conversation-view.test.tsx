import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { ConversationView } from "../src/ui/features/conversation/ConversationView";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

const task = {
  id: "task-1",
  title: "Polish the home experience",
  prompt: "Polish the home experience",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

describe("ConversationView", () => {
  it("applies a selected model to the live Pi session", async () => {
    const bridge = createExplicitTestBridge();
    bridge.setModel = vi.fn(async () => undefined);
    const model = {
      providerId: "ollama-cloud",
      id: "nemotron-3-nano:30b",
      name: "nemotron-3-nano:30b",
      alias: "",
      api: "openai-completions" as const,
      reasoning: false,
      thinkingLevels: [],
      defaultThinking: "off" as const,
      input: ["text" as const],
      contextWindow: 128000,
      maxTokens: 16384,
      enabled: true,
      unavailable: false,
      source: "remote" as const,
    };
    render(() => (
      <ConversationView
        session={task}
        agentBridge={bridge}
        models={[model]}
        selectedModel={model}
      />
    ));

    await waitFor(() =>
      expect(screen.getByText("nemotron-3-nano:30b")).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "选择模型" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "ollama-cloud/nemotron-3-nano:30b" }),
    );

    await waitFor(() =>
      expect(bridge.setModel).toHaveBeenCalledWith({
        sessionId: task.id,
        provider: "ollama-cloud",
        model: "nemotron-3-nano:30b",
      }),
    );
  });

  it("keeps the selected model unchanged when the live switch fails", async () => {
    const bridge = createExplicitTestBridge();
    bridge.setModel = vi.fn(async () => {
      throw new Error("No API key for ollama-cloud/nemotron-3-nano:30b");
    });
    const onModelChange = vi.fn();
    const model = {
      providerId: "ollama-cloud",
      id: "nemotron-3-nano:30b",
      name: "nemotron-3-nano:30b",
      alias: "",
      api: "openai-completions" as const,
      reasoning: false,
      thinkingLevels: [],
      defaultThinking: "off" as const,
      input: ["text" as const],
      contextWindow: 128000,
      maxTokens: 16384,
      enabled: true,
      unavailable: false,
      source: "remote" as const,
    };
    render(() => (
      <ConversationView
        session={task}
        agentBridge={bridge}
        models={[model]}
        selectedModel={model}
        onModelChange={onModelChange}
      />
    ));

    await waitFor(() =>
      expect(screen.getByText("nemotron-3-nano:30b")).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "选择模型" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "ollama-cloud/nemotron-3-nano:30b" }),
    );

    await waitFor(() =>
      expect(
        screen.getByText("No API key for ollama-cloud/nemotron-3-nano:30b"),
      ).toBeTruthy(),
    );
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("separates the status light and title into two floating cards", () => {
    const bridge = createExplicitTestBridge({ completePrompt: false });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    const header = screen.getByRole("banner");
    const statusLight = screen.getByRole("status", {
      name: "运行状态：执行中",
    });
    const heading = screen.getByRole("heading", {
      name: "Polish the home experience",
    });

    expect(statusLight.parentElement).toBe(header);
    expect(
      heading.parentElement?.classList.contains(
        "conversation-view__title-card",
      ),
    ).toBe(true);
    expect(header.querySelector(".conversation-view__heading")).toBeNull();
  });

  it("keeps the real conversation header compact", () => {
    const bridge = createExplicitTestBridge({ completePrompt: false });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    const header = screen.getByRole("banner");

    expect(screen.queryByText("LOCAL WORKSPACE")).toBeNull();
    expect(screen.queryByText("Demo mode")).toBeNull();
    expect(within(header).queryByText("kiss-worker")).toBeNull();
    expect(within(header).queryByText("演示对话")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to Home" })).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Polish the home experience" }),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("form", { name: "发送后续消息" })).getByText(
        "kiss-worker",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("选择文件夹")).toBeNull();
    const statusLight = screen.getByRole("status", {
      name: "运行状态：执行中",
    });
    expect(
      statusLight.querySelectorAll(".conversation-status-light__bulb"),
    ).toHaveLength(3);
    expect(
      statusLight.classList.contains("conversation-status-light--running"),
    ).toBe(true);
  });

  it("folds the execution process after a real bridge completion event", async () => {
    const bridge = createExplicitTestBridge({ response: "真实响应" });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    expect(screen.getByText("真实响应")).toBeTruthy();
    expect(screen.getByText("已完成 · 0 个步骤")).toBeTruthy();
    expect(screen.queryByText("理解任务")).toBeNull();
    expect(
      screen.getByRole("status", { name: "运行状态：已完成" }),
    ).toBeTruthy();
  });

  it("lets a user reopen a completed execution process", async () => {
    const bridge = createExplicitTestBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));

    expect(screen.getByRole("button", { name: "收起执行过程" })).toBeTruthy();
  });
});
