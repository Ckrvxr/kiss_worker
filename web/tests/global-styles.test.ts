import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const globalStyles = readFileSync(
  resolve(process.cwd(), "src/ui/styles/global.css"),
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

describe("conversation header styling", () => {
  it("keeps the header compact and styles its contents as floating cards", () => {
    const conversationView = getCssBlock("\\.conversation-view");
    const header = getCssBlock("\\.conversation-view__header");
    const messages = getCssBlock("\\.conversation-view__messages");
    const titleCard = getCssBlock("\\.conversation-view__title-card");
    const statusCard = getCssBlock("\\.conversation-status-light");
    const composer = getCssBlock(
      "\\.conversation-view__composer \\.task-composer",
    );
    const heading = getCssBlock("\\.conversation-view h1");

    expect(conversationView).toContain(
      "--conversation-header-clearance: 82px;",
    );
    expect(conversationView).toContain(
      "--conversation-float-shadow: 0 8px 22px rgba(72, 108, 78, 0.07);",
    );
    expect(header).toContain("position: absolute;");
    expect(header).toContain("pointer-events: none;");
    expect(header).toContain("background: transparent;");
    expect(header).toContain("border-bottom: 0;");
    expect(messages).toContain(
      "padding: var(--conversation-header-clearance) 42px 24px;",
    );
    expect(titleCard).toContain("flex: 0 1 auto;");
    expect(titleCard).toContain("width: fit-content;");
    expect(titleCard).toContain("max-width: min(680px, calc(100% - 64px));");
    expect(titleCard).toContain("background: var(--surface);");
    expect(titleCard).toContain(
      "box-shadow: var(--conversation-float-shadow);",
    );
    expect(statusCard).toContain(
      "box-shadow: var(--conversation-float-shadow);",
    );
    expect(composer).toContain("box-shadow: var(--conversation-float-shadow);");
    expect(heading).toContain("width: auto;");
  });
});

describe("model picker popover styling", () => {
  it("opens above the composer trigger", () => {
    const trigger = getCssBlock("\\.model-picker__trigger");
    const popover = getCssBlock("\\.model-picker__popover");

    expect(trigger).toContain("padding: 7px 9px;");
    expect(trigger).toContain("color: var(--ink);");
    expect(trigger).toContain("background: var(--green-pale);");
    expect(trigger).toContain("border-radius: 12px;");
    expect(trigger).toContain("font-size: 13px;");
    expect(trigger).toContain("font-weight: 900;");
    expect(popover).toContain("top: auto;");
    expect(popover).toContain("bottom: calc(100% + 9px);");
    expect(popover).toContain("width: fit-content;");
    expect(popover).toContain("min-width: min(220px, calc(100vw - 40px));");
    expect(popover).toContain("max-width: min(360px, calc(100vw - 40px));");
  });
});
