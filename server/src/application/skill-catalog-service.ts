import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  loadSkillsFromDir,
  type Skill as PiSkill,
} from "@earendil-works/pi-coding-agent";
import type {
  SkillCatalog,
  SkillDescriptor,
  SkillScope,
} from "@kiss-worker/protocol";

import type { SkillPreferenceStore } from "./storage-ports.js";

export interface SkillRootPaths {
  userSkillsRoot: string;
  applicationSkillsRoot: string;
}

export interface SkillCatalogServiceOptions extends Partial<SkillRootPaths> {}

const defaultRoots = (): SkillRootPaths => {
  const home = homedir();
  return {
    userSkillsRoot: resolve(home, ".agents", "skills"),
    applicationSkillsRoot: resolve(home, ".pi", "agent", "skills"),
  };
};

function makeSkillId(scope: SkillScope, filePath: string): string {
  const digest = createHash("sha256")
    .update(`${scope}\0${resolve(filePath)}`)
    .digest("hex")
    .slice(0, 32);
  return `skill:${scope}:${digest}`;
}

function toDescriptor(
  scope: SkillScope,
  skill: PiSkill,
  enabled: boolean,
): SkillDescriptor {
  return {
    id: makeSkillId(scope, skill.filePath),
    scope,
    name: skill.name,
    description: skill.description,
    filePath: resolve(skill.filePath),
    enabled,
  };
}

export class SkillCatalogService {
  readonly #database: SkillPreferenceStore;
  readonly #roots: SkillRootPaths;

  constructor(
    database: SkillPreferenceStore,
    options: SkillCatalogServiceOptions = {},
  ) {
    this.#database = database;
    const defaults = defaultRoots();
    this.#roots = {
      userSkillsRoot: resolve(
        options.userSkillsRoot ?? defaults.userSkillsRoot,
      ),
      applicationSkillsRoot: resolve(
        options.applicationSkillsRoot ?? defaults.applicationSkillsRoot,
      ),
    };
  }

  catalog(): SkillCatalog {
    const preferences = this.#database.getSkillPreferences();
    return {
      groups: [
        this.#readGroup("user", this.#roots.userSkillsRoot, preferences),
        this.#readGroup(
          "application",
          this.#roots.applicationSkillsRoot,
          preferences,
        ),
      ],
    };
  }

  skillRoots(): readonly string[] {
    return [this.#roots.userSkillsRoot, this.#roots.applicationSkillsRoot];
  }

  enabledSkillPaths(): ReadonlySet<string> {
    return new Set(
      this.catalog()
        .groups.flatMap((group) => group.skills)
        .filter((skill) => skill.enabled)
        .map((skill) => skill.filePath),
    );
  }

  installedSkillPaths(): ReadonlySet<string> {
    return new Set(
      this.catalog()
        .groups.flatMap((group) => group.skills)
        .map((skill) => skill.filePath),
    );
  }

  setEnabled(skillId: string, enabled: boolean): SkillCatalog {
    this.getEnabled(skillId);

    this.#database.setSkillPreference(
      skillId,
      enabled,
      new Date().toISOString(),
    );
    return this.catalog();
  }

  getEnabled(skillId: string): boolean {
    const skill = this.catalog()
      .groups.flatMap((group) => group.skills)
      .find((candidate) => candidate.id === skillId);
    if (!skill) throw new Error("Installed skill not found");
    return skill.enabled;
  }

  #readGroup(
    scope: SkillScope,
    rootPath: string,
    preferences: Readonly<Record<string, boolean>>,
  ) {
    const result = loadSkillsFromDir({ dir: rootPath, source: "path" });
    const skills = result.skills
      .map((skill) => {
        const id = makeSkillId(scope, skill.filePath);
        return toDescriptor(scope, skill, preferences[id] ?? true);
      })
      .sort((left, right) =>
        left.name === right.name
          ? left.filePath.localeCompare(right.filePath)
          : left.name.localeCompare(right.name),
      );
    return { scope, rootPath, skills };
  }
}
