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
      screen.getByRole("button", { name: "打开项目文件夹" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "已选择项目文件夹：kiss-worker",
        }),
      ).toBeTruthy(),
    );

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "Polish the home experience" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    expect(onSubmit).toHaveBeenCalledWith({
      folderPath: "/Users/me/kiss-worker",
      prompt: "Polish the home experience",
    });
  });

  it("falls back to the browser directory picker when the native picker fails", async () => {
    const picker = {
      pick: vi.fn().mockRejectedValue(new Error("native picker unavailable")),
    };
    const inputClick = vi.spyOn(HTMLInputElement.prototype, "click");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      render(() => <TaskComposer picker={picker} onSubmit={vi.fn()} />);

      await fireEvent.click(
        screen.getByRole("button", { name: "打开项目文件夹" }),
      );

      await waitFor(() => expect(inputClick).toHaveBeenCalledOnce());
    } finally {
      inputClick.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("re-enables the folder picker when the native dialog closes without a result", async () => {
    let finishPicker: ((path: string | null) => void) | undefined;
    const picker = {
      pick: vi.fn(
        () =>
          new Promise<string | null>((resolve) => {
            finishPicker = resolve;
          }),
      ),
    };

    try {
      render(() => <TaskComposer picker={picker} onSubmit={vi.fn()} />);
      const folderButton = screen.getByRole("button", {
        name: "打开项目文件夹",
      }) as HTMLButtonElement;

      await fireEvent.click(folderButton);
      expect(folderButton.disabled).toBe(true);

      window.dispatchEvent(new Event("focus"));

      await waitFor(() => expect(folderButton.disabled).toBe(false));
    } finally {
      finishPicker?.(null);
    }
  });

  it("shows separate model and thinking buttons beside the folder picker", async () => {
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
    const { container } = render(() => (
      <TaskComposer
        onModelChange={onModelChange}
        onThinkingChange={onThinkingChange}
        models={[model]}
        onSubmit={vi.fn()}
        selectedModel={model}
        thinkingLevel="low"
      />
    ));

    const toolbar = container.querySelector(".task-composer__topline-left");
    expect(toolbar?.firstElementChild?.classList.contains("model-picker")).toBe(
      true,
    );
    expect(toolbar?.children[1]?.classList.contains("model-picker")).toBe(true);
    expect(toolbar?.children[2]?.classList.contains("folder-picker")).toBe(
      true,
    );
    const modelButton = screen.getByRole("button", { name: "选择模型" });
    const thinkingButton = screen.getByRole("button", {
      name: "选择思考强度",
    });
    expect(modelButton.textContent).toContain("o3-mini");
    expect(thinkingButton.textContent).toContain("low");

    await fireEvent.click(modelButton);
    expect(screen.getByRole("dialog", { name: "模型列表" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "选择思考强度" })).toBeNull();
    expect(
      screen.getByRole("button", { name: /openrouter\/o3-mini/ }),
    ).toBeTruthy();
    expect(
      screen.queryByText("o3-mini · openrouter · openai/o3-mini"),
    ).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: /openrouter\/o3-mini/ }),
    );
    expect(onModelChange).toHaveBeenCalledWith(model);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "模型列表" })).toBeNull(),
    );
    expect(screen.queryByRole("dialog", { name: "选择思考强度" })).toBeNull();

    await fireEvent.click(thinkingButton);
    const thinkingDialog = screen.getByRole("dialog", {
      name: "选择思考强度",
    });
    expect(thinkingDialog).toBeTruthy();
    expect(thinkingDialog.textContent).not.toContain("low");
    expect(thinkingDialog.textContent).not.toContain("high");
    await fireEvent.click(screen.getByRole("menuitemradio", { name: /高/ }));
    expect(onThinkingChange).toHaveBeenCalledWith("high");
  });
});
