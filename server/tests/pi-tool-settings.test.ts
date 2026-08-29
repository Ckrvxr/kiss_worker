import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

import type { AgentSettings } from "@kiss-worker/protocol";
import {
  applyPiBuiltinTools,
  getPiSettingsOverrides,
  mergePiBuiltinTools,
} from "../src/pi/pi-sdk-adapter.js";

const testModel = {
  provider: "test",
  id: "test-model",
  name: "Test model",
  api: "openai-completions",
  baseUrl: "http://127.0.0.1",
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1_000,
  maxTokens: 100,
} as any;

describe("Pi built-in tool settings", () => {
  it("merges built-in changes without dropping non-built-in tools", () => {
    expect(
      mergePiBuiltinTools(["read", "my-custom-tool", "bash"], ["read", "grep"]),
    ).toEqual(["read", "my-custom-tool", "grep"]);
  });

  it("applies the saved tool switches to a new Pi session", async () => {
    const settings: AgentSettings = {
      "pi-tool-read": true,
      "pi-tool-bash": false,
      "pi-tool-powershell": true,
      "pi-tool-edit": false,
      "pi-tool-write": false,
      "pi-tool-grep": true,
      "pi-tool-find": true,
      "pi-tool-ls": true,
    };
    const settingsManager = SettingsManager.inMemory();
    const resourceLoader = new DefaultResourceLoader({
      cwd: process.cwd(),
      agentDir: process.cwd(),
      settingsManager,
    });
    await resourceLoader.reload();
    settingsManager.applyOverrides(getPiSettingsOverrides(settings));

    const { session } = await createAgentSession({
      model: testModel,
      modelRuntime: {} as any,
      sessionManager: SessionManager.inMemory(),
      settingsManager,
      resourceLoader,
    });

    try {
      expect(session.getActiveToolNames()).toEqual([
        "read",
        "powershell",
        "grep",
        "find",
        "ls",
      ]);
    } finally {
      session.dispose();
    }
  });

  it("changes the active tools in an existing Pi session immediately", async () => {
    const settingsManager = SettingsManager.inMemory();
    const resourceLoader = new DefaultResourceLoader({
      cwd: process.cwd(),
      agentDir: process.cwd(),
      settingsManager,
    });
    await resourceLoader.reload();

    const { session } = await createAgentSession({
      model: testModel,
      modelRuntime: {} as any,
      sessionManager: SessionManager.inMemory(),
      settingsManager,
      resourceLoader,
    });

    try {
      expect(session.getActiveToolNames()).toEqual([
        "read",
        "bash",
        "edit",
        "write",
      ]);

      applyPiBuiltinTools(session, ["read", "grep", "find"]);
      expect(session.getActiveToolNames()).toEqual(["read", "grep", "find"]);

      applyPiBuiltinTools(session, ["read", "bash"]);
      expect(session.getActiveToolNames()).toEqual(["read", "bash"]);
    } finally {
      session.dispose();
    }
  });
});
