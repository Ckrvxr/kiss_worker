import { fireEvent, screen } from "@testing-library/dom";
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
