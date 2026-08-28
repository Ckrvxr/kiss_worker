import { spawn } from "node:child_process";
import { once } from "node:events";
import { unlink, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const defaultUiUrl = "http://127.0.0.1:4173/";
const uiUrl = new URL(process.env.KISS_WORKER_UI_URL ?? defaultUiUrl);
if (
  uiUrl.protocol !== "http:" ||
  !["127.0.0.1", "localhost"].includes(uiUrl.hostname)
) {
  throw new Error("KISS_WORKER_UI_URL must point to a local HTTP server");
}

const uiHost = uiUrl.hostname;
const uiPort = uiUrl.port || "80";
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const projectRoot = dirname(webRoot);
const qtProgram = join(projectRoot, "qt", "build", "kiss_worker_qt");
const devPidFile = join(projectRoot, "qt", "build", ".kiss-worker-dev.pid");
const children = new Set();

function start(command, args, env = process.env, cwd = process.cwd()) {
  const child = spawn(command, args, {
    cwd,
    detached: process.platform !== "win32",
    env,
    stdio: "inherit",
  });
  children.add(child);
  child.once("close", () => children.delete(child));
  return child;
}

function signalChild(child, signal) {
  if (!child.pid || child.exitCode !== null) return;
  try {
    if (process.platform !== "win32") process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    child.kill(signal);
  }
}

async function stopChildren() {
  const running = [...children].filter((child) => child.exitCode === null);
  for (const child of running) signalChild(child, "SIGTERM");
  await Promise.race([
    Promise.all(running.map((child) => once(child, "close"))),
    delay(1500),
  ]);
  for (const child of running) signalChild(child, "SIGKILL");
}

async function removeDevPidFile() {
  try {
    await unlink(devPidFile);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

async function waitForServer(server) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(`Vite exited before starting (code ${server.exitCode})`);
    }
    try {
      await fetch(uiUrl);
      return;
    } catch {
      await delay(100);
    }
  }
  throw new Error(`Vite server did not start at ${uiUrl}`);
}

function assertPortAvailable() {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: uiHost, port: uiPort });
    socket.once("connect", () => {
      socket.destroy();
      reject(new Error(`Development server port ${uiPort} is already in use`));
    });
    socket.once("error", () => {
      socket.destroy();
      resolve();
    });
  });
}

let stopping = false;
let qt;
let qtRestarting = false;
let refreshPromise = Promise.resolve();

function startQt() {
  return start(
    qtProgram,
    [],
    {
      ...process.env,
      KISS_WORKER_UI_URL: uiUrl.toString(),
    },
    projectRoot,
  );
}

async function restartQt() {
  if (stopping || !qt || qt.exitCode !== null) return;

  const currentQt = qt;
  qtRestarting = true;
  signalChild(currentQt, "SIGTERM");
  await once(currentQt, "close");
  if (stopping) return;

  qt = startQt();
  qtRestarting = false;
}

function requestRefresh() {
  refreshPromise = refreshPromise
    .then(() => restartQt())
    .catch((error) => {
      console.error(
        `Qt refresh failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return shutdown(1);
    });
}

async function shutdown(exitCode) {
  if (stopping) return;
  stopping = true;
  await stopChildren();
  await removeDevPidFile();
  process.exitCode = exitCode;
}

process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));
process.on("SIGUSR2", requestRefresh);

try {
  await assertPortAvailable();
  const vite = start(
    npmCommand,
    ["run", "dev", "--", "--host", uiHost, "--port", uiPort, "--strictPort"],
    process.env,
    webRoot,
  );
  await waitForServer(vite);
  await writeFile(devPidFile, `${process.pid}\n`, "utf8");
  qt = startQt();
  while (!stopping) {
    const exitedQt = qt;
    const [code, signal] = await once(exitedQt, "close");
    if (stopping || qtRestarting || qt !== exitedQt) continue;

    const reason = signal ? `signal ${signal}` : `code ${code}`;
    console.error(`Qt host exited unexpectedly (${reason})`);
    await shutdown(code === 0 ? 1 : (code ?? 1));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  await shutdown(1);
}
