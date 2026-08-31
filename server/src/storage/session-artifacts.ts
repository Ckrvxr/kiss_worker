import { execFile as execFileCallback } from "node:child_process";
import { access } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import type { SessionArtifactStore } from "../application/storage-ports.js";

const execFile = promisify(execFileCallback);

export type RunCommand = (
  command: string,
  args: readonly string[],
) => Promise<void>;

export interface SystemTrashSessionArtifactStoreOptions {
  platform?: NodeJS.Platform;
  runCommand?: RunCommand;
}

function isInside(root: string, candidate: string): boolean {
  const relativePath = relative(root, candidate);
  return (
    relativePath.length > 0 &&
    relativePath !== ".." &&
    !relativePath.startsWith(`..${sep}`) &&
    !isAbsolute(relativePath)
  );
}

function appleScriptPath(filePath: string): string {
  const escaped = filePath
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\r", "\\r")
    .replaceAll("\n", "\\n");
  return `tell application "Finder" to delete POSIX file "${escaped}"`;
}

async function runCommand(
  command: string,
  args: readonly string[],
): Promise<void> {
  await execFile(command, [...args], { windowsHide: true });
}

export class SystemTrashSessionArtifactStore implements SessionArtifactStore {
  readonly #sessionRoot: string;
  readonly #platform: NodeJS.Platform;
  readonly #runCommand: RunCommand;

  constructor(
    sessionRoot: string,
    options: SystemTrashSessionArtifactStoreOptions = {},
  ) {
    this.#sessionRoot = resolve(sessionRoot);
    this.#platform = options.platform ?? process.platform;
    this.#runCommand = options.runCommand ?? runCommand;
  }

  async moveToTrash(filePath: string): Promise<void> {
    const candidate = resolve(filePath);
    if (!isInside(this.#sessionRoot, candidate)) return;
    if (extname(candidate) !== ".jsonl") return;

    try {
      await access(candidate);
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }

    switch (this.#platform) {
      case "darwin":
        await this.#runCommand("osascript", ["-e", appleScriptPath(candidate)]);
        return;
      case "linux":
        await this.#runCommand("gio", ["trash", "--", candidate]);
        return;
      case "win32":
        await this.#runCommand("powershell.exe", [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$path = $args[0]; Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($path, 'OnlyErrorDialogs', 'SendToRecycleBin')",
          candidate,
        ]);
        return;
      default:
        throw new Error(`System trash is unsupported on ${this.#platform}`);
    }
  }
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
