import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import { TaskComposer } from "../src/ui/components/TaskComposer";
import type { AgentModel } from "../src/bridge/agent-contract";

describe("TaskComposer", () => {
  it("submits a prompt together with the selected project folder", async () => {
    const onSubmit = vi.fn();
    const picker = {
      pick: vi.fn().mockResolvedValue("/Users/me/kiss-worker"),
    };

    render(() => <TaskComposer picker={picker} onSubmit={onSubmit} />);

    await fireEvent.click(
      screen.getByRole("button", { name: "Open project folder" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Selected project folder: kiss-worker",
        }),
      ).toBeTruthy(),
    );

    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      {
        target: { value: "Polish the home experience" },
      },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    expect(onSubmit).toHaveBeenCalledWith({
      folderPath: "/Users/me/kiss-worker",
      prompt: "Polish the home experience",
    });
  });

  it("shows a model button and a second thinking button only for reasoning models", async () => {
    const model: AgentModel = {
      provider: "openrouter",
      id: "openai/o3-mini",
      name: "o3-mini",
      alias: "",
      api: "openai-completions",
      reasoning: true,
      thinkingLevels: ["low", "high"],
      defaultThinking: "low",
      input: ["text"],
      output: ["text"],
      contextWindow: 200000,
      maxTokens: 100000,
      enabled: true,
      availability: "available",
      source: "builtin",
    };
    const onModelChange = vi.fn();
    const onThinkingChange = vi.fn();
    render(() => (
      <TaskComposer
        onModelChange={onModelChange}
        onThinkingChange={onThinkingChange}
        models={[model]}
        onSubmit={vi.fn()}
        selectedModel={model}
        thinkingLevel="low"
      />
    ));

    expect(screen.getByRole("button", { name: "选择模型" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "选择思考强度" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "选择模型" }));
    await fireEvent.click(screen.getByRole("button", { name: /o3-mini/ }));
    expect(onModelChange).toHaveBeenCalledWith(model);
    await fireEvent.click(screen.getByRole("button", { name: "选择思考强度" }));
    await fireEvent.click(screen.getByRole("menuitemradio", { name: /高/ }));
    expect(onThinkingChange).toHaveBeenCalledWith("high");
  });
});
