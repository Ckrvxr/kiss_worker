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

    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "使用默认文件夹" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    expect(onSessionCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        folderPath: "/Users/ckrvxr/Documents/KissWorker",
      }),
    );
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
    const sendButton = screen.getByRole("button", { name: "Send task" });
    expect(sendButton.hasAttribute("disabled")).toBe(true);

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

    const prompt = screen.getByRole("textbox", { name: "Task prompt" });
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
        screen.getByRole("button", { name: "Open project folder" }),
      );

      await waitFor(() =>
        expect(
          screen.getByRole("button", {
            name: "Selected project folder: kiss-worker",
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

      const prompt = screen.getByRole("textbox", { name: "Task prompt" });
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

    const sendButton = screen.getByRole("button", { name: "Send task" });
    expect(sendButton.closest(".task-composer__topline")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Open composer tools" }),
    );

    expect(screen.getByRole("dialog", { name: "Composer tools" })).toBeTruthy();
    expect(
      screen.getByRole("searchbox", { name: "Search capabilities" }),
    ).toBeTruthy();
    expect(screen.getByText("代码协作")).toBeTruthy();

    await fireEvent.input(
      screen.getByRole("searchbox", { name: "Search capabilities" }),
      { target: { value: "研究" } },
    );

    expect(screen.queryByText("代码协作")).toBeNull();
    expect(screen.getByText("研究整理")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Choose capability: 研究整理" }),
    );

    expect(screen.queryByRole("dialog", { name: "Composer tools" })).toBeNull();
    expect(screen.getByText("研究整理")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Open composer tools" }),
    ).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Open composer tools" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Choose capability: 学习拆解" }),
    );

    expect(screen.getByText("学习拆解")).toBeTruthy();
  });

  it("closes the tools menu when clicking outside it", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Open composer tools" }),
    );
    await fireEvent.click(
      screen.getByRole("searchbox", { name: "Search capabilities" }),
    );

    expect(screen.getByRole("dialog", { name: "Composer tools" })).toBeTruthy();

    await fireEvent.click(document.body);

    expect(screen.queryByRole("dialog", { name: "Composer tools" })).toBeNull();
  });

  it("removes a selected capability from its capsule", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Open composer tools" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Choose capability: 研究整理" }),
    );

    expect(screen.getByText("研究整理")).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "Remove capability: 研究整理" }),
    );

    expect(
      screen.queryByRole("button", { name: "Remove capability: 研究整理" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open composer tools" }),
    ).toBeTruthy();
  });

  it("shows the number of local context files added from the tools menu", async () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onSessionCreated={vi.fn()} />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Open composer tools" }),
    );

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
    expect(screen.queryByRole("dialog", { name: "Composer tools" })).toBeNull();
  });
});
