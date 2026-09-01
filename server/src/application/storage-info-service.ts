import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

import type {
  StorageInfoResponse,
  StorageLocation,
  StorageLocationKind,
} from "@kiss-worker/protocol";

import type { StorageInfoPort } from "./transport-ports.js";

const MAX_ENTRIES = 100_000;
const MAX_DEPTH = 16;

export type StorageInfoPaths = {
  databasePath: string;
  piAgentDirectory: string;
  piSessionDirectory: string;
  contextDirectory: string;
};

type SizeSummary = Pick<
  StorageLocation,
  "exists" | "sizeBytes" | "fileCount" | "directoryCount"
> & { error?: string };

async function summarizePath(path: string, depth = 0): Promise<SizeSummary> {
  if (path === ":memory:") {
    return {
      exists: true,
      sizeBytes: 0,
      fileCount: 0,
      directoryCount: 0,
    };
  }

  try {
    const entry = await lstat(path);
    if (!entry.isDirectory()) {
      return {
        exists: true,
        sizeBytes: entry.isFile() ? entry.size : 0,
        fileCount: entry.isFile() ? 1 : 0,
        directoryCount: 0,
      };
    }

    if (depth >= MAX_DEPTH) {
      return {
        exists: true,
        sizeBytes: 0,
        fileCount: 0,
        directoryCount: 1,
        error: "directory-depth-limit",
      };
    }

    let sizeBytes = 0;
    let fileCount = 0;
    let directoryCount = 1;
    let visitedEntries = 0;
    const children = await readdir(path, { withFileTypes: true });
    for (const child of children) {
      visitedEntries += 1;
      if (visitedEntries > MAX_ENTRIES) {
        return {
          exists: true,
          sizeBytes,
          fileCount,
          directoryCount,
          error: "entry-count-limit",
        };
      }

      const childPath = join(path, child.name);
      if (child.isSymbolicLink()) continue;
      const summary = await summarizePath(childPath, depth + 1);
      sizeBytes = Math.min(
        Number.MAX_SAFE_INTEGER,
        sizeBytes + summary.sizeBytes,
      );
      fileCount = Math.min(MAX_ENTRIES, fileCount + summary.fileCount);
      directoryCount = Math.min(
        MAX_ENTRIES,
        directoryCount + summary.directoryCount,
      );
      if (summary.error) {
        return {
          exists: true,
          sizeBytes,
          fileCount,
          directoryCount,
          error: summary.error,
        };
      }
    }
    return { exists: true, sizeBytes, fileCount, directoryCount };
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null && "code" in error) {
      const code = (error as { code?: unknown }).code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        return { exists: false, sizeBytes: 0, fileCount: 0, directoryCount: 0 };
      }
    }
    return {
      exists: false,
      sizeBytes: 0,
      fileCount: 0,
      directoryCount: 0,
      error: "inspection-failed",
    };
  }
}

export class StorageInfoService implements StorageInfoPort {
  readonly #paths: StorageInfoPaths;

  constructor(paths: StorageInfoPaths) {
    this.#paths = paths;
  }

  async getInfo(): Promise<StorageInfoResponse> {
    const locations: Array<[StorageLocationKind, string]> = [
      ["database", this.#paths.databasePath],
      ["pi-agent", this.#paths.piAgentDirectory],
      ["sessions", this.#paths.piSessionDirectory],
      ["context", this.#paths.contextDirectory],
    ];
    const summaries = await Promise.all(
      locations.map(async ([kind, path]) => ({
        kind,
        path,
        ...(await summarizePath(path)),
      })),
    );
    return {
      checkedAt: new Date().toISOString(),
      locations: summaries,
    };
  }
}
