import { describe, expect, it, vi } from "vitest";
import type { ServerInstanceId } from "@kiss-worker/protocol";
import { AppDatabase } from "../src/storage/database.js";
import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { CommandService } from "../src/application/command-service.js";

describe("CommandService boundary", () => {
  it("delegates command execution to an injected dispatcher", async () => {
    const database = new AppDatabase(":memory:");
    const broadcaster = new EventBroadcaster(
      "command-boundary" as ServerInstanceId,
    );
    const dispatcher = {
      dispatch: vi.fn(async () => ({ ok: true })),
    };
    const commandService = new CommandService(
      database,
      dispatcher as any,
      broadcaster,
    );

    const receipt = await commandService.execute({
      clientCommandId: "command-boundary-1",
      command: {
        type: "session.abort",
        sessionId: "session-1" as any,
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect(dispatcher.dispatch).toHaveBeenCalledWith({
      type: "session.abort",
      sessionId: "session-1",
    });
  });
});
