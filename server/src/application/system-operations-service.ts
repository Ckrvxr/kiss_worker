import { isAbsolute, resolve } from "node:path";
import type {
  SystemCommandResult,
  SystemDirectoryResponse,
  SystemFileResponse,
  SystemStatus,
} from "@kiss-worker/protocol";
import type {
  CommandDispatchResult,
  SystemCommand,
  SystemCommandPort,
} from "./command-ports.js";
import type { SystemOperationsPort } from "./transport-ports.js";

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024;
const MAX_COMMAND_LENGTH = 2_048;
const MAX_ARGUMENT_LENGTH = 4_096;
const MAX_READ_BYTES = 1_000_000;

export interface SystemOperationsPlatform {
  status(): SystemStatus;
  execute(input: {
    executable: string;
    args: readonly string[];
    cwd?: string;
    timeoutMs: number;
    maxOutputBytes: number;
  }): Promise<SystemCommandResult>;
  listDirectory(path: string, limit: number): Promise<SystemDirectoryResponse>;
  readFile(path: string, maxBytes: number): Promise<SystemFileResponse>;
  writeFile(path: string, content: string): Promise<void>;
  open(target: string): Promise<SystemCommandResult>;
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (!Number.isInteger(value)) return fallback;
  const integer = value as number;
  return Math.min(maximum, Math.max(minimum, integer));
}

function requiredText(value: string, label: string, maxLength: number): string {
  const text = value.trim();
  if (!text || text.length > maxLength || text.includes("\u0000")) {
    throw new Error(`${label} is invalid`);
  }
  return text;
}

function absolutePath(value: string, label: string): string {
  const path = requiredText(value, label, 4096);
  if (!isAbsolute(path)) throw new Error(`${label} must be absolute`);
  return resolve(path);
}

export class SystemOperationsService
  implements SystemOperationsPort, SystemCommandPort
{
  readonly #platform: SystemOperationsPlatform;

  constructor(platform: SystemOperationsPlatform) {
    this.#platform = platform;
  }

  status(): SystemStatus {
    return this.#platform.status();
  }

  listDirectory(path: string, limit = 500): Promise<SystemDirectoryResponse> {
    return this.#platform.listDirectory(
      absolutePath(path, "Directory path"),
      boundedInteger(limit, 500, 1, 2000),
    );
  }

  readFile(
    path: string,
    maxBytes = MAX_READ_BYTES,
  ): Promise<SystemFileResponse> {
    return this.#platform.readFile(
      absolutePath(path, "File path"),
      boundedInteger(maxBytes, MAX_READ_BYTES, 1, MAX_READ_BYTES),
    );
  }

  async dispatch(
    command: SystemCommand,
  ): Promise<CommandDispatchResult<SystemCommand>> {
    switch (command.type) {
      case "system.execute":
        return this.execute(command);
      case "system.write-file":
        await this.writeFile(command.path, command.content);
        return { ok: true };
      case "system.open":
        return this.open(command.target);
      default:
        throw new Error("Unknown system command");
    }
  }

  execute(input: {
    executable: string;
    args: readonly string[];
    cwd?: string;
    timeoutMs?: number;
    maxOutputBytes?: number;
  }): Promise<SystemCommandResult> {
    const executable = requiredText(
      input.executable,
      "Executable",
      MAX_COMMAND_LENGTH,
    );
    if (input.args.length > 256) throw new Error("Too many command arguments");
    const args = input.args.map((arg) => {
      if (typeof arg !== "string" || arg.length > MAX_ARGUMENT_LENGTH) {
        throw new Error("Command argument is invalid");
      }
      if (arg.includes("\u0000"))
        throw new Error("Command argument is invalid");
      return arg;
    });
    const cwd =
      input.cwd === undefined
        ? undefined
        : absolutePath(input.cwd, "Working directory");
    return this.#platform.execute({
      executable,
      args,
      ...(cwd ? { cwd } : {}),
      timeoutMs: boundedInteger(
        input.timeoutMs,
        DEFAULT_TIMEOUT_MS,
        100,
        86_400_000,
      ),
      maxOutputBytes: boundedInteger(
        input.maxOutputBytes,
        DEFAULT_MAX_OUTPUT_BYTES,
        1024,
        4_000_000,
      ),
    });
  }

  writeFile(path: string, content: string): Promise<void> {
    const target = absolutePath(path, "File path");
    if (typeof content !== "string" || content.length > 10_000_000) {
      throw new Error("File content is too large");
    }
    if (content.includes("\u0000")) throw new Error("File content is invalid");
    return this.#platform.writeFile(target, content);
  }

  open(target: string): Promise<SystemCommandResult> {
    return this.#platform.open(requiredText(target, "Open target", 4096));
  }
}
