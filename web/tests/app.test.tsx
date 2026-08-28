import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/ui/app/App";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

const persistedSession = {
  id: "persisted-session",
  title: "恢复的真实任务",
  prompt: "继续恢复这个任务",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

describe("Kiss Worker app shell", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("persists a submitted session before opening its real conversation", async () => {
    const bridge = createExplicitTestBridge({
      response: "来自真实桥接层的响应",
    });
    render(() => (
      <App
        agentBridge={bridge}
        folderPicker={{
          pick: async () => "/Users/me/kiss-worker",
        }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Open project folder" }),
    );
    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      {
        target: { value: "Make the welcome screen friendlier" },
      },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          name: "Make the welcome screen friendlier",
        }),
      ).toBeTruthy(),
    );
    expect(screen.getByRole("log", { name: "Conversation" })).toBeTruthy();
    expect(window.location.pathname).toMatch(/^\/conversation\//);
    expect(bridge.saveSession).toHaveBeenCalledWith({
      id: expect.any(String),
      title: "Make the welcome screen friendlier",
      prompt: "Make the welcome screen friendlier",
      folderPath: "/Users/me/kiss-worker",
      status: "recent",
    });
    await waitFor(() =>
      expect(screen.getByText("来自真实桥接层的响应")).toBeTruthy(),
    );

    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "Add a friendly progress note" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(screen.getByText("Add a friendly progress note")).toBeTruthy();
    expect(bridge.saveSession).toHaveBeenCalledTimes(1);
  });

  it("uses the bridge's recent creation folder when no folder is selected", async () => {
    const bridge = createExplicitTestBridge({
      suggestedFolder: "/Users/me/recent-project",
    });
    render(() => <App agentBridge={bridge} />);

    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "使用最近项目" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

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
      screen.getByRole("button", { name: "Open project folder" }),
    );
    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "创建第一个会话" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));
    await waitFor(() => expect(bridge.saveSession).toHaveBeenCalledOnce());

    await fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "创建第二个会话" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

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
    expect(
      screen.getByRole("heading", { name: persistedSession.title }),
    ).toBeTruthy();
  });

  it("silently suppresses native context menus outside registered actions", () => {
    const bridge = createExplicitTestBridge();
    render(() => <App agentBridge={bridge} />);

    const contextMenuEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    screen
      .getByRole("textbox", { name: "Task prompt" })
      .dispatchEvent(contextMenuEvent);

    expect(contextMenuEvent.defaultPrevented).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("does not switch sessions when right-clicking an inactive session", async () => {
    const currentSession = {
      id: "session-current",
      title: "当前会话",
      prompt: "当前会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const inactiveSession = {
      id: "session-inactive",
      title: "未选中会话",
      prompt: "未选中会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    window.history.replaceState({}, "", `/conversation/${currentSession.id}`);
    const bridge = createExplicitTestBridge({
      sessions: [currentSession, inactiveSession],
    });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: currentSession.title }),
      ).toBeTruthy(),
    );
    await fireEvent.contextMenu(
      within(screen.getByRole("region", { name: "Sessions 会话" })).getByRole(
        "button",
        { name: inactiveSession.title },
      ),
    );

    expect(window.location.pathname).toBe(`/conversation/${currentSession.id}`);
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("deletes the current session and opens the next sidebar session", async () => {
    const currentSession = {
      id: "session-current",
      title: "当前会话",
      prompt: "当前会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    const nextSession = {
      id: "session-next",
      title: "下一条会话",
      prompt: "下一条会话的问题",
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    window.history.replaceState({}, "", `/conversation/${currentSession.id}`);
    const bridge = createExplicitTestBridge({
      sessions: [currentSession, nextSession],
    });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: currentSession.title }),
      ).toBeTruthy(),
    );
    const sessionsRegion = screen.getByRole("region", {
      name: "Sessions 会话",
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
        screen.getByRole("alertdialog", { name: "确认删除会话" }),
      ).getByRole("button", { name: "删除会话" }),
    );

    await waitFor(() => {
      expect(window.location.pathname).toBe(`/conversation/${nextSession.id}`);
      expect(
        screen.getByRole("heading", { name: nextSession.title }),
      ).toBeTruthy();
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
      folderPath: "/Users/me/kiss-worker",
      status: "recent" as const,
    };
    window.history.replaceState({}, "", `/conversation/${onlySession.id}`);
    const bridge = createExplicitTestBridge({ sessions: [onlySession] });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: onlySession.title }),
      ).toBeTruthy(),
    );
    await fireEvent.contextMenu(
      screen
        .getByRole("region", { name: "Sessions 会话" })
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

    await fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    expect(window.location.pathname).toBe("/settings/general");
    expect(screen.getByRole("heading", { name: "设置 · 常规" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "外观" }));

    expect(window.location.pathname).toBe("/settings/appearance");
    expect(screen.getByRole("heading", { name: "设置 · 外观" })).toBeTruthy();
  });

  it("keeps persisted session order stable when switching sessions", async () => {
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
      name: "Sessions 会话",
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
      expect(
        screen.getByRole("heading", { name: secondSession.title }),
      ).toBeTruthy(),
    );

    expect(sessionOrder()).toEqual([firstSession.title, secondSession.title]);
    expect(bridge.saveSession).not.toHaveBeenCalled();
  });

  it("does not fabricate a conversation for an unknown route", async () => {
    window.history.replaceState({}, "", "/conversation/missing-task");
    const bridge = createExplicitTestBridge();

    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Conversation unavailable" }),
      ).toBeTruthy(),
    );
    expect(screen.queryByText("missing task")).toBeNull();
  });
});
