import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

import type { AgentSettings } from "@kiss-worker/protocol";
import {
  applyPiSkillPreferences,
  applyPiBuiltinTools,
  filterPiSkills,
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

  it("filters the resource loader's skills by the persisted enabled paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-pi-skills-"));
    for (const { name, description } of [
      { name: "kept-skill", description: "Keep this skill." },
      { name: "disabled-skill", description: "Disable this skill." },
    ]) {
      const directory = join(root, name);
      await mkdir(directory, { recursive: true });
      await writeFile(
        join(directory, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${description}\n---\n`,
      );
    }

    const settingsManager = SettingsManager.inMemory();
    const loader = new DefaultResourceLoader({
      cwd: process.cwd(),
      agentDir: process.cwd(),
      settingsManager,
      additionalSkillPaths: [root],
      skillsOverride: (result) => ({
        ...result,
        skills: filterPiSkills(
          result.skills,
          new Set([resolve(root, "kept-skill", "SKILL.md")]),
        ),
      }),
    });
    await loader.reload();

    expect(loader.getSkills().skills.map((skill) => skill.name)).toEqual([
      "kept-skill",
    ]);
  });

  it("keeps user-first collisions and lets an enabled app skill take over", async () => {
    const root = await mkdtemp(
      join(tmpdir(), "kiss-worker-pi-skill-collision-"),
    );
    const userRoot = join(root, "user");
    const applicationRoot = join(root, "application");
    const runtimeRoot = join(root, "runtime");
    await mkdir(runtimeRoot);
    for (const [directory, description] of [
      [userRoot, "User implementation."],
      [applicationRoot, "Application implementation."],
    ] as const) {
      await mkdir(join(directory, "same-skill"), { recursive: true });
      await writeFile(
        join(directory, "same-skill", "SKILL.md"),
        `---\nname: same-skill\ndescription: ${description}\n---\n`,
      );
    }

    const userFile = resolve(userRoot, "same-skill", "SKILL.md");
    const applicationFile = resolve(applicationRoot, "same-skill", "SKILL.md");
    const settingsManager = SettingsManager.inMemory();
    const loader = new DefaultResourceLoader({
      cwd: runtimeRoot,
      agentDir: runtimeRoot,
      settingsManager,
      additionalSkillPaths: [userRoot, applicationRoot],
      skillsOverride: (result) =>
        applyPiSkillPreferences(result, {
          cwd: runtimeRoot,
          agentDir: runtimeRoot,
          installedSkillPaths: new Set([userFile, applicationFile]),
          enabledSkillPaths: new Set([userFile, applicationFile]),
        }),
    });
    await loader.reload();
    const userPreferredSkills = loader
      .getSkills()
      .skills.filter((skill) => skill.name === "same-skill");
    expect(userPreferredSkills).toHaveLength(1);
    expect(userPreferredSkills[0]).toMatchObject({
      name: "same-skill",
      description: "User implementation.",
    });

    const appOnlyLoader = new DefaultResourceLoader({
      cwd: runtimeRoot,
      agentDir: runtimeRoot,
      settingsManager: SettingsManager.inMemory(),
      additionalSkillPaths: [userRoot, applicationRoot],
      skillsOverride: (result) =>
        applyPiSkillPreferences(result, {
          cwd: runtimeRoot,
          agentDir: runtimeRoot,
          installedSkillPaths: new Set([userFile, applicationFile]),
          enabledSkillPaths: new Set([applicationFile]),
        }),
    });
    await appOnlyLoader.reload();
    const applicationFallbackSkills = appOnlyLoader
      .getSkills()
      .skills.filter((skill) => skill.name === "same-skill");
    expect(applicationFallbackSkills).toHaveLength(1);
    expect(applicationFallbackSkills[0]).toMatchObject({
      name: "same-skill",
      description: "Application implementation.",
    });
  });
});
