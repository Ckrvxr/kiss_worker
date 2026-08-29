import { describe, expect, it } from "vitest";

import {
  EnvironmentIntegrityService,
  type EnvironmentCommandExecutor,
  type EnvironmentCommandResult,
} from "../src/application/environment-integrity-service.js";

const checkedAt = "2026-08-29T00:00:00.000Z";

function exited(stdout: string, exitCode = 0): EnvironmentCommandResult {
  return { status: "exited", exitCode, stdout, stderr: "" };
}

function createService(
  results: Record<string, EnvironmentCommandResult>,
  calls: Array<{
    command: string;
    args: readonly string[];
    timeoutMs: number;
  }> = [],
): EnvironmentIntegrityService {
  const execute: EnvironmentCommandExecutor = async (
    command,
    args,
    options,
  ) => {
    calls.push({ command, args, timeoutMs: options.timeoutMs });
    return results[command] ?? { status: "error" };
  };
  return new EnvironmentIntegrityService({
    execute,
    now: () => new Date(checkedAt),
  });
}

describe("EnvironmentIntegrityService", () => {
  it("reports all fixed environment commands as available", async () => {
    const calls: Array<{
      command: string;
      args: readonly string[];
      timeoutMs: number;
    }> = [];
    const service = createService(
      {
        node: exited("v24.1.0\n"),
        pi: exited("pi 0.84.3\n"),
        rg: exited("ripgrep 14.1.0\n"),
        fd: exited("fd 10.2.0\n"),
      },
      calls,
    );

    const result = await service.check();

    expect(result).toEqual({
      checkedAt,
      items: [
        { id: "node", status: "available", version: "v24.1.0" },
        { id: "pi", status: "available", version: "v0.84.3" },
        { id: "rg", status: "available", version: "v14.1.0" },
        { id: "fd", status: "available", version: "v10.2.0" },
      ],
    });
    expect(calls).toEqual([
      { command: "node", args: ["--version"], timeoutMs: 5000 },
      { command: "pi", args: ["--version"], timeoutMs: 5000 },
      { command: "rg", args: ["--version"], timeoutMs: 5000 },
      { command: "fd", args: ["--version"], timeoutMs: 5000 },
    ]);
  });

  it("rejects Node.js versions below the required major version", async () => {
    const service = createService({
      node: exited("v23.9.0\n"),
      pi: exited("pi 0.84.3\n"),
      rg: exited("ripgrep 14.1.0\n"),
      fd: exited("fd 10.2.0\n"),
    });

    const result = await service.check();

    expect(result.items[0]).toEqual({
      id: "node",
      status: "invalid",
      reasonCode: "version-too-old",
      version: "v23.9.0",
    });
  });

  it("maps missing, failed, timed out, and malformed commands to stable reasons", async () => {
    const service = createService({
      node: exited("not-a-version\n"),
      pi: { status: "not-found" },
      rg: exited("", 1),
      fd: { status: "timed-out" },
    });

    const result = await service.check();

    expect(result.items).toEqual([
      { id: "node", status: "invalid", reasonCode: "invalid-version" },
      { id: "pi", status: "invalid", reasonCode: "not-found" },
      { id: "rg", status: "invalid", reasonCode: "non-zero-exit" },
      { id: "fd", status: "invalid", reasonCode: "timeout" },
    ]);
  });

  it("keeps one command failure from hiding the other results", async () => {
    const service = createService({
      node: { status: "error" },
      pi: exited("pi 0.84.3\n"),
      rg: exited("ripgrep 14.1.0\n"),
      fd: exited("fd 10.2.0\n"),
    });

    const result = await service.check();

    expect(result.items).toEqual([
      { id: "node", status: "invalid", reasonCode: "execution-error" },
      { id: "pi", status: "available", version: "v0.84.3" },
      { id: "rg", status: "available", version: "v14.1.0" },
      { id: "fd", status: "available", version: "v10.2.0" },
    ]);
  });
});
