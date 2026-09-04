import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/ui/app/App";
import { createExplicitTestBridge } from "./support/test-agent-client";

const persistedSession = {
  id: "persisted-session",
  title: "恢复的真实任务",
  prompt: "继续恢复这个任务",
  folderPath: "/Users/me/kiss",
  status: "recent" as const,
};

describe("Kiss app shell", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    delete window.nativeShell;
  });

  it("starts a native window move from an empty top content area", async () => {
    const beginWindowMove = vi.fn();
    window.nativeShell = { beginWindowMove };
    const bridge = createExplicitTestBridge();
    const { container } = render(() => <App agentBridge={bridge} />);

    await fireEvent.pointerDown(container.querySelector(".app-shell")!, {
      button: 0,
      clientY: 12,
    });

    expect(beginWindowMove).toHaveBeenCalledOnce();
  });

  it("does not start a native window move from an interactive top control", async () => {
    const beginWindowMove = vi.fn();
    window.nativeShell = { beginWindowMove };
    const bridge = createExplicitTestBridge();
    render(() => <App agentBridge={bridge} />);

    await fireEvent.pointerDown(
      screen.getByRole("button", { name: "新对话" }),
      { button: 0, clientY: 12 },
    );

    expect(beginWindowMove).not.toHaveBeenCalled();
  });

  it("marks the app shell for macOS titlebar spacing", () => {
    const originalPlatform = window.navigator.platform;
    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "MacIntel",
    });

    try {
      const bridge = createExplicitTestBridge();
      const { container } = render(() => <App agentBridge={bridge} />);

      expect(
        container
          .querySelector(".app-shell")
          ?.classList.contains("app-shell--macos"),
      ).toBe(true);
    } finally {
      Object.defineProperty(window.navigator, "platform", {
        configurable: true,
        value: originalPlatform,
      });
    }
  });

  it("keeps the default shell spacing off macOS", () => {
    const originalPlatform = window.navigator.platform;
    const originalUserAgent = window.navigator.userAgent;
    Object.defineProperties(window.navigator, {
      platform: { configurable: true, value: "Linux x86_64" },
      userAgent: {
        configurable: true,
        value: "Mozilla/5.0 (X11; Linux x86_64)",
      },
    });

    try {
      const bridge = createExplicitTestBridge();
      const { container } = render(() => <App agentBridge={bridge} />);

      expect(
        container
          .querySelector(".app-shell")
          ?.classList.contains("app-shell--macos"),
      ).toBe(false);
    } finally {
      Object.defineProperties(window.navigator, {
        platform: { configurable: true, value: originalPlatform },
        userAgent: { configurable: true, value: originalUserAgent },
      });
    }
  });

  it("applies an explicit palette and color mode to the app shell", () => {
    const bridge = createExplicitTestBridge();
    const { container } = render(() => (
      <App agentBridge={bridge} initialSettings={{ theme: "blue-dark" }} />
    ));

    const shell = container.querySelector<HTMLElement>(".app-shell");
    expect(shell?.getAttribute("data-theme")).toBe("blue-dark");
    expect(shell?.getAttribute("data-palette")).toBe("blue");
    expect(shell?.getAttribute("data-color-mode")).toBe("dark");
  });

  it("persists a submitted session before opening its real conversation", async () => {
    const bridge = createExplicitTestBridge({
      response: "来自真实桥接层的响应",
    });
    render(() => (
      <App
        agentBridge={bridge}
        folderPicker={{
          pick: async () => "/Users/me/kiss",
        }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "打开项目文件夹" }),
    );
    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "Make the welcome screen friendlier" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() =>
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy(),
    );
    expect(screen.getByRole("log", { name: "对话" })).toBeTruthy();
    expect(window.location.pathname).toMatch(/^\/conversation\//);
    expect(bridge.saveSession).toHaveBeenCalledWith({
      id: expect.any(String),
      title: "Make the welcome screen friendlier",
      prompt: "Make the welcome screen friendlier",
      folderPath: "/Users/me/kiss",
      status: "recent",
    });
    await waitFor(() =>
      expect(screen.getByText("来自真实桥接层的响应")).toBeTruthy(),
    );

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "Add a friendly progress note" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送消息" }));

    expect(screen.getByText("Add a friendly progress note")).toBeTruthy();
    expect(bridge.saveSession).toHaveBeenCalledTimes(1);
  });

  it("uses the bridge's recent creation folder when no folder is selected", async () => {
    const bridge = createExplicitTestBridge({
      suggestedFolder: "/Users/me/recent-project",
    });
    render(() => <App agentBridge={bridge} />);

    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "使用最近项目" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => expect(bridge.saveSession).toHaveBeenCalledOnce());
    expect(bridge.suggestNewSessionFolder).toHaveBeenCalledOnce();
    expect(bridge.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ folderPath: "/Users/me/recent-project" }),
    );
  });

  it("uses the folder from the last created session for the next new chat", async () => {
    const bridge = createExplicitTestBridge({
      suggestedFolder: "/Users/me/initial-project",
    });
    render(() => (
      <App
        agentBridge={bridge}
        folderPicker={{ pick: async () => "/Users/me/created-project" }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "打开项目文件夹" }),
    );
    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "创建第一个会话" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));
    await waitFor(() => expect(bridge.saveSession).toHaveBeenCalledOnce());

    await fireEvent.click(screen.getByRole("button", { name: "新对话" }));
    await fireEvent.input(screen.getByRole("textbox", { name: "任务提示" }), {
      target: { value: "创建第二个会话" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => expect(bridge.saveSession).toHaveBeenCalledTimes(2));
    expect(bridge.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ folderPath: "/Users/me/created-project" }),
    );
  });

  it("opens a persisted conversation from the real sidebar session list", async () => {
    const bridge = createExplicitTestBridge({ sessions: [persistedSession] });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: persistedSession.title }).length,
      ).toBeGreaterThan(0),
    );
    await fireEvent.click(
      screen.getAllByRole("button", { name: persistedSession.title })[0],
    );

    expect(window.location.pathname).toBe("/conversation/persisted-session");
    expect(screen.getByRole("log", { name: "对话" })).toBeTruthy();
  });

  it("restores the most recent session only when cold-start settings request it", async () => {
    const bridge = createExplicitTestBridge({ sessions: [persistedSession] });
    render(() => (
      <App
        agentBridge={bridge}
        initialSettings={{ "start-page": "last-session" }}
      />
    ));

    await waitFor(() => {
      expect(window.location.pathname).toBe("/conversation/persisted-session");
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy();
    });
    expect(bridge.openSession).toHaveBeenCalledWith({
      projectPath: persistedSession.folderPath,
      sessionId: persistedSession.id,
    });
  });

  it("keeps cold-start new session on Home without fabricating a session", async () => {
    const bridge = createExplicitTestBridge({ sessions: [persistedSession] });
    render(() => (
      <App agentBridge={bridge} initialSettings={{ "start-page": "home" }} />
    ));

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "下午好，准备开始吗？" }),
      ).toBeTruthy(),
    );
    expect(window.location.pathname).toBe("/");
    expect(bridge.openSession).not.toHaveBeenCalled();
    expect(bridge.saveSession).not.toHaveBeenCalled();
  });

  it("falls back to Home when the selected recent session cannot be opened", async () => {
    const bridge = createExplicitTestBridge({ sessions: [persistedSession] });
    vi.mocked(bridge.openSession).mockRejectedValue(new Error("missing file"));
    render(() => (
      <App
        agentBridge={bridge}
        initialSettings={{ "start-page": "last-session" }}
      />
    ));

    await waitFor(() => expect(bridge.openSession).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
      expect(
        screen.getByRole("heading", { name: "下午好，准备开始吗？" }),
      ).toBeTruthy();
    });
  });

  it("silently suppresses native context menus outside registered actions", () => {
    const bridge = createExplicitTestBridge();
    render(() => <App agentBridge={bridge} />);

    const contextMenuEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    screen
      .getByRole("textbox", { name: "任务提示" })
      .dispatchEvent(contextMenuEvent);

    expect(contextMenuEvent.defaultPrevented).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("does not switch sessions when right-clicking an inactive session", async () => {
    const currentSession = {
      id: "session-current",
      title: "当前会话",
      prompt: "当前会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    const inactiveSession = {
      id: "session-inactive",
      title: "未选中会话",
      prompt: "未选中会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    window.history.replaceState({}, "", `/conversation/${currentSession.id}`);
    const bridge = createExplicitTestBridge({
      sessions: [currentSession, inactiveSession],
    });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy(),
    );
    await fireEvent.contextMenu(
      within(screen.getByRole("region", { name: "会话" })).getByRole("button", {
        name: inactiveSession.title,
      }),
    );

    expect(window.location.pathname).toBe(`/conversation/${currentSession.id}`);
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("deletes the current session and opens the next sidebar session", async () => {
    const currentSession = {
      id: "session-current",
      title: "当前会话",
      prompt: "当前会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    const nextSession = {
      id: "session-next",
      title: "下一条会话",
      prompt: "下一条会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    window.history.replaceState({}, "", `/conversation/${currentSession.id}`);
    const bridge = createExplicitTestBridge({
      sessions: [currentSession, nextSession],
    });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy(),
    );
    const sessionsRegion = screen.getByRole("region", {
      name: "会话",
    });
    await fireEvent.contextMenu(
      within(sessionsRegion).getByRole("button", {
        name: currentSession.title,
      }),
      { clientX: 180, clientY: 120 },
    );
    await fireEvent.click(screen.getByRole("menuitem", { name: "删除会话" }));
    await fireEvent.click(
      within(
        screen.getByRole("alertdialog", { name: "确认删除会话？" }),
      ).getByRole("button", { name: "删除会话" }),
    );

    await waitFor(() => {
      expect(window.location.pathname).toBe(`/conversation/${nextSession.id}`);
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy();
    });
    expect(bridge.deleteSession).toHaveBeenCalledWith(currentSession.id);
    expect(
      within(sessionsRegion).queryByRole("button", {
        name: currentSession.title,
      }),
    ).toBeNull();
  });

  it("returns to Home after deleting the only session", async () => {
    const onlySession = {
      id: "session-only",
      title: "唯一会话",
      prompt: "唯一会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    window.history.replaceState({}, "", `/conversation/${onlySession.id}`);
    const bridge = createExplicitTestBridge({ sessions: [onlySession] });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy(),
    );
    await fireEvent.contextMenu(
      screen
        .getByRole("region", { name: "会话" })
        .querySelector(
          `[data-session-id="${onlySession.id}"]`,
        ) as HTMLButtonElement,
    );
    await fireEvent.click(screen.getByRole("menuitem", { name: "删除会话" }));
    await fireEvent.click(screen.getByRole("button", { name: "删除会话" }));

    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
      expect(
        screen.getByRole("heading", { name: "下午好，准备开始吗？" }),
      ).toBeTruthy();
    });
    expect(bridge.deleteSession).toHaveBeenCalledWith(onlySession.id);
  });

  it("opens settings from the sidebar and updates the selected entry route", async () => {
    const bridge = createExplicitTestBridge();
    render(() => <App agentBridge={bridge} />);

    await fireEvent.click(screen.getByRole("button", { name: "设置" }));

    expect(window.location.pathname).toBe("/settings/general");
    expect(screen.getByRole("heading", { name: "常规" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "外观" }));

    expect(window.location.pathname).toBe("/settings/appearance");
    expect(screen.getByRole("heading", { name: "外观" })).toBeTruthy();
  });

  it("opens scheduled tasks and the capabilities workspace", async () => {
    const bridge = createExplicitTestBridge();
    render(() => <App agentBridge={bridge} />);

    await fireEvent.click(screen.getByRole("button", { name: "计划" }));

    expect(window.location.pathname).toBe("/scheduled");
    expect(screen.getByRole("heading", { name: "计划任务" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "新建计划任务" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "计划" }).getAttribute("aria-current"),
    ).toBe("page");

    await fireEvent.click(screen.getByRole("button", { name: "能力" }));

    expect(window.location.pathname).toBe("/capabilities");
    expect(screen.getByRole("heading", { name: "能力" })).toBeTruthy();
    expect(screen.getByRole("tablist", { name: "能力分类" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "启用工作方式" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "开发中" })).toBeNull();
    expect(
      screen.getByRole("tab", { name: "连招" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "能力" }).getAttribute("aria-current"),
    ).toBe("page");

    await fireEvent.click(screen.getByRole("button", { name: "统计" }));

    expect(window.location.pathname).toBe("/statistics");
    expect(screen.getByRole("heading", { name: "使用统计" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Token 活动" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "模型用量" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "统计" }).getAttribute("aria-current"),
    ).toBe("page");
  });

  it("keeps persisted session order stable when switching sessions", async () => {
    const firstSession = {
      id: "session-first",
      title: "第一个会话",
      prompt: "第一个会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    const secondSession = {
      id: "session-second",
      title: "第二个会话",
      prompt: "第二个会话的问题",
      folderPath: "/Users/me/kiss",
      status: "recent" as const,
    };
    const bridge = createExplicitTestBridge({
      sessions: [firstSession, secondSession],
    });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: secondSession.title }),
      ).toBeTruthy(),
    );
    const sessionsRegion = screen.getByRole("region", {
      name: "会话",
    });
    const sessionOrder = () =>
      Array.from(
        sessionsRegion.querySelectorAll<HTMLButtonElement>(
          ".sidebar-link--subtle",
        ),
      ).map((button) => button.getAttribute("aria-label"));

    expect(sessionOrder()).toEqual([firstSession.title, secondSession.title]);
    await fireEvent.click(
      within(sessionsRegion).getByRole("button", {
        name: secondSession.title,
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("log", { name: "对话" })).toBeTruthy(),
    );

    expect(sessionOrder()).toEqual([firstSession.title, secondSession.title]);
    expect(bridge.saveSession).not.toHaveBeenCalled();
  });

  it("does not fabricate a conversation for an unknown route", async () => {
    window.history.replaceState({}, "", "/conversation/missing-task");
    const bridge = createExplicitTestBridge();

    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "会话不可用" })).toBeTruthy(),
    );
    expect(screen.queryByText("missing task")).toBeNull();
  });
});
