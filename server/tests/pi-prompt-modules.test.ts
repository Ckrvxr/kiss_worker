import { describe, expect, it } from "vitest";
import type { BuildSystemPromptOptions } from "@earendil-works/pi-coding-agent";

import {
  applyPiPromptModuleOverrides,
  buildPiPromptAssembly,
  type PiPromptModuleOverrides,
} from "../src/pi/pi-prompt-modules.js";

const baseOptions: BuildSystemPromptOptions = {
  cwd: "/workspace/app",
  selectedTools: ["read", "bash"],
  toolSnippets: {
    read: "Read file contents",
    bash: "Execute bash commands",
  },
  promptGuidelines: ["Use read for files."],
  appendSystemPrompt: "Use the project language.",
  contextFiles: [
    { path: "/Users/me/.config/kiss_worker/AGENTS.md", content: "# Global" },
    { path: "/workspace/AGENTS.md", content: "# Project" },
  ],
  skills: [],
};

describe("buildPiPromptAssembly", () => {
  it("keeps Pi's default module order and dynamic content", () => {
    const assembly = buildPiPromptAssembly(baseOptions);

    expect(assembly.mode).toBe("default");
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
    expect(
      assembly.modules.find((module) => module.id === "tools")?.content,
    ).toContain("- read: Read file contents");
    expect(assembly.modules[0]).toMatchObject({
      active: false,
      status: "inactive",
    });
    expect(
      assembly.modules.find((module) => module.id === "project-context")
        ?.content,
    ).toContain('<project_instructions path="/workspace/AGENTS.md">');
    expect(assembly.prompt.indexOf("Available tools:")).toBeLessThan(
      assembly.prompt.indexOf("Guidelines:"),
    );
    expect(assembly.prompt.indexOf("Guidelines:")).toBeLessThan(
      assembly.prompt.indexOf("Pi documentation"),
    );
    expect(assembly.prompt).toContain(
      "Current working directory: /workspace/app",
    );
  });

  it("uses Pi's custom-base branch without duplicating the first four modules", () => {
    const assembly = buildPiPromptAssembly({
      ...baseOptions,
      customPrompt: "You are a focused project assistant.",
    });

    expect(assembly.mode).toBe("custom");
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
    expect(
      assembly.modules
        .slice(1, 5)
        .every((module) => !module.active && module.status === "replaced"),
    ).toBe(true);
    expect(assembly.prompt).toContain("You are a focused project assistant.");
    expect(assembly.prompt).not.toContain("Available tools:");
    expect(assembly.prompt).not.toContain("Pi documentation");
  });

  it("uses the native runtime prompt for module contents when available", () => {
    const nativePrompt = [
      "Runtime identity from Pi",
      "Available tools:\n- read: Runtime read",
      "Guidelines:\n- Runtime guideline",
      "Pi documentation from the installed runtime",
      "Runtime append",
      "Current working directory: /runtime/cwd",
    ].join("\n\n");
    const assembly = buildPiPromptAssembly(
      {
        ...baseOptions,
        appendSystemPrompt: "Runtime append",
      },
      { nativePrompt },
    );

    expect(
      assembly.modules.find((module) => module.id === "identity"),
    ).toMatchObject({ defaultContent: "Runtime identity from Pi" });
    expect(
      assembly.modules.find((module) => module.id === "tools"),
    ).toMatchObject({
      defaultContent: "Available tools:\n- read: Runtime read",
    });
    expect(
      assembly.modules.find((module) => module.id === "documentation"),
    ).toMatchObject({
      defaultContent: "Pi documentation from the installed runtime",
    });
    expect(
      assembly.modules.find((module) => module.id === "append"),
    ).toMatchObject({ defaultContent: "Runtime append" });
  });

  it("only overrides editable stable modules and preserves generated modules", () => {
    const overrides: PiPromptModuleOverrides = {
      identity: "You are the user's precise coding partner.",
      documentation: "Pi docs are available on request.",
      append: "Use the project's preferred language.",
    };
    const assembly = buildPiPromptAssembly(baseOptions, { overrides });

    expect(
      assembly.modules.find((module) => module.id === "identity"),
    ).toMatchObject({
      status: "custom",
      content: overrides.identity,
      editable: true,
    });
    expect(
      assembly.modules.find((module) => module.id === "documentation"),
    ).toMatchObject({
      status: "custom",
      content: overrides.documentation,
      editable: true,
    });
    expect(
      assembly.modules.find((module) => module.id === "tools"),
    ).toMatchObject({
      status: "readonly",
      editable: false,
    });
    expect(
      assembly.modules.find((module) => module.id === "append"),
    ).toMatchObject({
      status: "custom",
      content: overrides.append,
    });
    expect(assembly.prompt).toContain(overrides.identity);
    expect(assembly.prompt).toContain("- bash: Execute bash commands");
  });

  it("applies overrides after native assembly while leaving dynamic sections intact", () => {
    const native = buildPiPromptAssembly(baseOptions);
    const prompt = applyPiPromptModuleOverrides(native.prompt, baseOptions, {
      overrides: { identity: "A custom identity." },
    });

    expect(prompt).toContain("A custom identity.");
    expect(prompt).not.toContain(DEFAULT_IDENTITY_FOR_TEST);
    expect(prompt).toContain("Pi documentation");
    expect(prompt).toContain("- bash: Execute bash commands");
    expect(prompt).toContain("<project_context>");
  });
});

const DEFAULT_IDENTITY_FOR_TEST =
  "You are an expert coding assistant operating inside pi, a coding agent harness.";
