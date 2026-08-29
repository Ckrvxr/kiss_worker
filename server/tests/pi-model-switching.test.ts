import { describe, expect, it, vi } from "vitest";

import { switchPiSessionModel } from "../src/pi/pi-sdk-adapter.js";

describe("Pi model switching", () => {
  it("resolves the selected model from the adapter runtime before updating the session", async () => {
    const selectedModel = {
      provider: "openrouter",
      id: "nvidia/nemotron-3-nano-30b-a3b",
    };
    const runtime = {
      getModel: vi.fn(() => selectedModel),
    };
    const session = {
      setModel: vi.fn(async () => undefined),
    };

    await switchPiSessionModel(
      session,
      runtime,
      selectedModel.provider,
      selectedModel.id,
    );

    expect(runtime.getModel).toHaveBeenCalledWith(
      selectedModel.provider,
      selectedModel.id,
    );
    expect(session.setModel).toHaveBeenCalledWith(selectedModel);
  });
});
