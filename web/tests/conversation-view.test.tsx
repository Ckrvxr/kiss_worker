import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { ConversationView } from "../src/ui/features/conversation/ConversationView";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

const task = {
  id: "task-1",
  title: "Polish the home experience",
  prompt: "Polish the home experience",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

describe("ConversationView", () => {
  it("separates the status light and title into two floating cards", () => {
    const bridge = createExplicitTestBridge({ completePrompt: false });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    const header = screen.getByRole("banner");
    const statusLight = screen.getByRole("status", {
      name: "运行状态：执行中",
    });
    const heading = screen.getByRole("heading", {
      name: "Polish the home experience",
    });

    expect(statusLight.parentElement).toBe(header);
    expect(
      heading.parentElement?.classList.contains(
        "conversation-view__title-card",
      ),
    ).toBe(true);
    expect(header.querySelector(".conversation-view__heading")).toBeNull();
  });

  it("keeps the real conversation header compact", () => {
    const bridge = createExplicitTestBridge({ completePrompt: false });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    const header = screen.getByRole("banner");

    expect(screen.queryByText("LOCAL WORKSPACE")).toBeNull();
    expect(screen.queryByText("Demo mode")).toBeNull();
    expect(within(header).queryByText("kiss-worker")).toBeNull();
    expect(within(header).queryByText("演示对话")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to Home" })).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Polish the home experience" }),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("form", { name: "发送后续消息" })).getByText(
        "kiss-worker",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("选择文件夹")).toBeNull();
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

  it("folds the execution process after a real bridge completion event", async () => {
    const bridge = createExplicitTestBridge({ response: "真实响应" });
    render(() => <ConversationView session={task} agentBridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy();
    });
    expect(screen.getByText("真实响应")).toBeTruthy();
    expect(screen.getByText("已完成 · 0 个步骤")).toBeTruthy();
    expect(screen.queryByText("理解任务")).toBeNull();
    expect(
      screen.getByRole("status", { name: "运行状态：已完成" }),
    ).toBeTruthy();
  });

  it("lets a user reopen a completed execution process", async () => {
    const bridge = createExplicitTestBridge();
    render(() => <ConversationView session={task} agentBridge={bridge} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "展开执行过程" })).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "展开执行过程" }));

    expect(screen.getByRole("button", { name: "收起执行过程" })).toBeTruthy();
  });
});
