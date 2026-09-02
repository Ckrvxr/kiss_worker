import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SkillCatalogSchema } from "@kiss-worker/protocol";
import { Value } from "typebox/value";
import { afterEach, describe, expect, it } from "vitest";

import { createBootstrapAuthority } from "../src/transport/auth.js";
import { SkillCatalogService } from "../src/application/skill-catalog-service.js";
import { AppDatabase } from "../src/storage/database.js";
import { createTestServer } from "./support/create-test-server.js";

const HOST = "127.0.0.1:4173";
const ORIGIN = `http://${HOST}`;
const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("installed skills transport", () => {
  it("returns two authenticated skill groups without exposing arbitrary paths", async () => {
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
    const credentials = createBootstrapAuthority();
    const app = await createTestServer({
      bootstrapAuthority: credentials.authority,
      database,
      skillCatalogService: new SkillCatalogService(database, {
        userSkillsRoot,
        applicationSkillsRoot,
      }),
      logger: false,
      serverInstanceId: "server-skills",
    });
    apps.push(app);

    const exchange = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        host: HOST,
        origin: ORIGIN,
        "content-type": "application/json",
      },
      payload: { token: credentials.token },
    });
    const cookie = String(exchange.headers["set-cookie"]).split(";", 1)[0];
    const response = await app.inject({
      method: "GET",
      url: "/api/skills",
      headers: { host: HOST, cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(Value.Check(SkillCatalogSchema, response.json().data)).toBe(true);
    expect(response.json().data).toMatchObject({
      groups: [
        { scope: "user", rootPath: userSkillsRoot },
        { scope: "application", rootPath: applicationSkillsRoot, skills: [] },
      ],
    });
    expect(response.json().data.groups[0].skills[0]).not.toHaveProperty(
      "skillPathOverride",
    );
  });

  it("requires the local session before returning installed skills", async () => {
    const app = await createTestServer({
      logger: false,
      serverInstanceId: "server-skills-auth",
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/skills",
      headers: { host: HOST },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHORIZED");
  });
});
