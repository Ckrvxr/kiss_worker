import { execFileSync, spawn } from "node:child_process";
import process from "node:process";

const root = process.cwd();
const port = "4174";
const url = `http://127.0.0.1:${port}/`;
const session = "kiss-worker-e2e";
const namespace = "kiss-worker-e2e";

function runBrowser(args) {
  return execFileSync(
    "agent-browser",
    ["--session", session, "--namespace", namespace, ...args],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  throw new Error(`Vite server did not start at ${url}`);
}

const server = spawn(
  "npm",
  ["run", "dev", "--", "--host", "127.0.0.1", "--port", port],
  {
    cwd: root,
    env: {
      ...process.env,
      NPM_CONFIG_CACHE:
        process.env.NPM_CONFIG_CACHE ?? "/tmp/kiss-worker-npm-cache",
    },
    stdio: "ignore",
  },
);

try {
  await waitForServer();
  runBrowser(["open", url]);
  runBrowser(["set", "viewport", "1280", "800"]);
  runBrowser(["upload", "input#folder-input", root]);
  runBrowser(["wait", "300"]);
  runBrowser([
    "fill",
    'textarea[aria-label="Task prompt"]',
    "验证本地目录和首条任务流程",
  ]);
  runBrowser(["wait", "500"]);
  runBrowser(["click", 'button[aria-label="Send task"]']);
  runBrowser(["wait", "300"]);
  const snapshot = runBrowser(["snapshot", "-i", "--compact"]);
  const conversationUrl = runBrowser(["get", "url"]).trim();

  if (!conversationUrl.startsWith(`${url}conversation/`)) {
    throw new Error(`Expected conversation route, received ${conversationUrl}`);
  }

  for (const expected of ["验证本地目录和首条任务流程", "Send message"]) {
    if (!snapshot.includes(expected)) {
      throw new Error(
        `Expected ${JSON.stringify(expected)} in browser snapshot`,
      );
    }
  }
  if (
    !snapshot.includes("Collapse execution process") &&
    !snapshot.includes("Expand execution process")
  ) {
    throw new Error("Expected an execution-process toggle in browser snapshot");
  }

  runBrowser(["back"]);
  runBrowser(["wait", "200"]);
  const homeUrl = runBrowser(["get", "url"]).trim();
  if (homeUrl !== url) {
    throw new Error(`Expected home route, received ${homeUrl}`);
  }

  console.log(
    "agent-browser e2e passed: choose folder → submit task → route → home",
  );
} finally {
  try {
    runBrowser(["close"]);
  } catch {
    // The browser may already be closed after a failed startup.
  }
  server.kill("SIGTERM");
}
