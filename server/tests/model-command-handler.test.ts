import { describe, expect, it, vi } from "vitest";
import type {
  AgentModelCatalog,
  ServerInstanceId,
} from "@kiss-worker/protocol";
import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { ModelCommandHandler } from "../src/application/model-command-handler.js";
import type { ModelManagementPort } from "../src/application/model-management-port.js";

describe("ModelCommandHandler boundary", () => {
  it("accepts a model management port instead of a concrete controller", async () => {
    const broadcaster = new EventBroadcaster(
      "model-handler-boundary" as ServerInstanceId,
    );
    const catalog = {
      providers: [],
      providerPresets: [],
      models: [],
      availableModels: [],
    } as AgentModelCatalog;
    const modelAccess = {
      logoutProvider: vi.fn(async () => catalog),
    } as unknown as ModelManagementPort;
    const handler = new ModelCommandHandler(modelAccess, broadcaster);

    const result = await handler.dispatch({
      type: "model.provider.logout",
      providerId: "openrouter",
    });

    expect(result).toBe(catalog);
    expect(modelAccess.logoutProvider).toHaveBeenCalledWith("openrouter");
  });
});
