import { describe, expect, it } from "vitest";
import type { ServerInstanceId, SessionId } from "@kiss-worker/protocol";

import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { CommandService } from "../src/application/command-service.js";
import { AppDatabase } from "../src/storage/database.js";

describe("command error safety", () => {
  it("does not persist or return unexpected exception messages", async () => {
    const database = new AppDatabase(":memory:");
    const service = new CommandService(
      database,
      {
        dispatch: async () => {
          throw new Error("database password=secret");
        },
      },
      new EventBroadcaster("server-command-error" as ServerInstanceId),
    );

    const receipt = await service.execute({
      clientCommandId: "command-error-safety",
      command: {
        type: "session.abort",
        sessionId: "session-1" as SessionId,
      },
    });

    expect(receipt).toMatchObject({
      status: "failed",
      error: { code: "INTERNAL_ERROR", message: "Command failed" },
    });
    expect(database.getCommandReceipt("command-error-safety")?.resultJson).toBe(
      JSON.stringify({ error: "Command failed" }),
    );
    database.close();
  });
});
