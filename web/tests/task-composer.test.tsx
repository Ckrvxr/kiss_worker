import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import { TaskComposer } from "../src/ui/components/TaskComposer";
import type { AgentModel, AgentProvider } from "../src/client/agent-contract";

describe("TaskComposer", () => {
  it("slides down to a 12px reveal and reuses the same toggle control", async () => {
    const { container } = render(() => (
      <TaskComposer collapsible onSubmit={vi.fn()} />
    ));

    const form = screen.getByRole("form", { name: "创建新任务" });
    const shell = container.querySelector(".task-composer-shell");
    const toggleButton = screen.getByRole("button", { name: "收起输入框" });
    const promptInput = screen.getByRole("textbox", {
      name: "任务提示",
    }) as HTMLTextAreaElement;

    expect(
      toggleButton.querySelector('[data-icon="chevron-down"]'),
    ).toBeTruthy();
    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
    expect(
      (shell as HTMLElement | null)?.style.getPropertyValue(
        "--task-composer-reveal-height",
      ),
    ).toBe("12px");

    await fireEvent.input(promptInput, { target: { value: "保留这段草稿" } });
    await fireEvent.click(toggleButton);

    expect(shell?.getAttribute("data-collapsed")).toBe("true");
    expect(form.getAttribute("aria-hidden")).toBe("true");
    const expandButton = screen.getByRole("button", { name: "展开输入框" });
    expect(expandButton).toBe(toggleButton);
    expect(expandButton.querySelector('[data-icon="chevron-up"]')).toBeTruthy();
    expect(expandButton.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(expandButton);

    expect(shell?.getAttribute("data-collapsed")).toBe("false");
    expect(form.getAttribute("aria-hidden")).toBeNull();
    expect(screen.getByRole("button", { name: "收起输入框" })).toBe(
      toggleButton,
    );
    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
    expect(
      toggleButton.querySelector('[data-icon="chevron-down"]'),
    ).toBeTruthy();
    expect(promptInput.value).toBe("保留这段草稿");
  });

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
    const selectedFolderButton = screen.getByRole("button", {
      name: "已选择项目文件夹：kiss-worker",
    }) as HTMLButtonElement;
    expect(selectedFolderButton.textContent).toContain("kiss-worker");
    expect(selectedFolderButton.title).toBe("kiss-worker");
    expect(screen.queryByText("/Users/me/kiss-worker", { exact: true })).toBe(
      null,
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

  it("turns the send action into a stop action while running", async () => {
    const onSubmit = vi.fn();
    const onAbort = vi.fn();

    render(() => (
      <TaskComposer disabled isRunning onAbort={onAbort} onSubmit={onSubmit} />
    ));

    const stopButton = screen.getByRole("button", { name: "停止执行" });
    expect(stopButton).toHaveProperty("disabled", false);
    expect(stopButton.classList.contains("send-button")).toBe(true);
    expect(stopButton.querySelector('[data-icon="square"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "发送任务" })).toBeNull();

    await fireEvent.click(stopButton);

    expect(onAbort).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps running input editable and submits the selected interrupt mode", async () => {
    const onSubmit = vi.fn();
    render(() => (
      <TaskComposer
        isRunning
        onSubmit={onSubmit}
        showFolderPicker={false}
        showPromptModeToggle
      />
    ));

    const promptInput = screen.getByRole("textbox", {
      name: "任务提示",
    }) as HTMLTextAreaElement;
    expect(promptInput.disabled).toBe(false);
    expect(
      screen.getByRole("button", { name: "排队" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "打断" }).getAttribute("aria-pressed"),
    ).toBe("false");

    await fireEvent.click(screen.getByRole("button", { name: "打断" }));
    await fireEvent.input(promptInput, { target: { value: "插队操作" } });
    expect(screen.getByRole("button", { name: "打断并发送" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "打断并发送" }));

    expect(onSubmit).toHaveBeenCalledWith({
      folderPath: null,
      prompt: "插队操作",
      mode: "interrupt",
    });
    expect(
      screen.getByRole("button", { name: "排队" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("hides queue controls and submits directly while idle", async () => {
    const onSubmit = vi.fn();
    render(() => (
      <TaskComposer
        onSubmit={onSubmit}
        showFolderPicker={false}
        showPromptModeToggle
      />
    ));

    expect(screen.queryByRole("button", { name: "排队" })).toBeNull();
    expect(screen.queryByRole("button", { name: "打断" })).toBeNull();

    const promptInput = screen.getByRole("textbox", {
      name: "任务提示",
    });
    await fireEvent.input(promptInput, { target: { value: "空闲时直接发送" } });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    expect(onSubmit).toHaveBeenCalledWith({
      folderPath: null,
      prompt: "空闲时直接发送",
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
    const provider: AgentProvider = {
      id: "openrouter",
      name: "OpenRouter",
      alias: "",
      isBuiltin: true,
      enabled: true,
      auth: { apiKey: true, oauth: true },
      status: "ready",
      credentialType: "api_key",
      modelCount: 1,
      availableModelCount: 1,
      enabledModelCount: 1,
    };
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
        providers={[provider]}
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
    const thinkingPicker = thinkingButton.closest(".model-picker--thinking");
    const folderButton =
      container.querySelector<HTMLButtonElement>(".folder-picker");
    expect(modelButton.textContent).toContain("o3-mini");
    expect(thinkingButton.textContent).toContain("低");
    expect(thinkingPicker?.getAttribute("data-expanded")).toBe("false");
    expect(modelButton.querySelectorAll("svg")).toHaveLength(1);
    expect(thinkingButton.querySelectorAll("svg")).toHaveLength(1);
    expect(modelButton.querySelector('[data-icon="at"]')).toBeTruthy();
    expect(
      modelButton.querySelector('[data-icon="at"]')?.getAttribute("width"),
    ).toBe("15");
    expect(thinkingButton.querySelector('[data-icon="spark"]')).toBeTruthy();
    expect(
      thinkingButton
        .querySelector('[data-icon="spark"]')
        ?.getAttribute("width"),
    ).toBe("15");
    expect(folderButton).toBeTruthy();
    expect(folderButton?.querySelectorAll("svg")).toHaveLength(1);
    expect(folderButton?.querySelector('[data-icon="folder"]')).toBeTruthy();
    expect(
      folderButton
        ?.querySelector('[data-icon="folder"]')
        ?.getAttribute("width"),
    ).toBe("15");

    await fireEvent.click(modelButton);
    expect(screen.getByRole("dialog", { name: "模型列表" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "选择思考强度" })).toBeNull();
    expect(
      screen.getByRole("button", { name: /OpenRouter\/o3-mini/ }),
    ).toBeTruthy();
    expect(screen.queryByText("思考", { exact: true })).toBeNull();
    expect(
      screen.queryByText("o3-mini · openrouter · openai/o3-mini"),
    ).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: /OpenRouter\/o3-mini/ }),
    );
    expect(onModelChange).toHaveBeenCalledWith(model);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "模型列表" })).toBeNull(),
    );
    expect(screen.queryByRole("dialog", { name: "选择思考强度" })).toBeNull();

    await fireEvent.click(
      thinkingButton.querySelector("span") ?? thinkingButton,
    );
    expect(screen.queryByRole("dialog", { name: "选择思考强度" })).toBeNull();
    expect(thinkingPicker?.getAttribute("data-expanded")).toBe("true");
    const thinkingSlider = screen.getByRole("slider", {
      name: "选择思考强度",
    }) as HTMLInputElement;
    expect(thinkingPicker?.contains(thinkingSlider)).toBe(true);
    expect(thinkingPicker?.textContent).toContain("低");
    expect(thinkingPicker?.textContent).not.toContain("low");
    expect(thinkingPicker?.textContent).not.toContain("选择思考强度");
    expect(screen.queryByRole("menuitemradio")).toBeNull();
    expect(thinkingSlider.min).toBe("0");
    expect(thinkingSlider.max).toBe("1");
    expect(thinkingSlider.value).toBe("0");
    expect(thinkingSlider.getAttribute("aria-valuetext")).toBe("低");
    expect(
      thinkingPicker?.querySelectorAll(".model-picker__thinking-step"),
    ).toHaveLength(2);

    await fireEvent.input(thinkingSlider, { target: { value: "1" } });
    expect(onThinkingChange).toHaveBeenCalledWith("high");
    expect(thinkingSlider.value).toBe("1");
    expect(thinkingSlider.getAttribute("aria-valuetext")).toBe("高");
    expect(thinkingPicker?.textContent).toContain("高");

    await fireEvent.click(document.body);
    expect(thinkingPicker?.getAttribute("data-expanded")).toBe("false");
    expect(screen.queryByRole("slider", { name: "选择思考强度" })).toBeNull();

    await fireEvent.click(modelButton);
    expect(screen.getByRole("dialog", { name: "模型列表" })).toBeTruthy();
    await fireEvent.click(document.body);
    expect(screen.queryByRole("dialog", { name: "模型列表" })).toBeNull();
  });
});
