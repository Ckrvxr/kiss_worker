import { execFileSync, spawn } from "node:child_process";
import process from "node:process";

const root = process.cwd();
const port = "4174";
const url = `http://127.0.0.1:${port}/`;
const e2eUrl = `${url}e2e.html`;
const session = "kiss-worker-e2e";
const namespace = "kiss-worker-e2e";
const socketDirectory = "/tmp/kiss-worker-agent-browser";

function runBrowser(args) {
  return execFileSync(
    "agent-browser",
    [
      "--session",
      session,
      "--namespace",
      namespace,
      "--args",
      "--no-sandbox",
      ...args,
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        AGENT_BROWSER_NAMESPACE: namespace,
        AGENT_BROWSER_SESSION: session,
        AGENT_BROWSER_SOCKET_DIR: socketDirectory,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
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
  runBrowser(["open", e2eUrl]);
  runBrowser(["set", "viewport", "1280", "800"]);
  runBrowser(["click", 'button[aria-label="Open project folder"]']);
  runBrowser(["wait", "100"]);
  runBrowser(["wait", "300"]);
  runBrowser([
    "fill",
    'textarea[aria-label="Task prompt"]',
    "验证本地目录和首条任务流程",
  ]);
  runBrowser(["wait", "500"]);
  runBrowser(["click", 'button[aria-label="Send task"]']);
  runBrowser(["wait", "--text", "Pi 已处理：验证本地目录和首条任务流程"]);
  const snapshot = runBrowser(["snapshot", "-i", "--compact"]);
  const pageText = runBrowser(["eval", "document.body.innerText"]);
  const conversationUrl = runBrowser(["get", "url"]).trim();

  if (!conversationUrl.startsWith(`${url}conversation/`)) {
    throw new Error(`Expected conversation route, received ${conversationUrl}`);
  }

  for (const expected of [
    "验证本地目录和首条任务流程",
    "Pi 已处理：验证本地目录和首条任务流程",
  ]) {
    if (!pageText.includes(expected)) {
      throw new Error(
        `Expected ${JSON.stringify(expected)} in browser page text`,
      );
    }
  }
  if (!snapshot.includes("Send message")) {
    throw new Error("Expected follow-up composer in browser snapshot");
  }
  if (
    !snapshot.includes("Collapse execution process") &&
    !snapshot.includes("Expand execution process")
  ) {
    throw new Error("Expected an execution-process toggle in browser snapshot");
  }

  runBrowser([
    "fill",
    'textarea[aria-label="Task prompt"]',
    "继续验证第二轮对话",
  ]);
  runBrowser(["click", 'button[aria-label="Send message"]']);
  runBrowser(["wait", "--text", "Pi 已处理：继续验证第二轮对话"]);
  const followUpPageText = runBrowser(["eval", "document.body.innerText"]);
  for (const expected of [
    "继续验证第二轮对话",
    "Pi 已处理：继续验证第二轮对话",
  ]) {
    if (!followUpPageText.includes(expected)) {
      throw new Error(
        `Expected ${JSON.stringify(expected)} in follow-up page text`,
      );
    }
  }

  runBrowser(["click", 'button[aria-label="Expand execution process"]']);
  runBrowser(["wait", "--text", "先确认当前项目状态"]);
  const expandedPageText = runBrowser(["eval", "document.body.innerText"]);
  if (!expandedPageText.includes("先确认当前项目状态")) {
    throw new Error("Expected streamed thinking in expanded process page text");
  }

  const hasNoHorizontalOverflow = runBrowser([
    "eval",
    "document.documentElement.scrollWidth <= window.innerWidth",
  ]).trim();
  if (!hasNoHorizontalOverflow.includes("true")) {
    throw new Error("Conversation view has horizontal overflow");
  }

  const browserErrors = runBrowser(["errors"]).trim();
  if (browserErrors && !browserErrors.includes("No page errors")) {
    throw new Error(`Unexpected browser errors: ${browserErrors}`);
  }

  runBrowser(["back"]);
  runBrowser(["wait", "200"]);
  const homeUrl = runBrowser(["get", "url"]).trim();
  if (homeUrl !== e2eUrl) {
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
