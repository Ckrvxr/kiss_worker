import { describe, expect, it, vi } from "vitest";
import { CommandDispatcher } from "../src/application/command-dispatcher.js";

describe("CommandDispatcher", () => {
  it("routes each command family to its matching handler", async () => {
    const sessionCommands = {
      dispatch: vi.fn(async () => ({ family: "session" })),
    };
    const settingsCommands = {
      dispatch: vi.fn(async () => ({ family: "settings" })),
    };
    const modelCommands = {
      dispatch: vi.fn(async () => ({ family: "model" })),
    };
    const dispatcher = new CommandDispatcher(
      sessionCommands as any,
      settingsCommands as any,
      modelCommands as any,
    );

    await expect(
      dispatcher.dispatch({
        type: "session.abort",
        sessionId: "session-1" as any,
      }),
    ).resolves.toEqual({ family: "session" });
    await expect(
      dispatcher.dispatch({
        type: "settings.update",
        settings: { "ui.theme": "dark" },
      }),
    ).resolves.toEqual({ family: "settings" });
    await expect(
      dispatcher.dispatch({
        type: "model.provider.logout",
        providerId: "openrouter",
      }),
    ).resolves.toEqual({ family: "model" });

    expect(sessionCommands.dispatch).toHaveBeenCalledOnce();
    expect(settingsCommands.dispatch).toHaveBeenCalledOnce();
    expect(modelCommands.dispatch).toHaveBeenCalledOnce();
  });
});
