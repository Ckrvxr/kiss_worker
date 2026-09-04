import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const globalStyles = readFileSync(
  resolve(process.cwd(), "src/ui/styles/global.css"),
  "utf8",
);
const designSystemStyles = readFileSync(
  resolve(process.cwd(), "src/ui/styles/design-system.css"),
  "utf8",
);

function getFontFaceBlocks(fontFamily: string) {
  return [...globalStyles.matchAll(/@font-face \{([\s\S]*?)\n\}/g)]
    .map((match) => match[1])
    .filter((block) => block.includes(`font-family: "${fontFamily}";`));
}

function getCssBlock(selector: string) {
  return globalStyles.match(
    new RegExp(`${selector} \\{([\\s\\S]*?)\\n\\}`),
  )?.[1];
}

describe("global typography", () => {
  it("uses Nunito for proportional western text without changing CJK or monospace fonts", () => {
    const nunitoFaces = getFontFaceBlocks("Nunito");
    const rootFontFamily = globalStyles.match(
      /:root \{[\s\S]*?font-family:\s*([\s\S]*?);\n  --font-mono:/,
    )?.[1];

    expect(nunitoFaces).toHaveLength(2);
    expect(nunitoFaces[0]).toContain(
      'src: url("../../assets/fonts/Nunito/Nunito-VariableFont_wght.ttf")',
    );
    expect(nunitoFaces[1]).toContain(
      'src: url("../../assets/fonts/Nunito/Nunito-Italic-VariableFont_wght.ttf")',
    );
    expect(
      nunitoFaces.every((block) => block.includes("font-weight: 200 1000;")),
    ).toBe(true);
    expect(nunitoFaces.every((block) => block.includes("unicode-range:"))).toBe(
      true,
    );
    expect(
      nunitoFaces.every(
        (block) =>
          !block.includes("U+2E80-2EFF") && !block.includes("U+4E00-9FFF"),
      ),
    ).toBe(true);
    expect(rootFontFamily?.trim().startsWith('"Nunito"')).toBe(true);
    expect(rootFontFamily).toContain('"KURIYAMAKOUCHIFONT"');
    expect(globalStyles).not.toMatch(
      /--font-mono:[\s\S]*?Nunito[\s\S]*?font-synthesis:/,
    );
  });
});

describe("conversation layout styling", () => {
  it("removes the deleted header cards while keeping content below the titlebar", () => {
    const conversationView = getCssBlock("\\.conversation-view");
    const messages = getCssBlock("\\.conversation-view__messages");
    const composer = getCssBlock(
      "\\.conversation-view__composer \\.task-composer",
    );

    expect(conversationView).not.toContain("--conversation-header-clearance:");
    expect(conversationView).toContain(
      "--conversation-float-shadow: 0 8px 22px rgba(72, 108, 78, 0.07);",
    );
    expect(messages).toContain("padding: 44px 42px 24px;");
    expect(composer).toContain("box-shadow: var(--conversation-float-shadow);");
    expect(globalStyles).not.toContain(".conversation-view__header");
    expect(globalStyles).not.toContain(".conversation-view__title-card");
    expect(globalStyles).not.toContain(".conversation-status-light");
  });

  it("draws thin rounded rules on both sides of conversation time nodes", () => {
    const separator = getCssBlock("\\.conversation-time-separator");

    expect(separator).toContain("display: flex;");
    expect(separator).toContain("width: 100%;");
    expect(globalStyles).toContain(
      ".conversation-time-separator::before,\n.conversation-time-separator::after",
    );
    expect(globalStyles).toContain("height: 1px;");
    expect(globalStyles).toContain("border-radius: 999px;");
  });
});

describe("composer collapse styling", () => {
  it("uses the measured composer height for a visible 500ms spring transition", () => {
    const shell = getCssBlock("\\.task-composer-shell");
    const collapsedShell = getCssBlock(
      '\\.task-composer-shell\\[data-collapsed="true"\\]',
    );
    const content = getCssBlock("\\.task-composer-shell__content");

    expect(shell).toContain("--task-composer-reveal-height: 12px;");
    expect(shell).toContain("transition: transform 500ms var(--ease-spring);");
    expect(collapsedShell).toContain("transform: translateY(8px);");
    expect(content).toContain(
      "height: var(--task-composer-expanded-height, auto);",
    );
    expect(content).toContain("transition: height 500ms ease-out;");
    expect(globalStyles).toContain(
      '.task-composer-shell[data-collapsed="true"] .task-composer-shell__content',
    );
    expect(globalStyles).toContain(
      "height: var(--task-composer-reveal-height);",
    );
    expect(globalStyles).toContain(
      "--ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);",
    );
  });
});

describe("model picker popover styling", () => {
  it("opens above the composer trigger", () => {
    const trigger = getCssBlock("\\.model-picker__trigger");
    const popover = getCssBlock("\\.model-picker__popover");
    const folderIcon = getCssBlock("\\.folder-picker__icon");

    expect(trigger).toContain("padding: 7px 9px;");
    expect(trigger).toContain("color: var(--ink);");
    expect(trigger).toContain("background: var(--green-pale);");
    expect(trigger).toContain("border-radius: 12px;");
    expect(trigger).toContain("font-size: 13px;");
    expect(trigger).toContain("font-weight: 900;");
    expect(folderIcon).toContain("color: inherit;");
    expect(globalStyles).not.toContain(".model-picker__trigger svg:last-child");
    expect(globalStyles).not.toContain(".folder-picker__chevron");
    expect(popover).toContain("top: auto;");
    expect(popover).toContain("bottom: calc(100% + 9px);");
    expect(popover).toContain("width: fit-content;");
    expect(popover).toContain("min-width: min(220px, calc(100vw - 40px));");
    expect(popover).toContain("max-width: min(360px, calc(100vw - 40px));");
  });
});

describe("model access heading styling", () => {
  it("anchors the model list title at the top and matches the development heading scale", () => {
    const heading = getCssBlock(
      "\\.model-access__provider-card-detail \\.model-access__models-heading",
    );
    const title = getCssBlock("\\.model-access__models-heading h4");

    expect(heading).toContain("align-items: flex-start;");
    expect(title).toContain("font-size: 16px;");
    expect(title).toContain("line-height: 1.25;");
    expect(globalStyles).not.toContain(".model-access__models-heading p");
    expect(globalStyles).not.toContain(
      ".model-access__provider-card-detail .model-access__models-heading h4",
    );
  });
});

describe("provider authentication styling", () => {
  it("keeps a hidden OAuth action hidden when the visible state uses grid", () => {
    const hiddenAction = getCssBlock(
      "\\.settings-auth-method-action\\[hidden\\]",
    );

    expect(hiddenAction).toContain("display: none;");
  });
});

describe("responsive shell styling", () => {
  it("keeps collapsed and compact navigation dimensions after design tokens load", () => {
    expect(designSystemStyles).toContain(
      ".app-shell .sidebar.sidebar--collapsed {",
    );
    expect(designSystemStyles).toContain("width: 68px;");
    expect(designSystemStyles).toContain(
      ".app-shell .sidebar.sidebar--topbar {",
    );
    expect(designSystemStyles).toContain("width: 100%;");
    expect(designSystemStyles).toContain("padding: 8px 10px;");
  });

  it("stacks page header actions before they squeeze the title on tablets", () => {
    expect(designSystemStyles).toContain(
      "@media (max-width: 900px) {\n  .ui-page-header {",
    );
    expect(designSystemStyles).toContain(
      ".ui-page-header__actions {\n    width: 100%;",
    );
  });

  it("keeps capability navigation reachable in a compact viewport", () => {
    expect(designSystemStyles).toContain(
      "@media (max-width: 600px) {\n  .capabilities-tabs {",
    );
    expect(designSystemStyles).toContain(
      "grid-template-columns: repeat(2, minmax(0, 1fr));",
    );
    expect(designSystemStyles).toContain(
      ".capabilities-tab {\n    min-width: 0;",
    );
  });
});
