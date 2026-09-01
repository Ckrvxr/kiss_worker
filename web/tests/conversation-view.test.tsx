import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { AgentModel, AgentSession } from "../src/client/agent-contract";
import { ConversationView } from "../src/ui/features/conversation/ConversationView";
import { createExplicitTestBridge } from "./support/test-agent-client";

const task = {
  id: "task-1",
  title: "Polish the home experience",
  prompt: "Polish the home experience",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

describe("ConversationView", () => {
  it("does not flash empty running messages while a persisted session opens", async () => {
    const bridge = createExplicitTestBridge();
    let resolveOpen!: (session: AgentSession) => void;
    vi.mocked(bridge.openSession).mockImplementation(
      () =>
        new Promise<AgentSession>((resolve) => {
          resolveOpen = resolve;
        }),
    );

    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
      />
    ));

    expect(document.querySelectorAll(".conversation-message")).toHaveLength(0);

    resolveOpen({
      sessionId: task.id,
      projectPath: task.folderPath,
      state: "ready",
      history: { messages: [] },
    });
    await waitFor(() => expect(bridge.openSession).toHaveBeenCalledOnce());
  });

  it("opens a persisted session without overwriting its runtime defaults", async () => {
    const bridge = createExplicitTestBridge();
    const model: AgentModel = {
      providerId: "openrouter",
      id: "openai/o3-mini",
      name: "o3-mini",
      alias: "",
      api: "openai-completions" as const,
      reasoning: true,
      thinkingLevels: ["off", "low", "high"],
      defaultThinking: "low" as const,
      input: ["text" as const],
      contextWindow: 200000,
      maxTokens: 100000,
      enabled: true,
      source: "builtin" as const,
    };
    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
        models={[model]}
        selectedModel={model}
        thinkingLevel="high"
      />
    ));

    await waitFor(() => expect(bridge.openSession).toHaveBeenCalledOnce());
    expect(bridge.openSession).toHaveBeenCalledWith({
      projectPath: task.folderPath,
      sessionId: task.id,
    });
  });

  it("restores model and thinking controls from the opened session snapshot", async () => {
    const bridge = createExplicitTestBridge();
    const defaultModel: AgentModel = {
      providerId: "openrouter",
      id: "openai/gpt-4o-mini",
      name: "GPT-4o mini",
      alias: "",
      api: "openai-completions" as const,
      reasoning: false,
      thinkingLevels: [],
      defaultThinking: "off" as const,
      input: ["text" as const],
      contextWindow: 128000,
      maxTokens: 16000,
      enabled: true,
      source: "builtin" as const,
    };
    const restoredModel: AgentModel = {
      providerId: "openrouter",
      id: "openai/o3-mini",
      name: "o3-mini",
      alias: "",
      api: "openai-completions" as const,
      reasoning: true,
      thinkingLevels: ["off", "low", "high"],
      defaultThinking: "low" as const,
      input: ["text" as const],
      contextWindow: 200000,
      maxTokens: 100000,
      enabled: true,
      source: "builtin" as const,
    };
    vi.mocked(bridge.openSession).mockResolvedValue({
      sessionId: task.id,
      projectPath: task.folderPath,
      state: "ready",
      history: { messages: [] },
      selectedModel: {
        provider: "openrouter",
        id: restoredModel.id,
        name: restoredModel.name,
        reasoning: true,
        thinkingLevels: ["off", "low", "high"],
        input: ["text"],
      },
      thinkingLevel: "high",
    } as Awaited<ReturnType<typeof bridge.openSession>>);

    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
        models={[defaultModel, restoredModel]}
        selectedModel={defaultModel}
        thinkingLevel="off"
      />
    ));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "选择模型" }).textContent,
      ).toContain("o3-mini"),
    );
    expect(
      screen.getByRole("button", { name: "选择模型" }).textContent,
    ).toContain("o3-mini · high");
    expect(screen.queryByRole("button", { name: "选择思考强度" })).toBeNull();
  });

  it("keeps the latest thinking choice visible while older updates finish", async () => {
    const bridge = createExplicitTestBridge();
    const releases: Array<() => void> = [];
    bridge.setThinkingLevel = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releases.push(resolve);
        }),
    );
    const model: AgentModel = {
      providerId: "openrouter",
      id: "openai/o3-mini",
      name: "o3-mini",
      alias: "",
      api: "openai-completions" as const,
      reasoning: true,
      thinkingLevels: ["off", "low", "high"],
      defaultThinking: "off" as const,
      input: ["text" as const],
      contextWindow: 200000,
      maxTokens: 100000,
      enabled: true,
      source: "builtin" as const,
    };
    render(() => (
      <ConversationView
        session={{ ...task, prompt: "" }}
        agentBridge={bridge}
        models={[model]}
        selectedModel={model}
        thinkingLevel="off"
      />
    ));
    await waitFor(() => expect(bridge.openSession).toHaveBeenCalledOnce());

    const modelButton = screen.getByRole("button", { name: "选择模型" });
    await fireEvent.click(modelButton);
    const modelOptionButton = screen.getByRole("button", {
      name: /openrouter\/o3-mini/i,
    });
    await fireEvent.click(modelOptionButton);
    await fireEvent.click(screen.getByRole("button", { name: "low" }));

    await fireEvent.click(modelButton);
    const reopenedModelButton = screen.getByRole("button", {
      name: /openrouter\/o3-mini/i,
    });
    await fireEvent.click(reopenedModelButton);
    await fireEvent.click(screen.getByRole("button", { name: "high" }));
    expect(modelButton.textContent).toContain("o3-mini · high");

    releases[0]?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(modelButton.textContent).toContain("o3-mini · high");

    releases[1]?.();
  });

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

  it("does not render status or session title cards above the conversation", () => {
    const bridge = createExplicitTestBridge({ completePrompt: false });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    expect(screen.queryByRole("banner")).toBeNull();
    expect(
      screen.queryByRole("heading", {
        name: "Polish the home experience",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("status", {
        name: "运行状态：执行中",
      }),
    ).toBeNull();
    expect(document.querySelector(".conversation-view__title-card")).toBeNull();
    expect(document.querySelector(".conversation-status-light")).toBeNull();
  });

  it("keeps the conversation content and composer available without the header", () => {
    const bridge = createExplicitTestBridge({ completePrompt: false });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    expect(screen.queryByText("LOCAL WORKSPACE")).toBeNull();
    expect(screen.queryByText("Demo mode")).toBeNull();
    expect(screen.getByText("Kiss Worker")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back to Home" })).toBeNull();
    expect(
      within(screen.getByRole("form", { name: "发送后续消息" })).getByText(
        "kiss-worker",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("选择文件夹")).toBeNull();
  });

  it("hides an empty execution process after a real bridge completion event", async () => {
    const bridge = createExplicitTestBridge({ response: "真实响应" });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("真实响应")).toBeTruthy();
    });
    expect(screen.getByText("真实响应")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "展开执行过程" })).toBeNull();
    expect(screen.queryByText("已完成 · 0 个步骤")).toBeNull();
    expect(screen.queryByText("理解任务")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("lets a user reopen a completed execution process", async () => {
    const bridge = createExplicitTestBridge({
      history: {
        messages: [
          {
            id: "completed-assistant",
            role: "assistant",
            content: "已完成响应",
            tools: [
              {
                id: "completed-tool",
                name: "read",
                output: "工具输出",
                isError: false,
              },
            ],
            timeline: [
              {
                type: "tool",
                tool: {
                  id: "completed-tool",
                  name: "read",
                  output: "工具输出",
                  isError: false,
                },
              },
            ],
            status: "completed",
          },
        ],
      },
    });
    render(() => <ConversationView session={task} agentBridge={bridge} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));

    expect(screen.getByRole("button", { name: "收起执行过程" })).toBeTruthy();
  });
});
