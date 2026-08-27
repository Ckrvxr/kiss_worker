import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/ui/app/App";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

const persistedTask = {
  id: "persisted-task",
  title: "恢复的真实任务",
  prompt: "继续恢复这个任务",
  folderPath: "/Users/me/kiss-worker",
  status: "recent" as const,
};

describe("Kiss Worker app shell", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("persists a submitted task before opening its real conversation", async () => {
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
    expect(bridge.saveTask).toHaveBeenCalledWith({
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
  });

  it("opens a persisted conversation from the real sidebar task list", async () => {
    const bridge = createExplicitTestBridge({ tasks: [persistedTask] });
    render(() => <App agentBridge={bridge} />);

    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: persistedTask.title }).length,
      ).toBeGreaterThan(0),
    );
    await fireEvent.click(
      screen.getAllByRole("button", { name: persistedTask.title })[0],
    );

    expect(window.location.pathname).toBe("/conversation/persisted-task");
    expect(
      screen.getByRole("heading", { name: persistedTask.title }),
    ).toBeTruthy();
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
