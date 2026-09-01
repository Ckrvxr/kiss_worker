import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import { HomeView } from "../src/ui/features/home/HomeView";

describe("HomeView", () => {
  it("uses the suggested folder without changing the choose-folder label", async () => {
    const onSessionCreated = vi.fn();
    render(() => (
      <HomeView
        initialFolder="/Users/ckrvxr/Documents/KissWorker"
        onSessionCreated={onSessionCreated}
      />
    ));

    expect(screen.getByText("选择文件夹")).toBeTruthy();
    expect(screen.queryByText("KissWorker")).toBeNull();

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "使用默认文件夹" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    expect(onSessionCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        folderPath: "/Users/ckrvxr/Documents/KissWorker",
      }),
    );
  });

  it("lets users start from a real smart suggestion and hides it when disabled", async () => {
    const onSessionCreated = vi.fn();
    const { unmount } = render(() => (
      <HomeView
        initialFolder="/Users/me/kiss-worker"
        onSessionCreated={onSessionCreated}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "阅读资料并提炼结论" }),
    );
    expect(
      (screen.getByRole("textbox", { name: "任务提示" }) as HTMLTextAreaElement)
        .value,
    ).toBe("阅读资料并提炼结论");

    unmount();
    render(() => (
      <HomeView
        initialFolder="/Users/me/kiss-worker"
        onSessionCreated={onSessionCreated}
        showSmartSuggestions={false}
      />
    ));
    expect(
      screen.queryByRole("button", { name: "阅读资料并提炼结论" }),
    ).toBeNull();
  });

  it("guides a user from choosing a folder to creating a task", async () => {
    const onSessionCreated = vi.fn();
    const picker = {
      pick: vi.fn().mockResolvedValue("/Users/me/kiss-worker"),
    };

    render(() => (
      <HomeView picker={picker} onSessionCreated={onSessionCreated} />
    ));

    expect(
      screen.getByRole("heading", { name: "下午好，准备开始吗？" }),
    ).toBeTruthy();
    const sendButton = screen.getByRole("button", { name: "发送任务" });
    expect(sendButton.hasAttribute("disabled")).toBe(true);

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

    const prompt = screen.getByRole("textbox", { name: "任务提示" });
    await fireEvent.input(prompt, {
      target: { value: "Polish the home experience" },
    });
    expect(sendButton.hasAttribute("disabled")).toBe(false);

    await fireEvent.click(sendButton);

    expect(onSessionCreated).toHaveBeenCalledWith({
      id: expect.any(String),
      title: "Polish the home experience",
      prompt: "Polish the home experience",
      folderPath: "/Users/me/kiss-worker",
      status: "recent",
    });
  });

  it("opens a local directory instead of uploading files when supported", async () => {
    const showDirectoryPicker = vi.fn().mockResolvedValue({
      name: "kiss-worker",
    });
    Object.defineProperty(window, "showDirectoryPicker", {
      configurable: true,
      value: showDirectoryPicker,
    });
    const inputClick = vi.spyOn(HTMLInputElement.prototype, "click");

    try {
      render(() => <HomeView onSessionCreated={vi.fn()} />);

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
      expect(showDirectoryPicker).toHaveBeenCalledOnce();
      expect(inputClick).not.toHaveBeenCalled();
    } finally {
      inputClick.mockRestore();
      delete (window as Window & { showDirectoryPicker?: unknown })
        .showDirectoryPicker;
    }
  });

  it("falls back to the directory input when the browser picker fails", async () => {
    const showDirectoryPicker = vi
      .fn()
      .mockRejectedValue(new Error("browser picker unavailable"));
    Object.defineProperty(window, "showDirectoryPicker", {
      configurable: true,
      value: showDirectoryPicker,
    });
    const inputClick = vi.spyOn(HTMLInputElement.prototype, "click");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      render(() => <HomeView onSessionCreated={vi.fn()} />);

      await fireEvent.click(
        screen.getByRole("button", { name: "打开项目文件夹" }),
      );

      await waitFor(() => expect(inputClick).toHaveBeenCalledOnce());
      expect(showDirectoryPicker).toHaveBeenCalledOnce();
    } finally {
      inputClick.mockRestore();
      consoleError.mockRestore();
      delete (window as Window & { showDirectoryPicker?: unknown })
        .showDirectoryPicker;
    }
  });

  it("auto-grows the prompt and caps it at 50 percent of the viewport", async () => {
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 800,
    });

    try {
      render(() => (
        <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
      ));

      const prompt = screen.getByRole("textbox", { name: "任务提示" });
      let scrollHeight = 180;
      Object.defineProperty(prompt, "scrollHeight", {
        configurable: true,
        get: () => scrollHeight,
      });

      await fireEvent.input(prompt, { target: { value: "第一段任务描述" } });
      expect((prompt as HTMLTextAreaElement).style.height).toBe("180px");
      expect((prompt as HTMLTextAreaElement).style.overflowY).toBe("hidden");

      scrollHeight = 600;
      await fireEvent.input(prompt, { target: { value: "很多很多任务描述" } });
      expect((prompt as HTMLTextAreaElement).style.height).toBe("400px");
      expect((prompt as HTMLTextAreaElement).style.overflowY).toBe("auto");
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
    }
  });

  it("keeps secondary shortcut buttons out of the Home focus path", () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    expect(
      screen.queryByRole("button", { name: "Build a feature" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Plan a research sprint" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Shape an idea" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tidy things up" })).toBeNull();
  });

  it("opens a searchable tools menu and keeps the chosen capability visible", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    const sendButton = screen.getByRole("button", { name: "发送任务" });
    expect(sendButton.closest(".task-composer__topline")).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "打开组合工具" }));

    expect(screen.getByRole("dialog", { name: "打开组合工具" })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "搜索能力" })).toBeTruthy();
    expect(screen.getByText("代码协作")).toBeTruthy();

    await fireEvent.input(screen.getByRole("searchbox", { name: "搜索能力" }), {
      target: { value: "研究" },
    });

    expect(screen.queryByText("代码协作")).toBeNull();
    expect(screen.getByText("研究整理")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "选择能力：研究整理" }),
    );

    expect(screen.queryByRole("dialog", { name: "打开组合工具" })).toBeNull();
    expect(screen.getByText("研究整理")).toBeTruthy();
    expect(screen.getByRole("button", { name: "打开组合工具" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "打开组合工具" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "选择能力：学习拆解" }),
    );

    expect(screen.getByText("学习拆解")).toBeTruthy();
  });

  it("closes the tools menu when clicking outside it", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    await fireEvent.click(screen.getByRole("button", { name: "打开组合工具" }));
    await fireEvent.click(screen.getByRole("searchbox", { name: "搜索能力" }));

    expect(screen.getByRole("dialog", { name: "打开组合工具" })).toBeTruthy();

    await fireEvent.click(document.body);

    expect(screen.queryByRole("dialog", { name: "打开组合工具" })).toBeNull();
  });

  it("removes a selected capability from its capsule", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    await fireEvent.click(screen.getByRole("button", { name: "打开组合工具" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "选择能力：研究整理" }),
    );

    expect(screen.getByText("研究整理")).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "移除能力：研究整理" }),
    );

    expect(
      screen.queryByRole("button", { name: "移除能力：研究整理" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "打开组合工具" })).toBeTruthy();
  });

  it("shows the number of local context files added from the tools menu", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    await fireEvent.click(screen.getByRole("button", { name: "打开组合工具" }));

    const contextInput = document.getElementById("context-input");
    expect(contextInput).toBeTruthy();
    await fireEvent.change(contextInput!, {
      target: {
        files: [
          new File(["notes"], "notes.md", { type: "text/markdown" }),
          new File(["data"], "data.csv", { type: "text/csv" }),
        ],
      },
    });

    expect(screen.getByText("已添加上下文：2 个文件")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "打开组合工具" })).toBeNull();
  });
});
