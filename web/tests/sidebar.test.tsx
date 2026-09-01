import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { SessionRecord } from "../src/ui/features/home/task-state";
import { Sidebar } from "../src/ui/features/shell/Sidebar";

function session(
  title: string,
  folderPath = "/Users/me/kiss-worker",
): SessionRecord {
  return {
    id: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    title,
    prompt: title,
    folderPath,
    status: "recent",
  };
}

const sidebarTasks = [
  session("Polish the home experience"),
  session("Review the local-first architecture"),
  session("Add project folder flow"),
  session("Design a friendly local-first workspace for everyday agent work"),
  session("Connect local providers safely"),
  session("Prepare the first public release"),
  session("Fix API retry loop"),
  session("Sketch a research plan", "/Users/me/study-sprint"),
  session("Organize this week's notes", "/Users/me/study-sprint"),
  session("Summarize the paper collection", "/Users/me/study-sprint"),
  session("Build a spaced repetition routine", "/Users/me/study-sprint"),
  session("Prepare a focused reading list", "/Users/me/study-sprint"),
  session("Review the learning goals", "/Users/me/study-sprint"),
];

function renderSidebar() {
  return render(() => <Sidebar sessions={sidebarTasks} />);
}

describe("Sidebar", () => {
  it("shows one flat persisted task list when expanded", () => {
    renderSidebar();

    expect(screen.getByRole("navigation", { name: "主导航" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "新对话" })).toBeTruthy();
    expect(screen.getByText("计划")).toBeTruthy();
    expect(screen.getByText("能力")).toBeTruthy();
    expect(screen.getByText("统计")).toBeTruthy();
    expect(screen.getByText("设置")).toBeTruthy();
    expect(screen.queryByText("Pinned")).toBeNull();
    expect(screen.getByText("会话")).toBeTruthy();
    expect(screen.queryByText("Projects")).toBeNull();
    expect(screen.queryByText("Recents")).toBeNull();
    expect(screen.getAllByText("Polish the home experience")).toHaveLength(1);
  });

  it("keeps chat controls outside the scrollable navigation content", () => {
    renderSidebar();

    const sidebar = screen.getByRole("navigation", {
      name: "主导航",
    });
    const fixedControls = sidebar.querySelector(".sidebar__fixed-controls");
    const scrollContent = sidebar.querySelector(".sidebar__scroll-content");

    expect(
      fixedControls?.contains(screen.getByRole("button", { name: "新对话" })),
    ).toBe(true);
    expect(
      fixedControls?.contains(screen.getByRole("button", { name: "搜索" })),
    ).toBe(true);
    expect(scrollContent?.contains(screen.getByText("导航"))).toBe(true);
    expect(scrollContent?.contains(screen.getByText("会话"))).toBe(true);
  });

  it("keeps icons fixed when task labels are long", () => {
    const longTitle =
      "这是一条非常长的任务名称，用来验证侧栏省略不会挤压左侧图标";
    render(() => <Sidebar sessions={[session(longTitle)]} />);

    const taskButton = screen.getByRole("button", { name: longTitle });
    const icon = taskButton.querySelector("svg");
    const label = taskButton.querySelector(".sidebar-link__label");

    expect(icon?.getAttribute("width")).toBe("18");
    expect(icon?.getAttribute("height")).toBe("18");
    expect(label?.textContent).toContain("这是一条非常长的任务名称");
  });

  it("uses the capabilities icon for the capabilities navigation item", () => {
    renderSidebar();

    const capabilitiesButton = screen.getByRole("button", { name: "能力" });

    expect(capabilitiesButton.querySelector("svg")?.dataset.icon).toBe(
      "sparkle-highlight",
    );
  });

  it("places statistics below capabilities and uses the analytics icon", () => {
    renderSidebar();

    const navigation = screen.getByRole("region", { name: "导航" });
    const links = Array.from(
      navigation.querySelectorAll<HTMLButtonElement>(".sidebar-link"),
    );

    expect(links.map((link) => link.textContent?.trim())).toEqual([
      "计划",
      "能力",
      "统计",
      "设置",
    ]);
    expect(
      screen.getByRole("button", { name: "统计" }).querySelector("svg")?.dataset
        .icon,
    ).toBe("brand-google-analytics");
  });

  it("collapses to an icon-only navigation and can expand again", async () => {
    renderSidebar();

    const collapseButton = screen.getByRole("button", {
      name: "收起侧栏",
    });
    await fireEvent.click(collapseButton);

    expect(
      screen
        .getByRole("navigation", { name: "主导航" })
        .getAttribute("data-collapsed"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "展开侧栏" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "展开侧栏" }));
    expect(screen.getByRole("button", { name: "收起侧栏" })).toBeTruthy();
  });

  it("hides load more while the sidebar is collapsed", async () => {
    renderSidebar();

    expect(screen.getByRole("button", { name: "加载更多" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "收起侧栏" }));

    expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "展开侧栏" }));

    expect(screen.getByRole("button", { name: "加载更多" })).toBeTruthy();
  });

  it("calls the new chat action", async () => {
    const onNewChat = vi.fn();

    render(() => <Sidebar onNewChat={onNewChat} />);

    await fireEvent.click(screen.getByRole("button", { name: "新对话" }));

    expect(onNewChat).toHaveBeenCalledOnce();
  });

  it("calls the settings action and marks settings as active", async () => {
    const onSettings = vi.fn();

    render(() => <Sidebar activePage="settings" onSettings={onSettings} />);

    const settingsButton = screen.getByRole("button", { name: "设置" });
    await fireEvent.click(settingsButton);

    expect(onSettings).toHaveBeenCalledOnce();
    expect(settingsButton.getAttribute("aria-current")).toBe("page");
    expect(settingsButton.classList.contains("sidebar-link--active")).toBe(
      true,
    );
  });

  it("calls the session action with the persisted session", async () => {
    const onSessionSelect = vi.fn();

    render(() => (
      <Sidebar sessions={sidebarTasks} onSessionSelect={onSessionSelect} />
    ));

    await fireEvent.click(
      screen.getAllByRole("button", {
        name: "Polish the home experience",
      })[0],
    );

    expect(onSessionSelect).toHaveBeenCalledWith(sidebarTasks[0]);
  });

  it("renders the selected lifecycle indicators for persisted sessions", () => {
    const sessions = [
      {
        ...session("Running"),
        executionState: "running" as const,
      },
      {
        ...session("Completed"),
        attentionState: "completed" as const,
      },
      {
        ...session("Error"),
        attentionState: "error" as const,
      },
      {
        ...session("Interrupted"),
        attentionState: "interrupted" as const,
      },
      {
        ...session("Unknown"),
        attentionState: "unknown" as const,
      },
    ];

    render(() => <Sidebar sessions={sessions} />);

    expect(
      document.querySelector(".sidebar-session-indicator--running")
        ?.textContent,
    ).toBe("◉");
    expect(
      document.querySelector(".sidebar-session-indicator--completed")
        ?.textContent,
    ).toBe("✓");
    expect(
      document.querySelector(".sidebar-session-indicator--error")?.textContent,
    ).toBe("!");
    expect(
      document.querySelector(".sidebar-session-indicator--interrupted")
        ?.textContent,
    ).toBe("—");
    expect(document.querySelector(".sidebar-session-indicator--unknown")).toBe(
      null,
    );

    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    expect(
      document.querySelector(".sidebar-session-indicator--unknown")
        ?.textContent,
    ).toBe("?");
  });

  it("uses one context-menu component for deletion and confirmation", async () => {
    const onSessionDelete = vi.fn(async () => undefined);
    render(() => (
      <Sidebar sessions={sidebarTasks} onSessionDelete={onSessionDelete} />
    ));

    const target = screen.getByRole("button", {
      name: sidebarTasks[0].title,
    });
    await fireEvent.contextMenu(target, { clientX: 160, clientY: 120 });

    const menu = screen.getByRole("menu");
    expect(screen.getByRole("menuitem", { name: "删除会话" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("menuitem", { name: "删除会话" }));

    const confirmation = screen.getByRole("alertdialog", {
      name: "确认删除会话？",
    });
    expect(confirmation).toBe(menu);
    await fireEvent.click(
      within(confirmation).getByRole("button", { name: "删除会话" }),
    );
    expect(onSessionDelete).toHaveBeenCalledWith(sidebarTasks[0]);
  });

  it("dismisses the context menu with Escape", async () => {
    renderSidebar();

    await fireEvent.contextMenu(
      screen.getByRole("button", { name: sidebarTasks[0].title }),
    );
    expect(screen.getByRole("menu")).toBeTruthy();

    await fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps the context menu inside the viewport near the bottom-right edge", async () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("context-menu")) {
          return {
            bottom: 390,
            height: 100,
            left: 290,
            right: 480,
            top: 290,
            width: 190,
            x: 290,
            y: 290,
            toJSON: () => undefined,
          } as DOMRect;
        }
        return {
          bottom: 0,
          height: 0,
          left: 0,
          right: 0,
          top: 0,
          width: 0,
          x: 0,
          y: 0,
          toJSON: () => undefined,
        } as DOMRect;
      });
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 300,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 300,
    });

    try {
      renderSidebar();
      await fireEvent.contextMenu(
        screen.getByRole("button", { name: sidebarTasks[0].title }),
        { clientX: 290, clientY: 290 },
      );

      await waitFor(() => {
        const menu = screen.getByRole("menu");
        expect(menu.getAttribute("style")).toContain("left: 102px");
        expect(menu.getAttribute("style")).toContain("top: 192px");
      });
    } finally {
      bounds.mockRestore();
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalWidth,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalHeight,
      });
    }
  });

  it("filters persisted tasks from the sidebar search", async () => {
    renderSidebar();

    await fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    const search = screen.getByRole("searchbox", {
      name: "搜索",
    });

    await fireEvent.input(search, { target: { value: "research" } });

    expect(
      screen.getAllByText("Sketch a research plan").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Polish the home experience")).toBeNull();
    expect(screen.queryByText("Fix API retry loop")).toBeNull();
    expect(screen.queryByText("Study Sprint")).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "会话" })).getByText(
        "Sketch a research plan",
      ),
    ).toBeTruthy();
  });

  it("focuses the search input when search opens", async () => {
    renderSidebar();

    await fireEvent.click(screen.getByRole("button", { name: "搜索" }));

    expect(screen.getByRole("searchbox", { name: "搜索" })).toBe(
      document.activeElement,
    );
  });

  it("shows tasks flat and loads four more at a time", async () => {
    renderSidebar();

    expect(
      screen.getAllByText("Add project folder flow").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(
        "Design a friendly local-first workspace for everyday agent work",
      ).length,
    ).toBeTruthy();
    expect(screen.queryByText("Connect local providers safely")).toBeNull();
    expect(screen.queryByText("Prepare a focused reading list")).toBeNull();
    expect(screen.getByRole("button", { name: "加载更多" })).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", {
        name: "加载更多",
      }),
    );

    expect(
      screen.getAllByText("Connect local providers safely").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Prepare a focused reading list")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "加载更多" }));

    expect(screen.getByText("Prepare a focused reading list")).toBeTruthy();
    expect(screen.getByRole("button", { name: "加载更多" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "加载更多" }));

    expect(screen.getByText("Review the learning goals")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull();
  });

  it("can collapse and expand the task section", async () => {
    renderSidebar();

    const tasks = screen.getByRole("region", { name: "会话" });
    const toggle = within(tasks).getByRole("button", {
      name: "收起会话",
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    await fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(tasks).queryByText("Add project folder flow")).toBeNull();

    await fireEvent.click(
      within(tasks).getByRole("button", { name: "展开会话" }),
    );

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(tasks).getByText("Add project folder flow")).toBeTruthy();
  });

  it("collapses each dynamic sidebar section from its heading control", async () => {
    renderSidebar();

    for (const label of ["导航", "会话"]) {
      expect(screen.getByRole("button", { name: `收起${label}` })).toBeTruthy();
    }

    const navigateToggle = screen.getByRole("button", {
      name: "收起导航",
    });
    await fireEvent.click(navigateToggle);

    expect(navigateToggle.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen
        .getByRole("region", { name: "导航" })
        .classList.contains("sidebar-section--collapsed"),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "计划" })).toBeNull();
    expect(screen.getByRole("button", { name: "展开导航" })).toBeTruthy();
  });

  it("resizes with the edge handle and keyboard arrows", async () => {
    renderSidebar();

    const sidebar = screen.getByRole("navigation", {
      name: "主导航",
    });
    const resizeHandle = screen.getByRole("separator", {
      name: "调整侧栏宽度",
    });

    expect(sidebar.getAttribute("style")).toContain("--sidebar-width: 260px");

    await fireEvent.pointerDown(resizeHandle, {
      clientX: 260,
      button: 0,
      pointerId: 1,
    });
    expect(sidebar.getAttribute("data-resizing")).toBe("true");

    await fireEvent.pointerMove(window, {
      clientX: 340,
      pointerId: 1,
    });
    await fireEvent.pointerUp(window, { pointerId: 1 });

    expect(sidebar.getAttribute("style")).toContain("--sidebar-width: 340px");
    expect(sidebar.getAttribute("data-resizing")).toBe("false");

    await fireEvent.keyDown(resizeHandle, { key: "ArrowLeft" });
    expect(sidebar.getAttribute("style")).toContain("--sidebar-width: 324px");
  });
});
