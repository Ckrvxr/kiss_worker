import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DefaultResourceLoader,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

import {
  applyPiGlobalAgentsFileOverride,
  applyPiSystemPromptOverride,
  PiSdkAdapter,
} from "../src/pi/pi-sdk-adapter.js";

describe("Pi context resources", () => {
  it("prepends the global AGENTS.md to Pi's discovered context files", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-pi-context-"));
    const globalAgentsPath = join(root, ".config", "kiss_worker", "AGENTS.md");
    await mkdir(join(root, ".config", "kiss_worker"), { recursive: true });
    await writeFile(globalAgentsPath, "# Global rules\n");

    expect(
      applyPiGlobalAgentsFileOverride(
        {
          agentsFiles: [
            { path: join(root, "AGENTS.md"), content: "# Project rules\n" },
          ],
        },
        globalAgentsPath,
      ),
    ).toEqual({
      agentsFiles: [
        { path: globalAgentsPath, content: "# Global rules\n" },
        { path: join(root, "AGENTS.md"), content: "# Project rules\n" },
      ],
    });
  });

  it("discovers the project AGENTS.md and uses a custom system prompt", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-pi-context-"));
    const agentDir = join(root, "agent");
    const globalContextDirectory = join(root, ".config", "kiss_worker");
    await mkdir(agentDir);
    await mkdir(globalContextDirectory, { recursive: true });
    await writeFile(
      join(root, "AGENTS.md"),
      "# Project rules\n- Keep changes focused\n",
    );
    await writeFile(
      join(globalContextDirectory, "AGENTS.md"),
      "# Global rules\n- Use the shared context\n",
    );
    const loader = new DefaultResourceLoader({
      cwd: root,
      agentDir,
      agentsFilesOverride: (base) => ({
        agentsFiles: [
          {
            path: join(globalContextDirectory, "AGENTS.md"),
            content: "# Global rules\n- Use the shared context\n",
          },
          ...base.agentsFiles,
        ],
      }),
      settingsManager: SettingsManager.inMemory(),
      systemPromptOverride: (base) =>
        applyPiSystemPromptOverride(base, "You are a concise assistant."),
    });

    await loader.reload();

    expect(loader.getAgentsFiles().agentsFiles).toEqual([
      {
        path: join(globalContextDirectory, "AGENTS.md"),
        content: "# Global rules\n- Use the shared context\n",
      },
      {
        path: join(root, "AGENTS.md"),
        content: "# Project rules\n- Keep changes focused\n",
      },
    ]);
    expect(loader.getSystemPrompt()).toBe("You are a concise assistant.");
  });

  it("keeps Pi's base system prompt when the saved override is blank", () => {
    expect(applyPiSystemPromptOverride("Pi default", "  \n")).toBe(
      "Pi default",
    );
    expect(applyPiSystemPromptOverride(undefined, "  \n")).toBeUndefined();
    expect(applyPiSystemPromptOverride("Pi default", "Custom\n")).toBe(
      "Custom\n",
    );
  });

  it("builds the default prompt from Pi's runtime without the app override", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-pi-prompt-"));
    const agentDir = join(root, "agent");
    const sessionDir = join(root, "sessions");
    await mkdir(agentDir, { recursive: true });
    await mkdir(sessionDir, { recursive: true });

    const adapter = await PiSdkAdapter.create({
      agentDir,
      sessionDir,
      skillPaths: [],
      getInstalledSkillPaths: () => new Set(),
      getEnabledSkillPaths: () => new Set(),
      getSettings: () => ({}),
      getPromptConfiguration: () => ({
        customBase: "",
        overrides: {},
        append: "",
      }),
    });

    const assembly = await adapter.getPromptAssembly(
      {
        customBase: "",
        overrides: {},
        append: "",
      },
      root,
    );

    expect(assembly.prompt).toContain(
      "You are an expert coding assistant operating inside pi",
    );
    expect(assembly.prompt).toContain(`Current working directory: ${root}`);
    expect(assembly.modules.map((module) => module.id)).toEqual([
      "custom-base",
      "identity",
      "tools",
      "guidelines",
      "documentation",
      "append",
      "project-context",
      "skills",
      "cwd",
    ]);

    const customizedAssembly = await adapter.getPromptAssembly(
      {
        customBase: "",
        overrides: { identity: "You are the focused assistant." },
        append: "Use the project's preferred language.",
      },
      root,
    );
    expect(
      customizedAssembly.modules.find((module) => module.id === "identity"),
    ).toMatchObject({
      content: "You are the focused assistant.",
      status: "custom",
    });
    expect(
      customizedAssembly.modules.find(
        (module) => module.id === "documentation",
      ),
    ).toMatchObject({ status: "default" });
    expect(
      customizedAssembly.modules.find((module) => module.id === "append"),
    ).toMatchObject({
      content: "Use the project's preferred language.",
      status: "custom",
    });
  });
});
