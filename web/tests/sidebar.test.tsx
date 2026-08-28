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

    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(screen.getByText("Scheduled")).toBeTruthy();
    expect(screen.getByText("Combos")).toBeTruthy();
    expect(screen.queryByText("Plugins")).toBeNull();
    expect(screen.queryByText("组合技")).toBeNull();
    expect(screen.getByText("Settings")).toBeTruthy();
    expect(screen.queryByText("Pinned")).toBeNull();
    expect(screen.getByText("Sessions 会话")).toBeTruthy();
    expect(screen.queryByText("Projects")).toBeNull();
    expect(screen.queryByText("Recents")).toBeNull();
    expect(screen.getAllByText("Polish the home experience")).toHaveLength(1);
  });

  it("keeps chat controls outside the scrollable navigation content", () => {
    renderSidebar();

    const sidebar = screen.getByRole("navigation", {
      name: "Main navigation",
    });
    const fixedControls = sidebar.querySelector(".sidebar__fixed-controls");
    const scrollContent = sidebar.querySelector(".sidebar__scroll-content");

    expect(
      fixedControls?.contains(screen.getByRole("button", { name: "New chat" })),
    ).toBe(true);
    expect(
      fixedControls?.contains(screen.getByRole("button", { name: "Search" })),
    ).toBe(true);
    expect(scrollContent?.contains(screen.getByText("Navigate"))).toBe(true);
    expect(scrollContent?.contains(screen.getByText("Sessions 会话"))).toBe(
      true,
    );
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

  it("collapses to an icon-only navigation and can expand again", async () => {
    renderSidebar();

    const collapseButton = screen.getByRole("button", {
      name: "Collapse sidebar",
    });
    await fireEvent.click(collapseButton);

    expect(
      screen
        .getByRole("navigation", { name: "Main navigation" })
        .getAttribute("data-collapsed"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Expand sidebar" }),
    );
    expect(
      screen.getByRole("button", { name: "Collapse sidebar" }),
    ).toBeTruthy();
  });

  it("calls the new chat action", async () => {
    const onNewChat = vi.fn();

    render(() => <Sidebar onNewChat={onNewChat} />);

    await fireEvent.click(screen.getByRole("button", { name: "New chat" }));

    expect(onNewChat).toHaveBeenCalledOnce();
  });

  it("calls the settings action and marks settings as active", async () => {
    const onSettings = vi.fn();

    render(() => <Sidebar activePage="settings" onSettings={onSettings} />);

    const settingsButton = screen.getByRole("button", { name: "Settings" });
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
      name: "确认删除会话",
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

    await fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const search = screen.getByRole("searchbox", {
      name: "Search",
    });

    await fireEvent.input(search, { target: { value: "research" } });

    expect(
      screen.getAllByText("Sketch a research plan").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Polish the home experience")).toBeNull();
    expect(screen.queryByText("Fix API retry loop")).toBeNull();
    expect(screen.queryByText("Study Sprint")).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "Sessions 会话" })).getByText(
        "Sketch a research plan",
      ),
    ).toBeTruthy();
  });

  it("focuses the search input when search opens", async () => {
    renderSidebar();

    await fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(screen.getByRole("searchbox", { name: "Search" })).toBe(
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
    expect(
      screen.getByRole("button", { name: "Load more sessions" }),
    ).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Load more sessions",
      }),
    );

    expect(
      screen.getAllByText("Connect local providers safely").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Prepare a focused reading list")).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: "Load more sessions" }),
    );

    expect(screen.getByText("Prepare a focused reading list")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Load more sessions" }),
    ).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Load more sessions" }),
    );

    expect(screen.getByText("Review the learning goals")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Load more sessions" }),
    ).toBeNull();
  });

  it("can collapse and expand the task section", async () => {
    renderSidebar();

    const tasks = screen.getByRole("region", { name: "Sessions 会话" });
    const toggle = within(tasks).getByRole("button", {
      name: "Collapse Sessions 会话",
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    await fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(tasks).queryByText("Add project folder flow")).toBeNull();

    await fireEvent.click(
      within(tasks).getByRole("button", { name: "Expand Sessions 会话" }),
    );

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(tasks).getByText("Add project folder flow")).toBeTruthy();
  });

  it("collapses each dynamic sidebar section from its heading control", async () => {
    renderSidebar();

    for (const label of ["Navigate", "Sessions 会话"]) {
      expect(
        screen.getByRole("button", { name: `Collapse ${label}` }),
      ).toBeTruthy();
    }

    const navigateToggle = screen.getByRole("button", {
      name: "Collapse Navigate",
    });
    await fireEvent.click(navigateToggle);

    expect(navigateToggle.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen
        .getByRole("region", { name: "Navigate" })
        .classList.contains("sidebar-section--collapsed"),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Scheduled" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Expand Navigate" }),
    ).toBeTruthy();
  });

  it("resizes with the edge handle and keyboard arrows", async () => {
    renderSidebar();

    const sidebar = screen.getByRole("navigation", {
      name: "Main navigation",
    });
    const resizeHandle = screen.getByRole("separator", {
      name: "Resize sidebar",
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
