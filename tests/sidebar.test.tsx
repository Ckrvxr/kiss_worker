import { fireEvent, screen, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import { Sidebar } from "../src/ui/features/shell/Sidebar";

describe("Sidebar", () => {
  it("shows the app navigation and task groups when expanded", () => {
    render(() => <Sidebar />);

    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(screen.getByText("Scheduled")).toBeTruthy();
    expect(screen.getByText("Plugins")).toBeTruthy();
    expect(screen.getByText("Settings")).toBeTruthy();
    expect(screen.getByText("Pinned")).toBeTruthy();
    expect(screen.getByText("Projects")).toBeTruthy();
    expect(screen.getByText("Recents")).toBeTruthy();
    expect(screen.getAllByText("Kiss Worker").length).toBeGreaterThan(0);
    expect(screen.getByText("Polish the home experience")).toBeTruthy();
    expect(screen.queryByText("Local workspace")).toBeNull();
    expect(screen.queryByText("Ready to explore")).toBeNull();
  });

  it("keeps chat controls outside the scrollable navigation content", () => {
    render(() => <Sidebar />);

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
    render(() => (
      <Sidebar
        recentTasks={[
          "这是一条非常长的任务名称，用来验证侧栏省略不会挤压左侧图标",
        ]}
      />
    ));

    const recentTask = screen.getByRole("button", {
      name: "这是一条非常长的任务名称，用来验证侧栏省略不会挤压左侧图标",
    });
    const icon = recentTask.querySelector("svg");
    const label = recentTask.querySelector(".sidebar-link__label");

    expect(icon?.getAttribute("width")).toBe("18");
    expect(icon?.getAttribute("height")).toBe("18");
    expect(label?.textContent).toContain("这是一条非常长的任务名称");
  });

  it("collapses to an icon-only navigation and can expand again", async () => {
    render(() => <Sidebar />);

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

  it("calls the conversation action for a selected sidebar item", async () => {
    const onConversationSelect = vi.fn();

    render(() => <Sidebar onConversationSelect={onConversationSelect} />);

    await fireEvent.click(
      screen.getByRole("button", { name: "Polish the home experience" }),
    );

    expect(onConversationSelect).toHaveBeenCalledWith(
      "Polish the home experience",
    );
  });

  it("filters conversation groups from the sidebar search", async () => {
    render(() => <Sidebar />);

    await fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const search = screen.getByRole("searchbox", {
      name: "Search",
    });

    await fireEvent.input(search, { target: { value: "research" } });

    expect(screen.getByText("Sketch a research plan")).toBeTruthy();
    expect(screen.queryByText("Polish the home experience")).toBeNull();
    expect(screen.queryByText("Fix API retry loop")).toBeNull();
    expect(screen.queryByText("Kiss Worker roadmap")).toBeNull();
    expect(screen.queryByText("Study sprint")).toBeNull();
  });

  it("focuses the search input when search opens", async () => {
    render(() => <Sidebar />);

    await fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(screen.getByRole("searchbox", { name: "Search" })).toBe(
      document.activeElement,
    );
  });

  it("nests project conversations and loads four more at a time", async () => {
    render(() => <Sidebar />);

    expect(screen.getByText("Polish the Home workspace")).toBeTruthy();
    expect(
      screen.getByText(
        "Design a friendly local-first workspace for everyday agent work",
      ),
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
        name: "Load more conversations in Study sprint",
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

    expect(screen.getByText("Connect local providers safely")).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "Load more conversations in Kiss Worker",
      }),
    ).toBeNull();
  });

  it("can collapse and expand a project conversation group", async () => {
    render(() => <Sidebar />);

    const projects = screen.getByRole("region", { name: "Projects" });
    const project = within(projects).getByRole("button", {
      name: "Kiss Worker",
    });
    expect(project.getAttribute("aria-expanded")).toBe("true");

    await fireEvent.click(project);

    expect(project.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Polish the Home workspace")).toBeNull();

    await fireEvent.click(project);

    expect(project.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Polish the Home workspace")).toBeTruthy();
  });

  it("collapses each sidebar section from its heading control", async () => {
    render(() => <Sidebar />);

    for (const label of ["Navigate", "Pinned", "Projects", "Recents"]) {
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
    render(() => <Sidebar />);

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
