import { fireEvent, screen, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { TaskRecord } from "../src/ui/features/home/task-state";
import { Sidebar } from "../src/ui/features/shell/Sidebar";

function task(title: string, folderPath = "/Users/me/kiss-worker"): TaskRecord {
  return {
    id: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    title,
    prompt: title,
    folderPath,
    status: "recent",
  };
}

const sidebarTasks = [
  task("Polish the home experience"),
  task("Review the local-first architecture"),
  task("Add project folder flow"),
  task("Design a friendly local-first workspace for everyday agent work"),
  task("Connect local providers safely"),
  task("Prepare the first public release"),
  task("Fix API retry loop"),
  task("Sketch a research plan", "/Users/me/study-sprint"),
  task("Organize this week's notes", "/Users/me/study-sprint"),
  task("Summarize the paper collection", "/Users/me/study-sprint"),
  task("Build a spaced repetition routine", "/Users/me/study-sprint"),
  task("Prepare a focused reading list", "/Users/me/study-sprint"),
  task("Review the learning goals", "/Users/me/study-sprint"),
];

function renderSidebar() {
  return render(() => <Sidebar tasks={sidebarTasks} />);
}

describe("Sidebar", () => {
  it("shows only persisted task groups when expanded", () => {
    renderSidebar();

    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(screen.getByText("Scheduled")).toBeTruthy();
    expect(screen.getByText("Plugins")).toBeTruthy();
    expect(screen.getByText("Settings")).toBeTruthy();
    expect(screen.queryByText("Pinned")).toBeNull();
    expect(screen.getByText("Projects")).toBeTruthy();
    expect(screen.getByText("Recents")).toBeTruthy();
    expect(screen.getAllByText("Kiss Worker").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Polish the home experience").length,
    ).toBeGreaterThan(0);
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
    expect(scrollContent?.contains(screen.getByText("Recents"))).toBe(true);
  });

  it("keeps icons fixed when task labels are long", () => {
    const longTitle =
      "这是一条非常长的任务名称，用来验证侧栏省略不会挤压左侧图标";
    render(() => <Sidebar tasks={[task(longTitle)]} />);

    const recentTask = screen
      .getAllByRole("button", { name: longTitle })
      .at(-1)!;
    const icon = recentTask.querySelector("svg");
    const label = recentTask.querySelector(".sidebar-link__label");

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

  it("calls the conversation action with the persisted task", async () => {
    const onConversationSelect = vi.fn();

    render(() => (
      <Sidebar
        tasks={sidebarTasks}
        onConversationSelect={onConversationSelect}
      />
    ));

    await fireEvent.click(
      screen.getAllByRole("button", {
        name: "Polish the home experience",
      })[0],
    );

    expect(onConversationSelect).toHaveBeenCalledWith(sidebarTasks[0]);
  });

  it("filters persisted conversation groups from the sidebar search", async () => {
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
    expect(screen.getByText("Study Sprint")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Projects" })).queryByText(
        "Kiss Worker",
      ),
    ).toBeNull();
  });

  it("focuses the search input when search opens", async () => {
    renderSidebar();

    await fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(screen.getByRole("searchbox", { name: "Search" })).toBe(
      document.activeElement,
    );
  });

  it("nests project conversations and loads four more at a time", async () => {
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
      screen.getByRole("button", {
        name: "Load more conversations in Kiss Worker",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Load more conversations in Study Sprint",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Load more recent conversations" }),
    ).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Load more conversations in Kiss Worker",
      }),
    );

    expect(
      screen.getAllByText("Connect local providers safely").length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", {
        name: "Load more conversations in Kiss Worker",
      }),
    ).toBeNull();
  });

  it("can collapse and expand a project conversation group", async () => {
    renderSidebar();

    const projects = screen.getByRole("region", { name: "Projects" });
    const project = within(projects).getByRole("button", {
      name: "Kiss Worker",
    });
    const projectContainer = project.closest(".sidebar-project") as HTMLElement;
    expect(project.getAttribute("aria-expanded")).toBe("true");

    await fireEvent.click(project);

    expect(project.getAttribute("aria-expanded")).toBe("false");
    expect(
      within(projectContainer).queryByText("Add project folder flow"),
    ).toBeNull();

    await fireEvent.click(project);

    expect(project.getAttribute("aria-expanded")).toBe("true");
    expect(
      within(projectContainer).getByText("Add project folder flow"),
    ).toBeTruthy();
  });

  it("collapses each dynamic sidebar section from its heading control", async () => {
    renderSidebar();

    for (const label of ["Navigate", "Projects", "Recents"]) {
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
