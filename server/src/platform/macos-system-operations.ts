import { spawn } from "node:child_process";
import { open, readdir, stat, writeFile, mkdir, lstat } from "node:fs/promises";
import {
  homedir,
  hostname,
  platform,
  release,
  totalmem,
  freemem,
  cpus,
} from "node:os";
import type {
  SystemCommandResult,
  SystemDirectoryEntry,
  SystemDirectoryResponse,
  SystemFileResponse,
  SystemStatus,
} from "@kiss-worker/protocol";
import type { SystemOperationsPlatform } from "../application/system-operations-service.js";

const MAX_CAPTURE_BYTES = 4_000_000;
type ByteBuffer = Buffer<ArrayBufferLike>;

function appendOutput(
  current: ByteBuffer,
  chunk: ByteBuffer,
  limit: number,
): { value: ByteBuffer; truncated: boolean } {
  if (current.length >= limit) return { value: current, truncated: true };
  const remaining = limit - current.length;
  if (chunk.length <= remaining)
    return { value: Buffer.concat([current, chunk]), truncated: false };
  return {
    value: Buffer.concat([current, chunk.subarray(0, remaining)]),
    truncated: true,
  };
}

function entryType(entry: {
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}): SystemDirectoryEntry["type"] {
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "directory";
  if (entry.isSymbolicLink()) return "symlink";
  return "other";
}

export class MacosSystemOperations implements SystemOperationsPlatform {
  status(): SystemStatus {
    return {
      platform: platform(),
      release: release(),
      arch: process.arch,
      hostname: hostname(),
      nodeVersion: process.version,
      homeDirectory: homedir(),
      uptimeSeconds: Math.max(0, Math.floor(process.uptime())),
      cpuCount: Math.max(1, cpus().length),
      memoryBytes: totalmem(),
      freeMemoryBytes: freemem(),
    };
  }

  execute(input: {
    executable: string;
    args: readonly string[];
    cwd?: string;
    timeoutMs: number;
    maxOutputBytes: number;
  }): Promise<SystemCommandResult> {
    const limit = Math.min(MAX_CAPTURE_BYTES, input.maxOutputBytes);
    const started = Date.now();
    return new Promise((resolve) => {
      let stdout: ByteBuffer = Buffer.alloc(0);
      let stderr: ByteBuffer = Buffer.alloc(0);
      let truncated = false;
      let timedOut = false;
      let settled = false;
      const child = spawn(input.executable, [...input.args], {
        ...(input.cwd ? { cwd: input.cwd } : {}),
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const timeout = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        const killTimer = setTimeout(() => child.kill("SIGKILL"), 1000);
        killTimer.unref();
      }, input.timeoutMs);
      timeout.unref();

      child.stdout.on("data", (chunk: Buffer) => {
        const result = appendOutput(stdout, Buffer.from(chunk), limit);
        stdout = result.value;
        truncated ||= result.truncated;
      });
      child.stderr.on("data", (chunk: Buffer) => {
        const result = appendOutput(stderr, Buffer.from(chunk), limit);
        stderr = result.value;
        truncated ||= result.truncated;
      });
      child.once("error", (error) => {
        if (settled) return;
        stderr = Buffer.from(error.message.slice(0, limit));
        settled = true;
        clearTimeout(timeout);
        resolve({
          exitCode: null,
          stdout: stdout.toString("utf8"),
          stderr: stderr.toString("utf8"),
          truncated,
          timedOut,
          durationMs: Date.now() - started,
        });
      });
      child.once("close", (exitCode, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve({
          exitCode,
          ...(signal ? { signal } : {}),
          stdout: stdout.toString("utf8"),
          stderr: stderr.toString("utf8"),
          truncated,
          timedOut,
          durationMs: Date.now() - started,
        });
      });
    });
  }

  async listDirectory(
    path: string,
    limit: number,
  ): Promise<SystemDirectoryResponse> {
    const entries = await readdir(path, { withFileTypes: true });
    const selected = entries.slice(0, limit);
    const output: SystemDirectoryEntry[] = [];
    for (const entry of selected) {
      let sizeBytes = 0;
      if (entry.isFile()) {
        try {
          sizeBytes = (await stat(`${path}/${entry.name}`)).size;
        } catch {
          sizeBytes = 0;
        }
      }
      output.push({ name: entry.name, type: entryType(entry), sizeBytes });
    }
    output.sort((left, right) => left.name.localeCompare(right.name));
    return {
      path,
      entries: output,
      truncated: entries.length > selected.length,
    };
  }

  async readFile(path: string, maxBytes: number): Promise<SystemFileResponse> {
    const handle = await open(path, "r");
    try {
      const buffer = Buffer.alloc(maxBytes + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return {
        path,
        content: buffer
          .subarray(0, Math.min(bytesRead, maxBytes))
          .toString("utf8"),
        truncated: bytesRead > maxBytes,
      };
    } finally {
      await handle.close();
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    try {
      const existing = await lstat(path);
      if (existing.isSymbolicLink())
        throw new Error("Refusing to overwrite a symbolic link");
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await mkdir(path.slice(0, Math.max(1, path.lastIndexOf("/"))), {
      recursive: true,
      mode: 0o700,
    });
    await writeFile(path, content, { encoding: "utf8", mode: 0o600 });
  }

  open(target: string): Promise<SystemCommandResult> {
    return this.execute({
      executable: "open",
      args: [target],
      timeoutMs: 30_000,
      maxOutputBytes: 64 * 1024,
    });
  }
}
