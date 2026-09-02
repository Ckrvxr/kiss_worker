import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type { ServerInstanceId } from "@kiss-worker/protocol";

import { CommandDispatcher } from "../src/application/command-dispatcher.js";
import { CommandService } from "../src/application/command-service.js";
import { EventBroadcaster } from "../src/application/event-broadcaster.js";
import { ModelCommandHandler } from "../src/application/model-command-handler.js";
import { SessionCommandHandler } from "../src/application/session-command-handler.js";
import { SessionService } from "../src/application/session-service.js";
import { SettingsCommandHandler } from "../src/application/settings-command-handler.js";
import { SkillCatalogService } from "../src/application/skill-catalog-service.js";
import { SessionRegistry } from "../src/pi/session-registry.js";
import { AppDatabase } from "../src/storage/database.js";

const databases: AppDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

describe("skill commands", () => {
  it("persists one skill toggle and broadcasts the refreshed catalog", async () => {
    const directory = await mkdtemp(join(tmpdir(), "kiss-worker-skills-"));
    const userSkillsRoot = join(directory, "user");
    const applicationSkillsRoot = join(directory, "application");
    await mkdir(join(userSkillsRoot, "interview-me"), { recursive: true });
    await mkdir(applicationSkillsRoot);
    await writeFile(
      join(userSkillsRoot, "interview-me", "SKILL.md"),
      "---\nname: interview-me\ndescription: Clarifies intent.\n---\n",
    );

    const database = new AppDatabase(":memory:");
    databases.push(database);
    const broadcaster = new EventBroadcaster(
      "server-skill-command" as ServerInstanceId,
    );
    let reloadCount = 0;
    const registry = new SessionRegistry(
      {
        create: async (input) => ({
          session: {
            sessionId: input.sessionId,
            sessionFile: undefined,
            bindExtensions: async () => {},
            reloadSkills: async () => {
              reloadCount += 1;
            },
            setBuiltinTools: () => {},
            subscribe: () => () => {},
          },
          dispose: async () => {},
        }),
      },
      () => {},
    );
    await registry.open({ sessionId: "active-session" as any, cwd: "/tmp" });
    const sessionService = new SessionService(database, registry, broadcaster);
    const skillCatalogService = new SkillCatalogService(database, {
      userSkillsRoot,
      applicationSkillsRoot,
    });
    const commandService = new CommandService(
      database,
      new CommandDispatcher(
        new SessionCommandHandler(sessionService),
        new SettingsCommandHandler(
          database,
          sessionService,
          broadcaster,
          skillCatalogService,
        ),
        new ModelCommandHandler(undefined, broadcaster),
      ),
      broadcaster,
    );
    const events: unknown[] = [];
    broadcaster.subscribe((event) => events.push(JSON.parse(event)));
    const skillId = skillCatalogService.catalog().groups[0]!.skills[0]!.id;

    const receipt = await commandService.execute({
      clientCommandId: "skill-toggle-1",
      command: {
        type: "skill.set-enabled",
        skillId,
        enabled: false,
      },
    });

    expect(receipt.status).toBe("succeeded");
    expect((receipt as any).result.groups[0].skills[0]).toMatchObject({
      id: skillId,
      enabled: false,
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "skills.updated",
        payload: expect.objectContaining({
          groups: expect.any(Array),
        }),
      }),
    );
    expect(database.getSkillPreferences()[skillId]).toBe(false);
    expect(reloadCount).toBe(1);

    const eventCount = events.length;
    const duplicate = await commandService.execute({
      clientCommandId: "skill-toggle-1",
      command: {
        type: "skill.set-enabled",
        skillId,
        enabled: false,
      },
    });
    expect(duplicate.status).toBe("succeeded");
    expect(events).toHaveLength(eventCount);

    const unknown = await commandService.execute({
      clientCommandId: "skill-toggle-unknown",
      command: {
        type: "skill.set-enabled",
        skillId: "skill:user:missing",
        enabled: false,
      },
    });
    expect(unknown.status).toBe("failed");
    await registry.dispose();
  });

  it("rolls back the saved preference when Pi reload fails", async () => {
    const directory = await mkdtemp(join(tmpdir(), "kiss-worker-skills-"));
    const userSkillsRoot = join(directory, "user");
    const applicationSkillsRoot = join(directory, "application");
    await mkdir(join(userSkillsRoot, "interview-me"), { recursive: true });
    await mkdir(applicationSkillsRoot);
    await writeFile(
      join(userSkillsRoot, "interview-me", "SKILL.md"),
      "---\nname: interview-me\ndescription: Clarifies intent.\n---\n",
    );

    const database = new AppDatabase(":memory:");
    databases.push(database);
    const broadcaster = new EventBroadcaster(
      "server-skill-reload-failure" as ServerInstanceId,
    );
    const registry = new SessionRegistry(
      {
        create: async (input) => ({
          session: {
            sessionId: input.sessionId,
            sessionFile: undefined,
            bindExtensions: async () => {},
            reloadSkills: async () => {
              throw new Error("Pi reload failed");
            },
            setBuiltinTools: () => {},
            subscribe: () => () => {},
          },
          dispose: async () => {},
        }),
      },
      () => {},
    );
    await registry.open({ sessionId: "active-session" as any, cwd: "/tmp" });
    const sessionService = new SessionService(database, registry, broadcaster);
    const skillCatalogService = new SkillCatalogService(database, {
      userSkillsRoot,
      applicationSkillsRoot,
    });
    const commandService = new CommandService(
      database,
      new CommandDispatcher(
        new SessionCommandHandler(sessionService),
        new SettingsCommandHandler(
          database,
          sessionService,
          broadcaster,
          skillCatalogService,
        ),
        new ModelCommandHandler(undefined, broadcaster),
      ),
      broadcaster,
    );
    const skillId = skillCatalogService.catalog().groups[0]!.skills[0]!.id;

    const receipt = await commandService.execute({
      clientCommandId: "skill-toggle-reload-failure",
      command: {
        type: "skill.set-enabled",
        skillId,
        enabled: false,
      },
    });

    expect(receipt.status).toBe("failed");
    expect(skillCatalogService.getEnabled(skillId)).toBe(true);
    expect(database.getSkillPreferences()[skillId]).toBe(true);
    await registry.dispose();
  });
});
