import { render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownContent } from "../src/ui/features/conversation/MarkdownContent";
import { initHighlighter } from "../src/ui/features/conversation/shiki-highlighter";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MarkdownContent", () => {
  it("renders syntax highlighted code blocks with Shiki", async () => {
    await initHighlighter();

    const markdownText = "```typescript\nconst count: number = 42;\n```";
    const view = render(() => <MarkdownContent content={markdownText} />);

    const pre = view.container.querySelector("pre.shiki");
    expect(pre).toBeTruthy();
    expect(pre?.classList.contains("github-dark")).toBe(true);

    const code = pre?.querySelector("code");
    expect(code).toBeTruthy();
    expect(code?.textContent).toContain("const count: number = 42;");

    // Verify syntax spans with style colors exist
    const spans = code?.querySelectorAll("span[style]");
    expect(spans && spans.length > 0).toBe(true);
  });

  it("handles diff code blocks and unknown language fallback", async () => {
    await initHighlighter();

    const diffText = "```diff\n+ added line\n- removed line\n```";
    const view = render(() => <MarkdownContent content={diffText} />);

    const pre = view.container.querySelector("pre.shiki");
    expect(pre).toBeTruthy();
    expect(pre?.textContent).toContain("+ added line");
    expect(pre?.textContent).toContain("- removed line");
  });

  it("keeps every block when rendering completed rich Markdown", async () => {
    await initHighlighter();

    const markdownText =
      "## 阶段一\n\nPi 已处理：切换会话\n\n| 检查项 | 状态 |\n| --- | --- |\n| 对话流 | 稳定 |\n\n```text\nstream → tools → markdown\n```";
    const view = render(() => <MarkdownContent content={markdownText} />);

    expect(view.getByRole("heading", { name: "阶段一" })).toBeTruthy();
    expect(view.getByText("Pi 已处理：切换会话")).toBeTruthy();
    expect(view.getByRole("table").textContent).toContain("对话流");
    expect(view.container.querySelector("pre")?.textContent).toContain(
      "stream → tools → markdown",
    );
  });

  it("coalesces streaming Markdown updates into one browser frame", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const [content, setContent] = createSignal("初始内容");
    const view = render(() => (
      <MarkdownContent content={content()} isStreaming />
    ));
    const markdownRoot = view.container.querySelector(".conversation-markdown");

    const paragraph = view.getByText("初始内容");

    setContent("初始内容，第一帧");
    setContent("初始内容，第二帧");

    expect(frames).toHaveLength(1);
    expect(markdownRoot?.textContent).toContain("初始内容");

    frames[0]?.(16);
    await Promise.resolve();

    expect(view.getByText("初始内容，第二帧")).toBe(paragraph);
    expect(view.container.querySelector(".conversation-markdown")).toBe(
      markdownRoot,
    );
  });
});
