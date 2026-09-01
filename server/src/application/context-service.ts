import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type {
  ContextPromptAssembly,
  ContextPromptModuleId,
  ContextSnapshot,
} from "@kiss-worker/protocol";
import {
  CONTEXT_PROMPT_APPEND_SETTING_KEY,
  CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY,
  CONTEXT_PROMPT_IDENTITY_SETTING_KEY,
  CONTEXT_SYSTEM_PROMPT_SETTING_KEY,
  type ContextSettingsStore,
} from "./storage-ports.js";
import type { SessionSettingsTarget } from "./session-ports.js";

const AGENTS_FILE_NAME = "AGENTS.md";
export const DEFAULT_CONTEXT_DIRECTORY = join(
  homedir(),
  ".config",
  "kiss_worker",
);

export type PromptModuleConfiguration = {
  customBase: string;
  overrides: {
    identity?: string;
    documentation?: string;
  };
  append: string;
};

export type PromptAssemblyProvider = (
  configuration: PromptModuleConfiguration,
) => ContextPromptAssembly | Promise<ContextPromptAssembly>;

export interface ContextManagementPort {
  getContext(): Promise<ContextSnapshot>;
  updateAgents(content: string): Promise<ContextSnapshot>;
  updateSystemPrompt(content: string): Promise<ContextSnapshot>;
  updatePromptModule(
    moduleId: ContextPromptModuleId,
    content: string,
  ): Promise<ContextSnapshot>;
  restorePromptModule(
    moduleId: ContextPromptModuleId,
  ): Promise<ContextSnapshot>;
  restoreAllPromptModules(): Promise<ContextSnapshot>;
  getSystemPrompt(): string;
}

export function readPersistedSystemPrompt(
  settings: Pick<ContextSettingsStore, "getSetting">,
): string {
  const value = settings.getSetting(CONTEXT_SYSTEM_PROMPT_SETTING_KEY);
  return typeof value === "string" ? value : "";
}

function readStringSetting(
  settings: Pick<ContextSettingsStore, "getSetting">,
  key: string,
): string {
  const value = settings.getSetting(key);
  return typeof value === "string" ? value : "";
}

export function readPromptModuleConfiguration(
  settings: Pick<ContextSettingsStore, "getSetting">,
): PromptModuleConfiguration {
  const identity = readStringSetting(
    settings,
    CONTEXT_PROMPT_IDENTITY_SETTING_KEY,
  );
  const documentation = readStringSetting(
    settings,
    CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY,
  );
  return {
    customBase: readPersistedSystemPrompt(settings),
    overrides: {
      ...(identity ? { identity } : {}),
      ...(documentation ? { documentation } : {}),
    },
    append: readStringSetting(settings, CONTEXT_PROMPT_APPEND_SETTING_KEY),
  };
}

export class ContextService implements ContextManagementPort {
  readonly #settings: ContextSettingsStore;
  readonly #sessionService: Pick<SessionSettingsTarget, "reloadSkills">;
  readonly #contextDirectory: string;
  readonly #getPromptAssembly: PromptAssemblyProvider;

  constructor(
    settings: ContextSettingsStore,
    sessionService: Pick<SessionSettingsTarget, "reloadSkills">,
    contextDirectory = DEFAULT_CONTEXT_DIRECTORY,
    getPromptAssembly: PromptAssemblyProvider,
  ) {
    if (!isAbsolute(contextDirectory)) {
      throw new Error("Context directory must be absolute");
    }
    this.#settings = settings;
    this.#sessionService = sessionService;
    this.#contextDirectory = resolve(contextDirectory);
    this.#getPromptAssembly = getPromptAssembly;
  }

  getSystemPrompt(): string {
    return readPersistedSystemPrompt(this.#settings);
  }

  async getContext(): Promise<ContextSnapshot> {
    const agentsPath = join(this.#contextDirectory, AGENTS_FILE_NAME);
    let content = "";
    let exists = true;
    try {
      content = await readFile(agentsPath, "utf8");
    } catch (error) {
      if (this.#isNotFound(error)) {
        exists = false;
      } else {
        throw error;
      }
    }
    return {
      agentsFile: { path: agentsPath, exists, content },
      promptAssembly: await this.#getPromptAssembly(
        readPromptModuleConfiguration(this.#settings),
      ),
    };
  }

  async updateAgents(content: string): Promise<ContextSnapshot> {
    await mkdir(this.#contextDirectory, { recursive: true, mode: 0o700 });
    await writeFile(
      join(this.#contextDirectory, AGENTS_FILE_NAME),
      content,
      "utf8",
    );
    await this.#sessionService.reloadSkills();
    return this.getContext();
  }

  async updateSystemPrompt(content: string): Promise<ContextSnapshot> {
    return this.updatePromptModule("custom-base", content);
  }

  async updatePromptModule(
    moduleId: ContextPromptModuleId,
    content: string,
  ): Promise<ContextSnapshot> {
    const key = this.#settingKeyForModule(moduleId);
    if (!key) {
      throw new Error(`Prompt module ${moduleId} is read-only`);
    }
    this.#settings.setSetting(key, content, new Date().toISOString());
    await this.#sessionService.reloadSkills();
    return this.getContext();
  }

  async restorePromptModule(
    moduleId: ContextPromptModuleId,
  ): Promise<ContextSnapshot> {
    const now = new Date().toISOString();

    if (moduleId === "project-context") {
      await mkdir(this.#contextDirectory, { recursive: true, mode: 0o700 });
      await writeFile(
        join(this.#contextDirectory, AGENTS_FILE_NAME),
        "",
        "utf8",
      );
    } else {
      const key = this.#settingKeyForModule(moduleId);
      if (!key) {
        throw new Error(`Prompt module ${moduleId} is read-only`);
      }
      if (key) this.#settings.setSetting(key, "", now);
    }

    await this.#sessionService.reloadSkills();
    return this.getContext();
  }

  async restoreAllPromptModules(): Promise<ContextSnapshot> {
    await mkdir(this.#contextDirectory, { recursive: true, mode: 0o700 });
    await writeFile(join(this.#contextDirectory, AGENTS_FILE_NAME), "", "utf8");
    const now = new Date().toISOString();
    for (const key of [
      CONTEXT_SYSTEM_PROMPT_SETTING_KEY,
      CONTEXT_PROMPT_IDENTITY_SETTING_KEY,
      CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY,
      CONTEXT_PROMPT_APPEND_SETTING_KEY,
    ]) {
      this.#settings.setSetting(key, "", now);
    }
    await this.#sessionService.reloadSkills();
    return this.getContext();
  }

  #settingKeyForModule(moduleId: ContextPromptModuleId): string | undefined {
    switch (moduleId) {
      case "custom-base":
        return CONTEXT_SYSTEM_PROMPT_SETTING_KEY;
      case "identity":
        return CONTEXT_PROMPT_IDENTITY_SETTING_KEY;
      case "documentation":
        return CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY;
      case "append":
        return CONTEXT_PROMPT_APPEND_SETTING_KEY;
      default:
        return undefined;
    }
  }

  #isNotFound(error: unknown): boolean {
    return (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    );
  }
}
