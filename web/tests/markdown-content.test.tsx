import { render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownContent } from "../src/ui/features/conversation/MarkdownContent";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MarkdownContent", () => {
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
