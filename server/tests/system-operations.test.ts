import { describe, expect, it, vi } from "vitest";
import type {
  SystemCommandResult,
  SystemDirectoryResponse,
  SystemFileResponse,
  SystemStatus,
} from "@kiss-worker/protocol";

import {
  SystemOperationsService,
  type SystemOperationsPlatform,
} from "../src/application/system-operations-service.js";

const status: SystemStatus = {
  platform: "darwin",
  release: "24.0.0",
  arch: "arm64",
  hostname: "kiss-worker-test",
  nodeVersion: "v24.0.0",
  homeDirectory: "/Users/test",
  uptimeSeconds: 10,
  cpuCount: 8,
  memoryBytes: 16_000,
  freeMemoryBytes: 8_000,
};

const commandResult: SystemCommandResult = {
  exitCode: 0,
  stdout: "ok",
  stderr: "",
  truncated: false,
  timedOut: false,
  durationMs: 4,
};

function createPlatform() {
  const directory: SystemDirectoryResponse = {
    path: "/tmp",
    entries: [],
    truncated: false,
  };
  const file: SystemFileResponse = {
    path: "/tmp/file.txt",
    content: "content",
    truncated: false,
  };
  return {
    platform: {
      status: vi.fn(() => status),
      execute: vi.fn(async () => commandResult),
      listDirectory: vi.fn(async () => directory),
      readFile: vi.fn(async () => file),
      writeFile: vi.fn(async () => undefined),
      open: vi.fn(async () => commandResult),
    } satisfies SystemOperationsPlatform,
    directory,
    file,
  };
}

describe("SystemOperationsService", () => {
  it("rejects unsafe paths and command arguments before reaching the platform", async () => {
    const { platform } = createPlatform();
    const service = new SystemOperationsService(platform);

    expect(() => service.readFile("relative.txt")).toThrow(
      "File path must be absolute",
    );
    expect(() =>
      service.execute({ executable: "printf", args: ["bad\u0000arg"] }),
    ).toThrow("Command argument is invalid");
    expect(() =>
      service.writeFile("/tmp/result.txt", "bad\u0000content"),
    ).toThrow("File content is invalid");

    expect(platform.readFile).not.toHaveBeenCalled();
    expect(platform.execute).not.toHaveBeenCalled();
    expect(platform.writeFile).not.toHaveBeenCalled();
  });

  it("normalizes paths and clamps read, directory, timeout, and output limits", async () => {
    const { platform, directory, file } = createPlatform();
    const service = new SystemOperationsService(platform);

    await expect(service.listDirectory("/tmp/../tmp", 0)).resolves.toBe(
      directory,
    );
    await expect(service.readFile("/tmp/../tmp/file.txt", 0)).resolves.toBe(
      file,
    );
    await service.execute({
      executable: "printf",
      args: [],
      cwd: "/tmp/../tmp",
      timeoutMs: 1,
      maxOutputBytes: 1,
    });

    expect(platform.listDirectory).toHaveBeenCalledWith("/tmp", 1);
    expect(platform.readFile).toHaveBeenCalledWith("/tmp/file.txt", 1);
    expect(platform.execute).toHaveBeenCalledWith({
      executable: "printf",
      args: [],
      cwd: "/tmp",
      timeoutMs: 100,
      maxOutputBytes: 1024,
    });
  });

  it("routes typed system commands to the same platform port", async () => {
    const { platform } = createPlatform();
    const service = new SystemOperationsService(platform);

    await expect(
      service.dispatch({
        type: "system.execute",
        executable: "printf",
        args: ["hello"],
      }),
    ).resolves.toBe(commandResult);
    await expect(
      service.dispatch({
        type: "system.write-file",
        path: "/tmp/result.txt",
        content: "hello",
      }),
    ).resolves.toEqual({ ok: true });
    await expect(
      service.dispatch({ type: "system.open", target: "/tmp/result.txt" }),
    ).resolves.toBe(commandResult);

    expect(platform.execute).toHaveBeenCalledOnce();
    expect(platform.writeFile).toHaveBeenCalledWith("/tmp/result.txt", "hello");
    expect(platform.open).toHaveBeenCalledWith("/tmp/result.txt");
  });
});
