import { fireEvent, screen, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationView } from "../src/ui/features/conversation/ConversationView";

const task = {
  id: "task-1",
  title: "Polish the home experience",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

describe("ConversationView", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the conversation header compact", () => {
    render(() => <ConversationView task={task} />);

    const header = screen.getByRole("banner");

    expect(screen.queryByText("LOCAL WORKSPACE")).toBeNull();
    expect(screen.queryByText("Demo mode")).toBeNull();
    expect(within(header).queryByText("kiss-worker")).toBeNull();
    expect(within(header).queryByText("演示对话")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to Home" })).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Polish the home experience" }),
    ).toBeTruthy();
    const statusLight = screen.getByRole("status", {
      name: "运行状态：执行中",
    });
    expect(
      statusLight.querySelectorAll(".conversation-status-light__bulb"),
    ).toHaveLength(3);
    expect(
      statusLight.classList.contains("conversation-status-light--running"),
    ).toBe(true);
  });

  it("shows the execution process while running and folds it after completion", async () => {
    vi.useFakeTimers();
    render(() => <ConversationView task={task} />);

    expect(
      screen.getByRole("button", { name: "Collapse execution process" }),
    ).toBeTruthy();
    expect(screen.getByText("理解任务")).toBeTruthy();

    await vi.runAllTimersAsync();

    expect(
      screen.getByRole("button", { name: "Expand execution process" }),
    ).toBeTruthy();
    expect(screen.queryByText("理解任务")).toBeNull();
    expect(screen.getByText("已完成 · 3 个步骤")).toBeTruthy();
    const statusLight = screen.getByRole("status", {
      name: "运行状态：已完成",
    });
    expect(
      statusLight.classList.contains("conversation-status-light--completed"),
    ).toBe(true);
  });

  it("lets a user reopen a completed execution process", async () => {
    vi.useFakeTimers();
    render(() => <ConversationView task={task} />);
    await vi.runAllTimersAsync();

    await fireEvent.click(
      screen.getByRole("button", { name: "Expand execution process" }),
    );

    expect(screen.getByText("思考")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Collapse execution process" }),
    ).toBeTruthy();
  });
});
