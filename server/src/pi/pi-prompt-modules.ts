import {
  formatSkillsForPrompt,
  getDocsPath,
  getExamplesPath,
  getReadmePath,
} from "@earendil-works/pi-coding-agent";
import type { BuildSystemPromptOptions } from "@earendil-works/pi-coding-agent";

export const PI_PROMPT_MODULE_IDS = [
  "custom-base",
  "identity",
  "tools",
  "guidelines",
  "documentation",
  "append",
  "project-context",
  "skills",
  "cwd",
] as const;

export type PiPromptModuleId = (typeof PI_PROMPT_MODULE_IDS)[number];
export type PiPromptModuleStatus =
  "default" | "custom" | "readonly" | "replaced" | "inactive";

export type PiPromptModuleOverrides = Partial<
  Record<"identity" | "documentation" | "append", string>
>;

export type PiPromptAssemblyOptions = {
  overrides?: PiPromptModuleOverrides;
  /** The prompt produced by Pi, used to keep the preview tied to the runtime. */
  nativePrompt?: string;
};

export type PiPromptModule = {
  id: PiPromptModuleId;
  order: number;
  content: string;
  defaultContent: string;
  customContent?: string;
  editable: boolean;
  generated: boolean;
  active: boolean;
  included: boolean;
  status: PiPromptModuleStatus;
};

export type PiPromptAssembly = {
  mode: "default" | "custom";
  modules: PiPromptModule[];
  prompt: string;
};

const DEFAULT_IDENTITY =
  "You are an expert coding assistant operating inside pi, a coding agent harness. You help users by reading files, executing commands, editing code, and writing new files.";

function normalizeContent(content: string | undefined): string {
  return content?.replace(/^\n+|\n+$/g, "") ?? "";
}

function buildToolsContent(options: BuildSystemPromptOptions): string {
  const tools = options.selectedTools ?? ["read", "bash", "edit", "write"];
  const visibleTools = tools.filter((name) =>
    Boolean(options.toolSnippets?.[name]),
  );
  const toolsList = visibleTools.length
    ? visibleTools
        .map((name) => `- ${name}: ${options.toolSnippets?.[name]}`)
        .join("\n")
    : "(none)";
  return [
    "Available tools:",
    toolsList,
    "",
    "In addition to the tools above, you may have access to other custom tools depending on the project.",
  ].join("\n");
}

function buildGuidelinesContent(options: BuildSystemPromptOptions): string {
  const tools = options.selectedTools ?? ["read", "bash", "edit", "write"];
  const guidelines: string[] = [];
  const seen = new Set<string>();
  const add = (guideline: string) => {
    const normalized = guideline.trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    guidelines.push(normalized);
  };

  const hasBash = tools.includes("bash");
  const hasPowerShell = tools.includes("powershell");
  const hasGrep = tools.includes("grep");
  const hasFind = tools.includes("find");
  const hasLs = tools.includes("ls");
  if ((hasBash || hasPowerShell) && !hasGrep && !hasFind && !hasLs) {
    if (hasBash && hasPowerShell) {
      add(
        "Use bash or PowerShell for file operations like listing, searching, and finding files",
      );
    } else if (hasPowerShell) {
      add(
        "Use PowerShell for file operations like listing, searching, and finding files",
      );
    } else {
      add("Use bash for file operations like ls, rg, find");
    }
  }
  for (const guideline of options.promptGuidelines ?? []) add(guideline);
  add("Be concise in your responses");
  add("Show file paths clearly when working with files");

  return `Guidelines:\n${guidelines.map((guideline) => `- ${guideline}`).join("\n")}`;
}

function buildDocumentationContent(): string {
  return `Pi documentation (read only when the user asks about pi itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: ${getReadmePath()}
- Additional docs: ${getDocsPath()}
- Examples: ${getExamplesPath()} (extensions, custom tools, SDK)
- When reading pi docs or examples, resolve docs/... under Additional docs and examples/... under Examples, not the current working directory
- When asked about: extensions (docs/extensions.md, examples/extensions/), themes (docs/themes.md), skills (docs/skills.md), prompt templates (docs/prompt-templates.md), TUI components (docs/tui.md), keybindings (docs/keybindings.md), SDK integrations (docs/sdk.md), custom providers (docs/custom-provider.md), adding models (docs/models.md), pi packages (docs/packages.md), environment variables (docs/environment-variables.md)
- When working on pi topics, read the docs and examples, and follow .md cross-references before implementing
- Always read pi .md files completely and follow links to related docs (e.g., tui.md for TUI API details)`;
}

function buildProjectContextContent(options: BuildSystemPromptOptions): string {
  const contextFiles = options.contextFiles ?? [];
  if (contextFiles.length === 0) return "";
  const instructions = contextFiles
    .map(
      ({ path, content }) =>
        `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
    )
    .join("\n\n");
  return `<project_context>\n\nProject-specific instructions and guidelines:\n\n${instructions}\n\n</project_context>`;
}

function buildSkillsContent(options: BuildSystemPromptOptions): string {
  const skills = options.skills ?? [];
  const hasRead =
    !options.selectedTools || options.selectedTools.includes("read");
  if (!hasRead || skills.length === 0) return "";
  return normalizeContent(formatSkillsForPrompt(skills));
}

function firstBoundary(
  prompt: string,
  start: number,
  boundaries: string[],
): number {
  const candidates = boundaries
    .map((boundary) => prompt.indexOf(boundary, start))
    .filter((index) => index >= 0);
  return candidates.length > 0 ? Math.min(...candidates) : prompt.length;
}

function extractNativeModuleContent(
  prompt: string,
  options: BuildSystemPromptOptions,
): Partial<Record<PiPromptModuleId, string>> {
  const content: Partial<Record<PiPromptModuleId, string>> = {};
  const toolsStart = prompt.indexOf("Available tools:");
  const guidelinesStart = prompt.indexOf("Guidelines:", toolsStart + 1);
  const documentationStart = prompt.indexOf(
    "Pi documentation",
    guidelinesStart + 1,
  );
  const projectStart = prompt.indexOf("<project_context>");
  const projectEnd = prompt.indexOf("</project_context>", projectStart);
  const skillsStart = prompt.indexOf(
    "\n\nThe following skills provide specialized instructions",
  );
  const cwdStart = prompt.lastIndexOf("\nCurrent working directory:");
  const suffixBoundaries = [
    projectStart >= 0 ? "\n\n<project_context>" : "",
    skillsStart >= 0
      ? "\n\nThe following skills provide specialized instructions"
      : "",
    cwdStart >= 0 ? "\nCurrent working directory:" : "",
  ].filter(Boolean);

  if (options.customPrompt) {
    content["custom-base"] = options.customPrompt;
  } else if (toolsStart >= 0) {
    content.identity = prompt.slice(0, toolsStart).trim();
    if (guidelinesStart >= 0) {
      content.tools = prompt.slice(toolsStart, guidelinesStart).trim();
    }
    if (documentationStart >= 0) {
      content.guidelines = prompt
        .slice(guidelinesStart, documentationStart)
        .trim();
      content.documentation = prompt
        .slice(
          documentationStart,
          firstBoundary(prompt, documentationStart, [
            ...suffixBoundaries,
            ...(options.appendSystemPrompt
              ? [`\n\n${options.appendSystemPrompt}`]
              : []),
          ]),
        )
        .trim();
    }
  }

  if (options.appendSystemPrompt) {
    const appendStart = prompt.indexOf(
      `\n\n${options.appendSystemPrompt}`,
      options.customPrompt
        ? options.customPrompt.length
        : Math.max(documentationStart, 0),
    );
    if (appendStart >= 0) {
      content.append = prompt
        .slice(
          appendStart + 2,
          firstBoundary(prompt, appendStart + 2, suffixBoundaries),
        )
        .trim();
    }
  }
  if (projectStart >= 0 && projectEnd >= projectStart) {
    content["project-context"] = prompt
      .slice(projectStart, projectEnd + "</project_context>".length)
      .trim();
  }
  if (skillsStart >= 0) {
    const skillsEnd = prompt.indexOf("</available_skills>", skillsStart);
    if (skillsEnd >= skillsStart) {
      content.skills = prompt
        .slice(skillsStart + 2, skillsEnd + "</available_skills>".length)
        .trim();
    }
  }
  if (cwdStart >= 0) content.cwd = prompt.slice(cwdStart + 1).trim();

  return content;
}

function moduleStatus(
  generated: boolean,
  active: boolean,
  customContent?: string,
): PiPromptModuleStatus {
  if (!active) return "replaced";
  if (generated) return "readonly";
  return customContent === undefined ? "default" : "custom";
}

function makeModule(
  id: PiPromptModuleId,
  order: number,
  defaultContent: string,
  options: {
    active: boolean;
    editable: boolean;
    generated: boolean;
    customContent: string | undefined;
  },
): PiPromptModule {
  const customContent =
    options.customContent !== undefined &&
    options.customContent.trim().length > 0
      ? options.customContent
      : undefined;
  const content = customContent ?? defaultContent;
  const included = options.active && content.length > 0;
  return {
    id,
    order,
    content,
    defaultContent,
    ...(customContent !== undefined ? { customContent } : {}),
    editable: options.editable,
    generated: options.generated,
    active: options.active,
    included,
    status:
      id === "custom-base" && !options.active
        ? "inactive"
        : moduleStatus(options.generated, options.active, customContent),
  };
}

function joinPromptModules(modules: PiPromptModule[]): string {
  return modules
    .filter((module) => module.included)
    .map((module) => module.content)
    .join("\n\n");
}

export function buildPiPromptAssembly(
  options: BuildSystemPromptOptions,
  assemblyOptions: PiPromptAssemblyOptions = {},
): PiPromptAssembly {
  const customPrompt = normalizeContent(options.customPrompt);
  const mode = customPrompt ? "custom" : "default";
  const overrides = assemblyOptions.overrides ?? {};
  const nativeContent = assemblyOptions.nativePrompt
    ? extractNativeModuleContent(assemblyOptions.nativePrompt, options)
    : {};
  const defaultContent = {
    identity: nativeContent.identity ?? DEFAULT_IDENTITY,
    tools: nativeContent.tools ?? buildToolsContent(options),
    guidelines: nativeContent.guidelines ?? buildGuidelinesContent(options),
    documentation: nativeContent.documentation ?? buildDocumentationContent(),
    append:
      nativeContent.append ?? normalizeContent(options.appendSystemPrompt),
    "project-context":
      nativeContent["project-context"] ?? buildProjectContextContent(options),
    skills: nativeContent.skills ?? buildSkillsContent(options),
    cwd:
      nativeContent.cwd ??
      `Current working directory: ${options.cwd.replace(/\\/g, "/")}`,
  } satisfies Record<Exclude<PiPromptModuleId, "custom-base">, string>;

  const modules: PiPromptModule[] = [
    makeModule("custom-base", 0, customPrompt, {
      active: mode === "custom",
      editable: true,
      generated: false,
      customContent: customPrompt || undefined,
    }),
    makeModule("identity", 1, defaultContent.identity, {
      active: mode === "default",
      editable: true,
      generated: false,
      customContent: overrides.identity,
    }),
    makeModule("tools", 2, defaultContent.tools, {
      active: mode === "default",
      editable: false,
      generated: true,
      customContent: undefined,
    }),
    makeModule("guidelines", 3, defaultContent.guidelines, {
      active: mode === "default",
      editable: false,
      generated: true,
      customContent: undefined,
    }),
    makeModule("documentation", 4, defaultContent.documentation, {
      active: mode === "default",
      editable: true,
      generated: false,
      customContent: overrides.documentation,
    }),
    makeModule("append", 5, defaultContent.append, {
      active: true,
      editable: true,
      generated: false,
      customContent: overrides.append,
    }),
    makeModule("project-context", 6, defaultContent["project-context"], {
      active: true,
      editable: false,
      generated: true,
      customContent: undefined,
    }),
    makeModule("skills", 7, defaultContent.skills, {
      active: true,
      editable: false,
      generated: true,
      customContent: undefined,
    }),
    makeModule("cwd", 8, defaultContent.cwd, {
      active: true,
      editable: false,
      generated: true,
      customContent: undefined,
    }),
  ];

  return {
    mode,
    modules,
    prompt: joinPromptModules(modules),
  };
}

function replaceModuleContent(
  prompt: string,
  defaultContent: string,
  customContent: string,
): string {
  if (!defaultContent || defaultContent === customContent) return prompt;
  return prompt.split(defaultContent).join(customContent);
}

/**
 * Applies only module-level presentation changes after Pi has built its prompt.
 * The native prompt remains the source of all generated content and ordering.
 */
export function applyPiPromptModuleOverrides(
  prompt: string,
  options: BuildSystemPromptOptions,
  assemblyOptions: PiPromptAssemblyOptions = {},
): string {
  const nativeAssembly = buildPiPromptAssembly(options, {
    nativePrompt: prompt,
  });
  let result = prompt;

  for (const module of nativeAssembly.modules) {
    if (!module.active || module.id === "custom-base") continue;

    const customContent =
      module.id === "identity" ||
      module.id === "documentation" ||
      module.id === "append"
        ? assemblyOptions.overrides?.[module.id]
        : undefined;
    if (customContent?.trim()) {
      result = replaceModuleContent(
        result,
        module.defaultContent,
        customContent,
      );
    }
  }

  return result.replace(/^\n+/, "").replace(/\n{3,}/g, "\n\n");
}
