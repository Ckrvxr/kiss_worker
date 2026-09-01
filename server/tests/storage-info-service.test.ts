import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StorageInfoResponseSchema } from "@kiss-worker/protocol";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";

import { StorageInfoService } from "../src/application/storage-info-service.js";

describe("StorageInfoService", () => {
  it("reports real private storage locations without reading file contents", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-storage-"));
    const piDirectory = join(root, "pi");
    const sessionDirectory = join(root, "sessions");
    const contextDirectory = join(root, "context");
    await mkdir(piDirectory);
    await mkdir(sessionDirectory);
    await mkdir(contextDirectory);
    await writeFile(join(piDirectory, "settings.json"), '{"token":"secret"}');
    await writeFile(
      join(sessionDirectory, "session.jsonl"),
      "assistant output",
    );
    await writeFile(join(contextDirectory, "AGENTS.md"), "private prompt");
    const databasePath = join(root, "app.sqlite3");
    await writeFile(databasePath, "sqlite-bytes");

    const service = new StorageInfoService({
      databasePath,
      piAgentDirectory: piDirectory,
      piSessionDirectory: sessionDirectory,
      contextDirectory,
    });

    const result = await service.getInfo();

    expect(Value.Check(StorageInfoResponseSchema, result)).toBe(true);
    expect(result.locations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "database",
          path: databasePath,
          exists: true,
          fileCount: 1,
        }),
        expect.objectContaining({
          kind: "pi-agent",
          path: piDirectory,
          exists: true,
          fileCount: 1,
        }),
        expect.objectContaining({
          kind: "sessions",
          path: sessionDirectory,
          exists: true,
          fileCount: 1,
        }),
        expect.objectContaining({
          kind: "context",
          path: contextDirectory,
          exists: true,
          fileCount: 1,
        }),
      ]),
    );
    expect(JSON.stringify(result)).not.toContain("private prompt");
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("returns a bounded absent result for a missing location", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-storage-"));

    const result = await new StorageInfoService({
      databasePath: join(root, "missing.sqlite3"),
      piAgentDirectory: join(root, "missing-pi"),
      piSessionDirectory: join(root, "missing-sessions"),
      contextDirectory: join(root, "missing-context"),
    }).getInfo();

    expect(result.locations.every((location) => !location.exists)).toBe(true);
    expect(result.locations.every((location) => location.sizeBytes === 0)).toBe(
      true,
    );
  });
});
