import { execFile } from "node:child_process";
import type {
  EnvironmentCheckFailureCode,
  EnvironmentCheckId,
  EnvironmentCheckResult,
  EnvironmentIntegrityResponse,
} from "@kiss-worker/protocol";

const DEFAULT_TIMEOUT_MS = 5_000;
const REQUIRED_NODE_MAJOR = 24;
const UNKNOWN_VERSION = "unknown";

type EnvironmentCheckDefinition = {
  id: EnvironmentCheckId;
  command: string;
  args: readonly string[];
};

const CHECKS: readonly EnvironmentCheckDefinition[] = [
  { id: "node", command: "node", args: ["--version"] },
  { id: "pi", command: "pi", args: ["--version"] },
  { id: "rg", command: "rg", args: ["--version"] },
  { id: "fd", command: "fd", args: ["--version"] },
];

export type EnvironmentCommandResult =
  | {
      status: "exited";
      exitCode: number;
      stdout: string;
      stderr: string;
    }
  | { status: "not-found" }
  | { status: "timed-out" }
  | { status: "error" };

export type EnvironmentCommandExecutor = (
  command: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<EnvironmentCommandResult>;

export interface EnvironmentIntegrityServiceOptions {
  execute?: EnvironmentCommandExecutor;
  now?: () => Date;
  timeoutMs?: number;
}

function defaultExecute(
  command: string,
  args: readonly string[],
  options: { timeoutMs: number },
): Promise<EnvironmentCommandResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      { timeout: options.timeoutMs, windowsHide: true },
      (error, stdout, stderr) => {
        if (error?.code === "ENOENT") {
          resolve({ status: "not-found" });
          return;
        }
        if (error?.killed === true) {
          resolve({ status: "timed-out" });
          return;
        }
        if (error) {
          if (typeof error.code !== "number") {
            resolve({ status: "error" });
            return;
          }
          resolve({
            status: "exited",
            exitCode: error.code,
            stdout,
            stderr,
          });
          return;
        }
        resolve({ status: "exited", exitCode: 0, stdout, stderr });
      },
    );
  });
}

function nodeMajorVersion(output: string): number | undefined {
  const match = output.trim().match(/^v(\d+)(?:\.\d+){0,2}$/u);
  if (!match) return undefined;
  const major = Number(match[1]);
  return Number.isSafeInteger(major) ? major : undefined;
}

function nodeVersion(output: string): string | undefined {
  const match = output.trim().match(/^v(\d+(?:\.\d+){0,2})$/u);
  return match ? `v${match[1]!.toLowerCase()}` : undefined;
}

function commandVersion(output: string): string {
  const match = output.match(
    /(?:^|\s)(v?\d+(?:\.\d+){1,2}(?:[-+][0-9A-Za-z.-]+)?)(?:\s|$)/u,
  );
  if (!match) return UNKNOWN_VERSION;
  const version = match[1]!.toLowerCase();
  return version.startsWith("v") ? version : `v${version}`;
}

function invalid(
  id: EnvironmentCheckId,
  reasonCode: EnvironmentCheckFailureCode,
  version?: string,
): EnvironmentCheckResult {
  return {
    id,
    status: "invalid",
    reasonCode,
    ...(version === undefined ? {} : { version }),
  };
}

export class EnvironmentIntegrityService {
  readonly #execute: EnvironmentCommandExecutor;
  readonly #now: () => Date;
  readonly #timeoutMs: number;

  constructor(options: EnvironmentIntegrityServiceOptions = {}) {
    this.#execute = options.execute ?? defaultExecute;
    this.#now = options.now ?? (() => new Date());
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async check(): Promise<EnvironmentIntegrityResponse> {
    const items = await Promise.all(
      CHECKS.map(async (definition) =>
        this.#checkOne(
          definition,
          await this.#execute(definition.command, definition.args, {
            timeoutMs: this.#timeoutMs,
          }),
        ),
      ),
    );

    return {
      checkedAt: this.#now().toISOString(),
      items,
    };
  }

  async #checkOne(
    definition: EnvironmentCheckDefinition,
    result: EnvironmentCommandResult,
  ): Promise<EnvironmentCheckResult> {
    if (result.status === "not-found") {
      return { id: definition.id, status: "invalid", reasonCode: "not-found" };
    }
    if (result.status === "timed-out") {
      return { id: definition.id, status: "invalid", reasonCode: "timeout" };
    }
    if (result.status === "error") {
      return {
        id: definition.id,
        status: "invalid",
        reasonCode: "execution-error",
      };
    }
    if (result.exitCode !== 0) {
      return {
        id: definition.id,
        status: "invalid",
        reasonCode: "non-zero-exit",
      };
    }

    if (definition.id === "node") {
      const major = nodeMajorVersion(result.stdout);
      if (major === undefined) {
        return invalid(definition.id, "invalid-version");
      }
      const version = nodeVersion(result.stdout) ?? UNKNOWN_VERSION;
      if (major < REQUIRED_NODE_MAJOR) {
        return invalid(definition.id, "version-too-old", version);
      }
      return { id: definition.id, status: "available", version };
    }

    return {
      id: definition.id,
      status: "available",
      version: commandVersion(result.stdout),
    };
  }
}
