import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AppDatabase } from "../src/storage/database.js";
import { SkillCatalogService } from "../src/application/skill-catalog-service.js";

const databases: AppDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

async function createSkill(root: string, name: string, description: string) {
  const directory = join(root, name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
  );
}

describe("SkillCatalogService", () => {
  it("scans and groups Pi-compatible skills from the two configured roots", async () => {
    const directory = await mkdtemp(join(tmpdir(), "kiss-worker-skills-"));
    const userSkillsRoot = join(directory, "user");
    const applicationSkillsRoot = join(directory, "application");
    await mkdir(userSkillsRoot);
    await mkdir(applicationSkillsRoot);
    await createSkill(userSkillsRoot, "interview-me", "Clarifies intent.");
    await createSkill(
      applicationSkillsRoot,
      "frontend-ui",
      "Builds interfaces.",
    );
    await writeFile(join(applicationSkillsRoot, "README.md"), "ignored");

    const database = new AppDatabase(":memory:");
    databases.push(database);
    const service = new SkillCatalogService(database, {
      userSkillsRoot,
      applicationSkillsRoot,
    });

    expect(service.catalog()).toMatchObject({
      groups: [
        {
          scope: "user",
          rootPath: userSkillsRoot,
          skills: [
            {
              scope: "user",
              name: "interview-me",
              description: "Clarifies intent.",
              enabled: true,
            },
          ],
        },
        {
          scope: "application",
          rootPath: applicationSkillsRoot,
          skills: [
            {
              scope: "application",
              name: "frontend-ui",
              description: "Builds interfaces.",
              enabled: true,
            },
          ],
        },
      ],
    });
  });

  it("keeps a disabled skill's files in place and applies its preference on rescan", async () => {
    const directory = await mkdtemp(join(tmpdir(), "kiss-worker-skills-"));
    const userSkillsRoot = join(directory, "user");
    const applicationSkillsRoot = join(directory, "application");
    await mkdir(userSkillsRoot);
    await mkdir(applicationSkillsRoot);
    await createSkill(userSkillsRoot, "interview-me", "Clarifies intent.");

    const database = new AppDatabase(":memory:");
    databases.push(database);
    const service = new SkillCatalogService(database, {
      userSkillsRoot,
      applicationSkillsRoot,
    });
    const skill = service.catalog().groups[0]?.skills[0];
    expect(skill).toBeDefined();

    database.setSkillPreference(skill!.id, false, "2026-08-29T00:00:00.000Z");

    expect(service.catalog().groups[0]?.skills[0]).toMatchObject({
      id: skill!.id,
      enabled: false,
    });
  });
});
