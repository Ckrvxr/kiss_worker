import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { SystemTrashSessionArtifactStore } from "../src/storage/session-artifacts.js";

describe("SystemTrashSessionArtifactStore", () => {
  it("sends an in-root Pi session file to the platform trash command", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-trash-"));
    const sessionPath = join(root, "session.jsonl");
    await writeFile(sessionPath, "session");
    const runCommand = vi.fn(async () => {});
    const store = new SystemTrashSessionArtifactStore(root, {
      platform: "linux",
      runCommand,
    });

    await store.moveToTrash(sessionPath);

    expect(runCommand).toHaveBeenCalledWith("gio", [
      "trash",
      "--",
      sessionPath,
    ]);
  });

  it("does not process missing, non-session, or out-of-root files", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-trash-"));
    const outsideRoot = await mkdtemp(join(tmpdir(), "kiss-worker-outside-"));
    const nonSessionPath = join(root, "notes.txt");
    const outsidePath = join(outsideRoot, "session.jsonl");
    await writeFile(nonSessionPath, "notes");
    await writeFile(outsidePath, "session");
    const runCommand = vi.fn(async () => {});
    const store = new SystemTrashSessionArtifactStore(root, {
      platform: "linux",
      runCommand,
    });

    await store.moveToTrash(join(root, "missing.jsonl"));
    await store.moveToTrash(nonSessionPath);
    await store.moveToTrash(outsidePath);

    expect(runCommand).not.toHaveBeenCalled();
  });

  it("rejects unsupported platforms after validating the session file", async () => {
    const root = await mkdtemp(join(tmpdir(), "kiss-worker-trash-"));
    const sessionPath = join(root, "session.jsonl");
    await writeFile(sessionPath, "session");
    const store = new SystemTrashSessionArtifactStore(root, {
      platform: "freebsd",
      runCommand: vi.fn(async () => {}),
    });

    await expect(store.moveToTrash(sessionPath)).rejects.toThrow(
      "System trash is unsupported on freebsd",
    );
  });
});
