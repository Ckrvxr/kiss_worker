import { readFile } from "node:fs/promises";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const projectRoot = resolve(webRoot, "..");
const devPidFile = join(projectRoot, "qt", "build", ".kiss-worker-dev.pid");

let pid;
try {
  pid = Number((await readFile(devPidFile, "utf8")).trim());
} catch {
  throw new Error("No running task dev host was found.");
}

if (!Number.isInteger(pid) || pid <= 0) {
  throw new Error("The task dev host PID file is invalid.");
}

try {
  process.kill(pid, 0);
  process.kill(pid, "SIGUSR2");
} catch {
  throw new Error("The task dev host is no longer running.");
}

console.log(`Refreshed task dev host (pid ${pid}).`);
