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

function readBrowserJson(script) {
  const raw = JSON.parse(runBrowser(["eval", script]).trim());
  return typeof raw === "string" ? JSON.parse(raw) : raw;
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
  runBrowser(["wait", ".new-chat"]);
  runBrowser(["wait", "300"]);
  runBrowser(["click", 'button.sidebar-link[aria-label="Settings"]']);
  runBrowser(["wait", "300"]);
  runBrowser([
    "find",
    "role",
    "button",
    "click",
    "--name",
    "Environment integrity",
  ]);
  runBrowser(["wait", "300"]);
  const environmentIntegrityState = readBrowserJson(
    `JSON.stringify({
      items: document.querySelectorAll('.environment-integrity__item').length,
      available: document.querySelectorAll('.environment-integrity__badge--available').length,
      invalid: document.querySelectorAll('.environment-integrity__badge--invalid').length,
      reason: document.querySelector('.environment-integrity__reason')?.textContent?.trim(),
      versioned: document.querySelectorAll('.environment-integrity__version').length,
      hiddenStatus: document.querySelector('.environment-integrity [role="status"]')?.classList.contains('sr-only'),
      hasCommand: document.body.innerText.includes('node --version'),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    environmentIntegrityState.items !== 4 ||
    environmentIntegrityState.available !== 3 ||
    environmentIntegrityState.invalid !== 1 ||
    environmentIntegrityState.reason !== "Command not found" ||
    environmentIntegrityState.versioned !== 3 ||
    environmentIntegrityState.hiddenStatus !== true ||
    environmentIntegrityState.hasCommand ||
    environmentIntegrityState.overflow
  ) {
    throw new Error(
      `Environment integrity should render four checked tools: ${JSON.stringify(environmentIntegrityState)}`,
    );
  }
  runBrowser(["find", "role", "button", "click", "--name", "Re-check"]);
  runBrowser(["wait", "300"]);
  runBrowser(["find", "role", "button", "click", "--name", "Model access"]);
  runBrowser(["wait", "300"]);
  const emptyModelAccessState = readBrowserJson(
    `JSON.stringify({
      providers: document.querySelectorAll('.model-access__provider-card').length,
      emptyTitle: document.querySelector('.model-access__add-card-trigger strong')?.textContent?.trim(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    emptyModelAccessState.providers !== 0 ||
    emptyModelAccessState.emptyTitle !== "No providers added" ||
    emptyModelAccessState.overflow
  ) {
    throw new Error(
      `Model access should start empty: ${JSON.stringify(emptyModelAccessState)}`,
    );
  }
  runBrowser(["click", 'button[aria-label="Add provider"]']);
  runBrowser(["wait", "100"]);
  runBrowser(["click", 'button[aria-label="OpenRouter"]']);
  runBrowser(["wait", "300"]);
  const addedModelAccessState = readBrowserJson(
    `JSON.stringify({
      providers: document.querySelectorAll('.model-access__provider-card').length,
      dialogs: document.querySelectorAll('[role="dialog"]').length,
      title: document.querySelector('.model-access__provider-card-heading > strong')?.textContent?.trim(),
      expanded: document.querySelector('[aria-label="Collapse OpenRouter"]')?.getAttribute('aria-expanded'),
      providerSearch: Boolean(document.querySelector('.model-access__provider-search')),
      orderButtons: document.querySelectorAll('.model-access__order-button').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    addedModelAccessState.providers !== 1 ||
    addedModelAccessState.dialogs !== 0 ||
    addedModelAccessState.title !== "OpenRouter" ||
    addedModelAccessState.expanded !== "true" ||
    addedModelAccessState.providerSearch ||
    addedModelAccessState.orderButtons !== 0 ||
    addedModelAccessState.overflow
  ) {
    throw new Error(
      `Model access should add one selected provider: ${JSON.stringify(addedModelAccessState)}`,
    );
  }
  runBrowser(["click", 'button.sidebar-link[aria-label="Capabilities"]']);
  runBrowser(["wait", "300"]);
  runBrowser(["find", "role", "tab", "click", "--name", "Tools"]);
  runBrowser(["find", "role", "tab", "click", "--name", "MCP"]);
  runBrowser(["wait", "200"]);
  const emptyMcpState = readBrowserJson(
    `JSON.stringify({
      internalTab: document.querySelector('.capability-tools-subtab[aria-selected="true"]')?.textContent?.trim(),
      servers: document.querySelectorAll('.capability-mcp-server').length,
      emptyTitle: document.querySelector('.capability-mcp-empty strong')?.textContent?.trim(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    emptyMcpState.internalTab !== "MCP" ||
    emptyMcpState.servers !== 0 ||
    emptyMcpState.emptyTitle !== "No MCP servers yet" ||
    emptyMcpState.overflow
  ) {
    throw new Error(`MCP should start empty: ${JSON.stringify(emptyMcpState)}`);
  }
  runBrowser(["find", "role", "button", "click", "--name", "Add MCP server"]);
  runBrowser([
    "fill",
    "textarea.capability-mcp-json-editor",
    '{\n  "mcp-e2e": {\n    "command": "npx",\n    "args": ["-y", "example-mcp"]\n  }\n}',
  ]);
  runBrowser(["find", "role", "button", "click", "--name", "Save and load"]);
  runBrowser(["wait", "300"]);
  const savedMcpState = readBrowserJson(
    `JSON.stringify({
      servers: document.querySelectorAll('.capability-mcp-server').length,
      heading: document.querySelector('.capability-mcp-server h3')?.textContent?.trim(),
      status: document.querySelector('.capability-mcp-status')?.textContent?.trim(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    savedMcpState.servers !== 1 ||
    savedMcpState.heading !== "mcp-e2e" ||
    savedMcpState.status !== "Not connected" ||
    savedMcpState.overflow
  ) {
    throw new Error(
      `MCP server should be manageable: ${JSON.stringify(savedMcpState)}`,
    );
  }
  runBrowser(["find", "role", "button", "click", "--name", "Edit"]);
  runBrowser(["wait", "100"]);
  const editMcpState = readBrowserJson(
    `JSON.stringify({
      json: document.querySelector('textarea.capability-mcp-json-editor')?.value,
      editor: Boolean(document.querySelector('textarea.capability-mcp-json-editor')),
    })`,
  );
  if (!editMcpState.editor || !editMcpState.json.includes('"mcp-e2e"')) {
    throw new Error(
      `MCP edit should preserve the server identity: ${JSON.stringify(editMcpState)}`,
    );
  }
  runBrowser(["find", "role", "button", "click", "--name", "Cancel"]);
  runBrowser(["find", "role", "tab", "click", "--name", "Context"]);
  runBrowser(["wait", "300"]);
  const contextState = readBrowserJson(
    `JSON.stringify({
      heading: document.querySelector('.context-management-panel h2')?.textContent?.trim(),
      agentsPath: document.querySelector('.context-management__modebar code')?.textContent?.trim(),
      editors: document.querySelectorAll('.context-management__assembly textarea').length +
        (document.querySelector('#context-agents-editor') ? 1 : 0),
      readonlyModules: document.querySelectorAll('.context-management__module-preview').length,
      moduleSwitches: document.querySelectorAll('.context-management__switch').length,
      draggableModules: document.querySelectorAll('.context-management__module[draggable="true"]').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    contextState.heading !== "Context management" ||
    contextState.agentsPath !==
      "/tmp/kiss-worker-e2e/.config/kiss_worker/AGENTS.md" ||
    contextState.editors !== 6 ||
    contextState.readonlyModules !== 5 ||
    contextState.moduleSwitches !== 0 ||
    contextState.draggableModules !== 0 ||
    contextState.overflow
  ) {
    throw new Error(
      `Context management should expose Pi's fixed prompt assembly: ${JSON.stringify(contextState)}`,
    );
  }
  runBrowser([
    "fill",
    "#context-agents-editor",
    "# E2E project rules\n- Keep changes focused\n",
  ]);
  runBrowser(["click", 'button[type="submit"]']);
  runBrowser(["wait", "300"]);
  runBrowser([
    "fill",
    "#context-module-identity",
    "You are the focused E2E coding partner.",
  ]);
  runBrowser(["find", "role", "button", "click", "--name", "Save Identity"]);
  runBrowser(["wait", "300"]);
  const savedContextState = readBrowserJson(
    `JSON.stringify({
      agents: document.querySelector('#context-agents-editor')?.value,
      identity: document.querySelector('#context-module-identity')?.value,
      feedback: document.querySelector('.context-management-panel [role="status"]')?.textContent?.trim(),
    })`,
  );
  if (
    savedContextState.agents !==
      "# E2E project rules\n- Keep changes focused\n" ||
    savedContextState.identity !== "You are the focused E2E coding partner." ||
    savedContextState.feedback !== "Module saved; open sessions were reloaded."
  ) {
    throw new Error(
      `Context management should save both editors: ${JSON.stringify(savedContextState)}`,
    );
  }
  runBrowser(["find", "role", "button", "click", "--name", "Restore Identity"]);
  runBrowser(["wait", "300"]);
  const restoredContextState = readBrowserJson(
    `JSON.stringify({
      identity: document.querySelector('#context-module-identity')?.value,
      feedback: document.querySelector('.context-management-panel [role="status"]')?.textContent?.trim(),
    })`,
  );
  if (
    restoredContextState.identity !== "You are Pi's coding assistant." ||
    restoredContextState.feedback !==
      "Module restored; open sessions were reloaded."
  ) {
    throw new Error(
      `Context management should restore the built-in prompt: ${JSON.stringify(restoredContextState)}`,
    );
  }
  runBrowser(["click", ".new-chat"]);
  runBrowser(["wait", ".new-chat"]);
  runBrowser(["wait", "300"]);
  runBrowser(["click", ".model-picker__trigger"]);
  const modelOptionsState = readBrowserJson(
    `JSON.stringify({
      modelText: document.querySelector('.model-picker__trigger')?.textContent?.trim(),
      optionTexts: [...document.querySelectorAll('.model-picker__option')].map((option) => option.textContent?.trim()),
      reasoningOptions: [...document.querySelectorAll('.model-picker__option')].filter((option) => option.hasAttribute('aria-expanded')).length,
      expandedThinkingOptions: document.querySelectorAll('.model-picker__thinking-options[data-expanded="true"]').length,
      collapsedReasoningOptions: document.querySelectorAll('.model-picker__option[aria-expanded="false"]').length,
    })`,
  );
  if (
    !modelOptionsState.optionTexts.some((text) =>
      text.startsWith("OpenRouter/"),
    ) ||
    modelOptionsState.reasoningOptions !== 1 ||
    modelOptionsState.expandedThinkingOptions !== 0 ||
    modelOptionsState.collapsedReasoningOptions !== 1
  ) {
    throw new Error(
      `Model picker should start with collapsed reasoning options: ${JSON.stringify(modelOptionsState)}`,
    );
  }
  runBrowser([
    "click",
    ".model-picker__model-group:nth-child(2) > .model-picker__option",
  ]);
  runBrowser(["wait", "100"]);
  const expandedModelState = readBrowserJson(
    `JSON.stringify({
      modelText: document.querySelector('.model-picker__trigger')?.textContent?.trim(),
      modelOptions: document.querySelectorAll('.model-picker__options .model-picker__option').length,
      expandedModel: document.querySelector('.model-picker__model-group[data-expanded="true"] .model-picker__option strong')?.textContent?.trim(),
      thinkingOptions: [...document.querySelectorAll('.model-picker__thinking-option')].map((option) => option.textContent?.trim()),
      expandedThinkingOptions: document.querySelectorAll('.model-picker__thinking-options[data-expanded="true"]').length,
    })`,
  );
  if (
    expandedModelState.modelText !== modelOptionsState.modelText ||
    expandedModelState.modelOptions !== 2 ||
    expandedModelState.expandedModel !== "OpenRouter/o3-mini" ||
    expandedModelState.expandedThinkingOptions !== 1 ||
    JSON.stringify(expandedModelState.thinkingOptions) !==
      JSON.stringify(["high", "medium", "low", "off"])
  ) {
    throw new Error(
      `Selecting a reasoning model should expand its nested thinking levels: ${JSON.stringify(expandedModelState)}`,
    );
  }
  runBrowser(["find", "role", "button", "click", "--name", "low"]);
  runBrowser(["wait", "100"]);
  const modelChooserState = readBrowserJson(
    `JSON.stringify({
      modelButtons: document.querySelectorAll('.model-picker__trigger').length,
      modelText: document.querySelector('.model-picker__trigger')?.textContent?.trim(),
      menuOpen: Boolean(document.querySelector('.model-picker__popover')),
      thinkingMenuOpen: Boolean(document.querySelector('.model-picker__thinking-options')),
    })`,
  );
  if (modelChooserState.modelButtons < 1) {
    throw new Error("Composer should expose the Pi model selector");
  }
  if (
    modelChooserState.modelText !== "o3-mini · low" ||
    modelChooserState.menuOpen ||
    modelChooserState.thinkingMenuOpen
  ) {
    throw new Error(
      `Thinking option should close the model menu: ${JSON.stringify(modelChooserState)}`,
    );
  }

  runBrowser(["set", "viewport", "599", "600"]);
  runBrowser(["wait", "300"]);
  const collapsedResponsiveState = readBrowserJson(
    `JSON.stringify({
      mode: document.querySelector('.sidebar')?.dataset.layoutMode,
      sidebarWidth: document.querySelector('.sidebar')?.getBoundingClientRect().width,
      labels: document.querySelectorAll('.sidebar .sidebar-link__label').length,
      collapseControls: document.querySelectorAll('.sidebar__toggle').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (collapsedResponsiveState.mode !== "collapsed") {
    throw new Error(
      `Expected collapsed sidebar at 599px, received ${collapsedResponsiveState.mode}`,
    );
  }
  if (collapsedResponsiveState.sidebarWidth > 80) {
    throw new Error(
      `Responsive collapsed sidebar is too wide at 599px: ${collapsedResponsiveState.sidebarWidth}`,
    );
  }
  if (collapsedResponsiveState.labels !== 0) {
    throw new Error(
      "Responsive collapsed sidebar should hide navigation labels",
    );
  }
  if (collapsedResponsiveState.collapseControls !== 0) {
    throw new Error(
      "Responsive collapsed sidebar should hide the expand control",
    );
  }
  if (collapsedResponsiveState.overflow) {
    throw new Error(
      "Responsive collapsed layout has horizontal overflow at 599px",
    );
  }

  runBrowser(["set", "viewport", "499", "600"]);
  runBrowser(["wait", "300"]);
  const topbarResponsiveState = readBrowserJson(
    `JSON.stringify({
      mode: document.querySelector('.sidebar')?.dataset.layoutMode,
      sidebarWidth: document.querySelector('.sidebar')?.getBoundingClientRect().width,
      sidebarHeight: document.querySelector('.sidebar')?.getBoundingClientRect().height,
      collapseControls: document.querySelectorAll('.sidebar__toggle').length,
      scrollContentOverflow: getComputedStyle(document.querySelector('.sidebar__scroll-content')).overflowX,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (topbarResponsiveState.mode !== "topbar") {
    throw new Error(
      `Expected topbar at 499px, received ${topbarResponsiveState.mode}`,
    );
  }
  if (topbarResponsiveState.sidebarWidth > 499) {
    throw new Error(
      `Topbar exceeds viewport width at 499px: ${topbarResponsiveState.sidebarWidth}`,
    );
  }
  if (topbarResponsiveState.sidebarHeight > 72) {
    throw new Error(
      `Topbar is too tall at 499px: ${topbarResponsiveState.sidebarHeight}`,
    );
  }
  if (topbarResponsiveState.collapseControls !== 0) {
    throw new Error("Topbar should not render a collapse control");
  }
  if (topbarResponsiveState.scrollContentOverflow !== "auto") {
    throw new Error(
      "Topbar sessions/navigation should use horizontal scrolling",
    );
  }
  if (topbarResponsiveState.overflow) {
    throw new Error("Topbar layout has horizontal overflow at 499px");
  }

  runBrowser(["set", "viewport", "400", "400"]);
  runBrowser(["wait", "300"]);
  const minimumResponsiveState = readBrowserJson(
    `JSON.stringify({
      rootWidth: document.documentElement.getBoundingClientRect().width,
      bodyWidth: document.body.getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (
    minimumResponsiveState.rootWidth > 400 ||
    minimumResponsiveState.bodyWidth > 400
  ) {
    throw new Error(
      `400px viewport rendered a root wider than the viewport: ${JSON.stringify(minimumResponsiveState)}`,
    );
  }
  if (minimumResponsiveState.overflow) {
    throw new Error("Minimum 400px layout has horizontal overflow");
  }

  runBrowser([
    "click",
    'button.sidebar-link[aria-label="Settings"],button.sidebar-link[aria-label="设置"]',
  ]);
  runBrowser(["wait", "300"]);
  const settingsResponsiveState = readBrowserJson(
    `JSON.stringify({
      layoutDisplay: getComputedStyle(document.querySelector('.settings-view__layout')).display,
      navGroupsOverflowX: getComputedStyle(document.querySelector('.settings-view__nav-groups')).overflowX,
      navWidth: document.querySelector('.settings-view__nav')?.getBoundingClientRect().width,
      detailScrollHeight: document.querySelector('.settings-view__detail')?.scrollHeight,
      detailClientHeight: document.querySelector('.settings-view__detail')?.clientHeight,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (settingsResponsiveState.layoutDisplay !== "flex") {
    throw new Error("Settings should use a vertical flex layout below 600px");
  }
  if (settingsResponsiveState.navGroupsOverflowX !== "auto") {
    throw new Error(
      "Settings navigation should scroll horizontally below 600px",
    );
  }
  if (settingsResponsiveState.navWidth > 400) {
    throw new Error(
      `Settings navigation exceeds the 400px viewport: ${settingsResponsiveState.navWidth}`,
    );
  }
  if (
    settingsResponsiveState.detailScrollHeight <=
    settingsResponsiveState.detailClientHeight
  ) {
    throw new Error(
      "Settings detail should retain its own vertical scroll area",
    );
  }
  if (settingsResponsiveState.overflow) {
    throw new Error("Settings layout has horizontal overflow at 400px");
  }

  runBrowser(["click", 'button[role="combobox"]']);
  runBrowser(["click", 'button[role="option"]:last-child']);
  runBrowser(["wait", "100"]);
  const languageState = readBrowserJson(
    `JSON.stringify({
      lang: document.documentElement.lang,
      heading: document.querySelector('.settings-view h1')?.textContent?.trim(),
    })`,
  );
  if (languageState.lang !== "en-US" || languageState.heading !== "Settings") {
    throw new Error(
      `Language switch should apply immediately: ${JSON.stringify(languageState)}`,
    );
  }

  runBrowser(["open", e2eUrl]);
  runBrowser(["wait", ".new-chat"]);
  runBrowser(["set", "viewport", "1000", "800"]);
  runBrowser(["wait", "300"]);
  runBrowser(["click", ".sidebar__toggle"]);
  runBrowser(["wait", "300"]);
  runBrowser(["click", ".sidebar__toggle"]);
  runBrowser(["wait", "300"]);
  const collapsedSidebarWidth = runBrowser([
    "eval",
    "document.querySelector('.sidebar').getBoundingClientRect().width",
  ]).trim();
  if (Number(collapsedSidebarWidth) > 80) {
    throw new Error(
      `Collapsed sidebar is too wide at 1000px: ${collapsedSidebarWidth}`,
    );
  }
  runBrowser(["click", ".sidebar__toggle"]);
  runBrowser(["wait", "300"]);
  runBrowser([
    "click",
    'button.sidebar-link[aria-label="Settings"],button.sidebar-link[aria-label="设置"]',
  ]);
  runBrowser(["wait", "300"]);
  const settingsDesktopState = readBrowserJson(
    `JSON.stringify({
      detailWidth: document.querySelector('.settings-view__detail')?.getBoundingClientRect().width,
      rows: [...document.querySelectorAll('.settings-control-row')].slice(0, 3).map((row) => {
        const rowRect = row.getBoundingClientRect();
        const controlRect = row.querySelector('.settings-control-row__control')?.getBoundingClientRect();
        return {
          grid: getComputedStyle(row).gridTemplateColumns,
          controlRight: controlRect?.right,
          rowRight: rowRect.right,
        };
      }),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (settingsDesktopState.detailWidth < 500) {
    throw new Error(
      `Settings detail should be at least 500px wide at 1000px: ${settingsDesktopState.detailWidth}`,
    );
  }
  if (
    settingsDesktopState.rows.some(
      ({ grid, controlRight, rowRight }) =>
        !grid.includes(" ") ||
        controlRight == null ||
        rowRight == null ||
        Math.abs(controlRight - rowRight) > 22,
    )
  ) {
    throw new Error(
      `Settings controls should stay in a right-side column: ${JSON.stringify(settingsDesktopState.rows)}`,
    );
  }
  if (settingsDesktopState.overflow) {
    throw new Error("Settings layout has horizontal overflow at 1000px");
  }
  runBrowser(["set", "viewport", "1812", "1000"]);
  runBrowser(["wait", "300"]);
  const settingsWideState = readBrowserJson(
    `JSON.stringify({
      detailWidth: document.querySelector('.settings-view__detail')?.getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (settingsWideState.detailWidth > 800) {
    throw new Error(
      `Settings detail should be at most 800px wide at 1812px: ${settingsWideState.detailWidth}`,
    );
  }
  if (settingsWideState.overflow) {
    throw new Error("Settings layout has horizontal overflow at 1812px");
  }
  runBrowser(["open", e2eUrl]);
  runBrowser(["wait", "300"]);
  runBrowser(["set", "viewport", "1280", "800"]);
  runBrowser(["click", ".folder-picker"]);
  runBrowser(["wait", "100"]);
  runBrowser(["wait", "300"]);
  runBrowser([
    "fill",
    "textarea.task-composer__input",
    "验证本地目录和首条任务流程",
  ]);
  runBrowser(["wait", "500"]);
  runBrowser(["click", ".send-button"]);
  runBrowser(["wait", ".prompt-mode-toggle"]);
  runBrowser(["fill", "textarea.task-composer__input", "等待当前输出后再执行"]);
  runBrowser(["click", ".send-button"]);
  runBrowser(["wait", ".conversation-queue"]);
  const queuedOperationState = readBrowserJson(
    `JSON.stringify({
      message: document.querySelector('.conversation-queue__item-content p')?.textContent?.trim(),
      items: document.querySelectorAll('.conversation-queue__item').length,
      deleteDisabled: document.querySelector('.conversation-queue__delete')?.disabled,
    })`,
  );
  if (
    queuedOperationState.message !== "等待当前输出后再执行" ||
    queuedOperationState.items !== 1 ||
    queuedOperationState.deleteDisabled !== false
  ) {
    throw new Error(
      `Running-time queue feedback is incomplete: ${JSON.stringify(queuedOperationState)}`,
    );
  }
  runBrowser(["click", ".conversation-queue__delete"]);
  runBrowser(["wait", "200"]);
  if (
    readBrowserJson(
      `JSON.stringify({ items: document.querySelectorAll('.conversation-queue__item').length })`,
    ).items !== 0
  ) {
    throw new Error(
      "Deleting a queued operation should remove it once acknowledged",
    );
  }
  runBrowser(["wait", "--text", "Pi 已处理：验证本地目录和首条任务流程"]);
  runBrowser(["wait", "300"]);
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

  const richConversationState = readBrowserJson(
    `JSON.stringify({
      assistantCards: document.querySelectorAll('.conversation-message--assistant').length,
      markdownHeadings: document.querySelectorAll('.conversation-markdown h2').length,
      markdownCodeBlocks: document.querySelectorAll('.conversation-markdown pre code').length,
      markdownTables: document.querySelectorAll('.conversation-markdown table').length,
      streaming: document.querySelector('.conversation-markdown')?.dataset.streaming,
      revealTransition: getComputedStyle(document.querySelector('.conversation-process-reveal')).transitionProperty,
      turnItems: [...document.querySelectorAll('.conversation-message--assistant [data-turn-item]')].map((item) => item.getAttribute('data-turn-item')),
      processSurface: (() => {
        const process = document.querySelector('.conversation-message--assistant .conversation-process');
        const styles = process ? getComputedStyle(process) : null;
        return {
          background: styles?.backgroundColor,
          border: styles?.borderStyle,
          boxShadow: styles?.boxShadow,
        };
      })(),
    })`,
  );
  if (
    richConversationState.assistantCards !== 1 ||
    richConversationState.markdownHeadings < 1 ||
    richConversationState.markdownCodeBlocks < 1 ||
    richConversationState.markdownTables < 1 ||
    richConversationState.streaming !== "false" ||
    !richConversationState.revealTransition.includes("grid-template-rows") ||
    JSON.stringify(richConversationState.turnItems) !==
      JSON.stringify(["activity", "body", "activity", "final"]) ||
    richConversationState.processSurface.background !==
      "rgba(255, 253, 249, 0.76)" ||
    richConversationState.processSurface.border !== "solid" ||
    !richConversationState.processSurface.boxShadow.includes(
      "rgba(72, 108, 78, 0.05)",
    )
  ) {
    throw new Error(
      `Conversation should render one stable rich answer: ${JSON.stringify(richConversationState)}`,
    );
  }

  const floatingHeaderState = readBrowserJson(
    `JSON.stringify({
      headerPresent: Boolean(document.querySelector('.conversation-view__header')),
      statusPresent: Boolean(document.querySelector('.conversation-status-light')),
      titlePresent: Boolean(document.querySelector('.conversation-view__title-card')),
      messagesPaddingTop: getComputedStyle(document.querySelector('.conversation-view__messages')).paddingTop,
    })`,
  );
  if (
    floatingHeaderState.headerPresent !== false ||
    floatingHeaderState.statusPresent !== false ||
    floatingHeaderState.titlePresent !== false ||
    !floatingHeaderState.messagesPaddingTop.startsWith("44px")
  ) {
    throw new Error(
      `Conversation should keep the deleted header cards absent: ${JSON.stringify(floatingHeaderState)}`,
    );
  }

  const composerCollapseButtonState = readBrowserJson(
    `JSON.stringify({
      present: Boolean(document.querySelector('.task-composer__toggle')),
      opacity: getComputedStyle(document.querySelector('.task-composer__toggle')).opacity,
      icon: document.querySelector('.task-composer__toggle [data-icon]')?.dataset.icon,
    })`,
  );
  if (
    composerCollapseButtonState.present !== true ||
    composerCollapseButtonState.opacity !== "0" ||
    composerCollapseButtonState.icon !== "chevron-down"
  ) {
    throw new Error(
      `Composer collapse control should stay hidden until approached: ${JSON.stringify(composerCollapseButtonState)}`,
    );
  }
  runBrowser(["click", ".task-composer__toggle"]);
  runBrowser(["wait", "700"]);
  const collapsedComposerState = readBrowserJson(
    `JSON.stringify({
      collapsed: document.querySelector('.task-composer-shell')?.dataset.collapsed,
      formHidden: document.querySelector('.task-composer')?.getAttribute('aria-hidden'),
      revealHeight: document.querySelector('.task-composer-shell__content')?.getBoundingClientRect().height,
      icon: document.querySelector('.task-composer__toggle [data-icon]')?.dataset.icon,
      label: document.querySelector('.task-composer__toggle')?.getAttribute('aria-label'),
    })`,
  );
  if (
    collapsedComposerState.collapsed !== "true" ||
    collapsedComposerState.formHidden !== "true" ||
    collapsedComposerState.revealHeight !== 12 ||
    collapsedComposerState.icon !== "chevron-up" ||
    !["Expand composer", "展开输入框"].includes(collapsedComposerState.label)
  ) {
    throw new Error(
      `Composer should sink while leaving a 12px reveal: ${JSON.stringify(collapsedComposerState)}`,
    );
  }
  runBrowser(["click", ".task-composer__toggle"]);
  runBrowser(["wait", "700"]);
  if (
    readBrowserJson(
      `JSON.stringify({ collapsed: document.querySelector('.task-composer-shell')?.dataset.collapsed })`,
    ).collapsed !== "false"
  ) {
    throw new Error("Composer should restore when the expand control is used");
  }

  runBrowser(["click", ".conversation-process-toggle"]);
  runBrowser([
    "eval",
    `document.querySelector('.conversation-process[aria-hidden="false"] .conversation-process__step[data-kind="tool"] .conversation-process__step-toggle')?.click()`,
  ]);
  runBrowser(["wait", "--text", "details.diff"]);
  const structuredToolState = readBrowserJson(
    `JSON.stringify({
      fields: [...document.querySelectorAll('.conversation-tool-result__key')].map((field) => field.textContent?.trim()),
      resultText: document.querySelector('.conversation-tool-result')?.textContent,
      processHidden: document.querySelector('.conversation-process')?.getAttribute('aria-hidden'),
    })`,
  );
  for (const field of [
    "content[0].type",
    "content[0].text",
    "details.diff",
    "details.patch",
  ]) {
    if (!structuredToolState.fields.includes(field)) {
      throw new Error(`Structured tool result is missing ${field}`);
    }
  }
  if (
    !structuredToolState.resultText?.includes("项目状态已读取") ||
    structuredToolState.processHidden !== "false"
  ) {
    throw new Error(
      `Structured tool result is incomplete: ${JSON.stringify(structuredToolState)}`,
    );
  }
  runBrowser(["click", ".conversation-process-toggle"]);
  runBrowser(["wait", "200"]);

  runBrowser(["set", "viewport", "499", "600"]);
  runBrowser(["wait", "300"]);
  const conversationResponsiveState = readBrowserJson(
    `JSON.stringify({
      mode: document.querySelector('.sidebar')?.dataset.layoutMode,
      header: (() => {
        return {
          present: Boolean(document.querySelector('.conversation-view__header')),
        };
      })(),
      composer: (() => {
        const rect = document.querySelector('.conversation-view__composer')?.getBoundingClientRect();
        return rect ? { left: rect.left, right: rect.right, bottom: rect.bottom } : null;
      })(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`,
  );
  if (conversationResponsiveState.mode !== "topbar") {
    throw new Error("Conversation should use topbar navigation below 500px");
  }
  if (conversationResponsiveState.header?.present !== false) {
    throw new Error(
      `Conversation header should remain absent at 499px: ${JSON.stringify(conversationResponsiveState.header)}`,
    );
  }
  if (
    !conversationResponsiveState.composer ||
    conversationResponsiveState.composer.left < 0 ||
    conversationResponsiveState.composer.right > 499 ||
    conversationResponsiveState.composer.bottom > 600
  ) {
    throw new Error(
      `Conversation composer is clipped at 499px: ${JSON.stringify(conversationResponsiveState.composer)}`,
    );
  }
  if (conversationResponsiveState.overflow) {
    throw new Error("Conversation has horizontal overflow at 499px");
  }
  runBrowser(["set", "viewport", "1280", "800"]);
  runBrowser(["wait", "300"]);

  if (!snapshot.includes("Send message") && !snapshot.includes("发送消息")) {
    throw new Error("Expected follow-up composer in browser snapshot");
  }
  if (
    !snapshot.includes("Collapse execution process") &&
    !snapshot.includes("Expand execution process") &&
    !snapshot.includes("收起执行过程") &&
    !snapshot.includes("展开执行过程")
  ) {
    throw new Error("Expected an execution-process toggle in browser snapshot");
  }

  runBrowser(["fill", "textarea.task-composer__input", "继续验证第二轮对话"]);
  runBrowser(["click", ".send-button"]);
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

  const turnCardState = readBrowserJson(
    `JSON.stringify({
      userCards: document.querySelectorAll('.conversation-message--user').length,
      assistantCards: document.querySelectorAll('.conversation-message--assistant').length,
    })`,
  );
  if (turnCardState.userCards !== 2 || turnCardState.assistantCards !== 2) {
    throw new Error(
      `Each turn should produce exactly one user and one assistant card: ${JSON.stringify(turnCardState)}`,
    );
  }

  runBrowser([
    "eval",
    `(() => {
      const toggle = [...document.querySelectorAll('.conversation-message--assistant')]
        .at(-1)
        ?.querySelector('.conversation-process-toggle');
      if (toggle?.getAttribute('aria-expanded') !== 'true') toggle?.click();
    })()`,
  ]);
  runBrowser([
    "eval",
    `(() => {
      const toggle = [...document.querySelectorAll('.conversation-message--assistant')]
        .at(-1)
        ?.querySelector('.conversation-process__step[data-kind="thinking"] .conversation-process__step-toggle');
      if (toggle?.getAttribute('aria-expanded') !== 'true') toggle?.click();
    })()`,
  ]);
  runBrowser(["wait", "--text", "先确认当前项目状态"]);
  const expandedPageText = runBrowser(["eval", "document.body.innerText"]);
  if (!expandedPageText.includes("先确认当前项目状态")) {
    throw new Error("Expected streamed thinking in expanded process page text");
  }

  runBrowser(["click", ".new-chat"]);
  runBrowser(["click", ".folder-picker"]);
  runBrowser(["fill", "textarea.task-composer__input", "第二个用于切换的会话"]);
  runBrowser(["click", ".send-button"]);
  runBrowser(["wait", "--text", "Pi 已处理：第二个用于切换的会话"]);
  runBrowser(["wait", "--text", "stream → tools → markdown"]);
  runBrowser([
    "click",
    'button.sidebar-link[aria-label="验证本地目录和首条任务流程"]',
  ]);
  runBrowser(["wait", "--text", "Pi 已处理：继续验证第二轮对话"]);
  const firstRestoredConversation = readBrowserJson(
    `JSON.stringify({
      userMessages: [...document.querySelectorAll('.conversation-message--user')].map((message) => message.textContent),
      assistantMessages: [...document.querySelectorAll('.conversation-message--assistant')].map((message) => message.textContent),
    })`,
  );
  if (
    !firstRestoredConversation.userMessages.some((message) =>
      message.includes("继续验证第二轮对话"),
    ) ||
    firstRestoredConversation.userMessages.some((message) =>
      message.includes("第二个用于切换的会话"),
    )
  ) {
    throw new Error(
      `Switching back restored the wrong conversation: ${JSON.stringify(firstRestoredConversation)}`,
    );
  }
  runBrowser([
    "click",
    'button.sidebar-link[aria-label="第二个用于切换的会话"]',
  ]);
  runBrowser(["wait", "300"]);
  const secondRestoredConversation = readBrowserJson(
    `JSON.stringify({
      url: window.location.pathname,
      userMessages: [...document.querySelectorAll('.conversation-message--user')].map((message) => message.textContent),
      assistantMessages: [...document.querySelectorAll('.conversation-message--assistant')].map((message) => message.textContent),
    })`,
  );
  if (
    secondRestoredConversation.userMessages.length !== 1 ||
    !secondRestoredConversation.userMessages[0].includes(
      "第二个用于切换的会话",
    ) ||
    !secondRestoredConversation.assistantMessages.some((message) =>
      message.includes("Pi 已处理：第二个用于切换的会话"),
    )
  ) {
    throw new Error(
      `Switching forward restored the wrong conversation: ${JSON.stringify(secondRestoredConversation)}`,
    );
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

  const browserConsole = runBrowser(["console"]).trim();
  const consoleProblems = browserConsole
    .split("\n")
    .filter((line) => /^\[(?:error|warn|warning)\]/i.test(line.trim()));
  if (consoleProblems.length > 0) {
    throw new Error(
      `Unexpected browser console warnings: ${consoleProblems.join("\n")}`,
    );
  }

  runBrowser(["click", ".new-chat"]);
  runBrowser(["wait", "200"]);
  const homeUrl = runBrowser(["get", "url"]).trim();
  const parsedHomeUrl = new URL(homeUrl);
  const parsedE2eUrl = new URL(e2eUrl);
  if (
    parsedHomeUrl.origin !== parsedE2eUrl.origin ||
    parsedHomeUrl.pathname !== "/"
  ) {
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
