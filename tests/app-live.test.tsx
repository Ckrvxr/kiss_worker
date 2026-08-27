import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { AgentBridge, AgentEvent } from "../src/bridge/agent-contract";
import { App } from "../src/ui/app/App";

function createBridge(): AgentBridge {
  const listeners = new Set<(event: AgentEvent) => void>();
  return {
    openProjectSession: vi.fn(async ({ projectPath }) => ({
      sessionId: "session-app",
      projectPath,
      state: "ready" as const,
    })),
    prompt: vi.fn(async ({ sessionId }) => {
      for (const listener of listeners) {
        listener({ type: "agent_start", sessionId });
        listener({
          type: "text_delta",
          sessionId,
          delta: "App received Pi output",
        });
        listener({ type: "agent_end", sessionId });
      }
    }),
    abort: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

describe("App with AgentBridge", () => {
  it("routes a Home task into a real project session", async () => {
    const bridge = createBridge();
    render(() => (
      <App
        agentBridge={bridge}
        folderPicker={{ pick: async () => "/Users/me/kiss-worker" }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Open project folder" }),
    );
    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "Connect this project" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    await waitFor(() =>
      expect(screen.getByText("App received Pi output")).toBeTruthy(),
    );
    expect(bridge.openProjectSession).toHaveBeenCalledWith({
      projectPath: "/Users/me/kiss-worker",
    });
    expect(bridge.prompt).toHaveBeenCalledWith({
      sessionId: "session-app",
      message: "Connect this project",
    });
  });
});
