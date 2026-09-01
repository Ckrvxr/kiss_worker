import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  ContextService,
  type PromptModuleConfiguration,
} from "../src/application/context-service.js";

const promptAssembly = {
  mode: "default" as const,
  modules: [],
};

function createService(
  contextDirectory: string,
  settings: {
    getSetting: (key: string) => unknown;
    setSetting: (key: string, value: unknown, updatedAt: string) => void;
  },
  configurationSeen: PromptModuleConfiguration[] = [],
) {
  return new ContextService(
    settings,
    { reloadSkills: vi.fn(async () => undefined) },
    contextDirectory,
    (configuration) => {
      configurationSeen.push(configuration);
      return promptAssembly;
    },
  );
}

describe("ContextService", () => {
  it("reads a missing global AGENTS.md and exposes the prompt assembly", async () => {
    const contextDirectory = await mkdtemp(
      join(tmpdir(), "kiss-worker-context-"),
    );
    const configurationSeen: PromptModuleConfiguration[] = [];
    const service = createService(
      contextDirectory,
      { getSetting: () => undefined, setSetting: () => undefined },
      configurationSeen,
    );

    await expect(service.getContext()).resolves.toEqual({
      agentsFile: {
        path: join(contextDirectory, "AGENTS.md"),
        exists: false,
        content: "",
      },
      promptAssembly,
    });
    expect(configurationSeen).toEqual([
      { customBase: "", overrides: {}, append: "" },
    ]);
  });

  it("writes the global AGENTS.md and reloads open Pi sessions", async () => {
    const contextDirectory = await mkdtemp(
      join(tmpdir(), "kiss-worker-context-"),
    );
    const reloadSkills = vi.fn(async () => undefined);
    const service = new ContextService(
      { getSetting: () => undefined, setSetting: () => undefined },
      { reloadSkills },
      contextDirectory,
      () => promptAssembly,
    );

    const snapshot = await service.updateAgents(
      "# Global rules\n- Use tests\n",
    );

    await expect(
      readFile(join(contextDirectory, "AGENTS.md"), "utf8"),
    ).resolves.toBe("# Global rules\n- Use tests\n");
    expect(snapshot.agentsFile).toEqual({
      path: join(contextDirectory, "AGENTS.md"),
      exists: true,
      content: "# Global rules\n- Use tests\n",
    });
    expect(reloadSkills).toHaveBeenCalledOnce();
  });

  it("persists custom-base and per-module overrides separately", async () => {
    const contextDirectory = await mkdtemp(
      join(tmpdir(), "kiss-worker-context-"),
    );
    const stored = new Map<string, unknown>();
    const settings = {
      getSetting: (key: string) => stored.get(key),
      setSetting: (key: string, value: unknown) => stored.set(key, value),
    };
    const configurationSeen: PromptModuleConfiguration[] = [];
    const service = createService(
      contextDirectory,
      settings,
      configurationSeen,
    );

    await service.updateSystemPrompt("You are the global assistant.");
    await service.updatePromptModule(
      "documentation",
      "Read Pi docs only when asked.",
    );
    await service.updatePromptModule("append", "Use the project language.");

    expect(stored.get("context.system-prompt")).toBe(
      "You are the global assistant.",
    );
    expect(stored.get("context.prompt.documentation")).toBe(
      "Read Pi docs only when asked.",
    );
    expect(stored.get("context.prompt.append")).toBe(
      "Use the project language.",
    );
    expect(configurationSeen.at(-1)).toEqual({
      customBase: "You are the global assistant.",
      overrides: { documentation: "Read Pi docs only when asked." },
      append: "Use the project language.",
    });
  });

  it("restores one module and then all prompt customizations", async () => {
    const parent = await mkdtemp(join(tmpdir(), "kiss-worker-context-"));
    const contextDirectory = join(parent, "global-context");
    const stored = new Map<string, unknown>([
      ["context.system-prompt", "Custom base"],
      ["context.prompt.identity", "Custom identity"],
      ["context.prompt.documentation", "Custom docs"],
      ["context.prompt.append", "Custom append"],
    ]);
    const service = createService(contextDirectory, {
      getSetting: (key) => stored.get(key),
      setSetting: (key, value) => stored.set(key, value),
    });

    await service.restorePromptModule("documentation");
    expect(stored.get("context.prompt.documentation")).toBe("");

    await service.updateAgents("global rules");
    await service.restoreAllPromptModules();
    expect(await readFile(join(contextDirectory, "AGENTS.md"), "utf8")).toBe(
      "",
    );
    expect(stored.get("context.system-prompt")).toBe("");
    expect(stored.get("context.prompt.identity")).toBe("");
    expect(stored.get("context.prompt.documentation")).toBe("");
    expect(stored.get("context.prompt.append")).toBe("");
  });

  it("does not expose module enable or disable controls", async () => {
    const contextDirectory = await mkdtemp(
      join(tmpdir(), "kiss-worker-context-"),
    );
    const service = createService(contextDirectory, {
      getSetting: () => undefined,
      setSetting: () => undefined,
    });

    expect("setPromptModuleEnabled" in service).toBe(false);
  });

  it("creates the global context directory while saving", async () => {
    const parent = await mkdtemp(join(tmpdir(), "kiss-worker-context-"));
    const contextDirectory = join(parent, "global-context");
    const service = createService(contextDirectory, {
      getSetting: () => undefined,
      setSetting: () => undefined,
    });

    await expect(service.updateAgents("global rules")).resolves.toMatchObject({
      agentsFile: { exists: true, content: "global rules" },
    });
    await expect(mkdir(contextDirectory)).rejects.toThrow();
  });
});
