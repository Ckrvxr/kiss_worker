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
});
