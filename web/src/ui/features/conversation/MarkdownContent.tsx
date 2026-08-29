import DOMPurify from "dompurify";
import { Marked } from "marked";
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";
import { getHighlighterReadySignal, highlightCode } from "./shiki-highlighter";

const markedRenderer = new Marked({
  async: false,
  breaks: true,
  gfm: true,
  renderer: {
    code({ text, lang }: { text: string; lang?: string }) {
      return highlightCode(text, lang);
    },
  },
});

function renderMarkdown(source: string): HTMLElement {
  const rendered = markedRenderer.parse(source) as string;
  const sanitized = DOMPurify.sanitize(rendered, {
    ALLOW_DATA_ATTR: true,
    FORBID_TAGS: ["style", "iframe", "object", "embed", "form", "script"],
    ADD_ATTR: ["tabindex", "style"],
    SANITIZE_NAMED_PROPS: true,
    USE_PROFILES: { html: true },
  });
  const parsedDocument = new DOMParser().parseFromString(
    sanitized,
    "text/html",
  );

  for (const link of parsedDocument.querySelectorAll("a[href]")) {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  }

  return parsedDocument.body;
}

function canPatchNode(current: ChildNode, next: ChildNode): boolean {
  if (current.nodeType !== next.nodeType) return false;
  if (current.nodeType !== Node.ELEMENT_NODE) return true;

  const currentElement = current as Element;
  const nextElement = next as Element;
  return (
    currentElement.tagName === nextElement.tagName &&
    currentElement.namespaceURI === nextElement.namespaceURI
  );
}

function syncAttributes(current: Element, next: Element): void {
  for (const attribute of Array.from(current.attributes)) {
    if (!next.hasAttribute(attribute.name)) {
      current.removeAttribute(attribute.name);
    }
  }

  for (const attribute of Array.from(next.attributes)) {
    if (current.getAttribute(attribute.name) !== attribute.value) {
      current.setAttribute(attribute.name, attribute.value);
    }
  }
}

function patchChildren(current: Node & ParentNode, next: ParentNode): void {
  let currentChild = current.firstChild;
  let nextChild = next.firstChild;

  while (nextChild) {
    if (!currentChild) {
      current.appendChild(nextChild.cloneNode(true));
      nextChild = nextChild.nextSibling;
      continue;
    }

    const followingCurrentChild = currentChild.nextSibling;
    const followingNextChild = nextChild.nextSibling;

    if (!canPatchNode(currentChild, nextChild)) {
      current.replaceChild(nextChild.cloneNode(true), currentChild);
    } else if (currentChild.nodeType === Node.ELEMENT_NODE) {
      const currentElement = currentChild as Element;
      const nextElement = nextChild as Element;
      syncAttributes(currentElement, nextElement);
      patchChildren(currentElement, nextElement);
    } else if (currentChild.nodeValue !== nextChild.nodeValue) {
      currentChild.nodeValue = nextChild.nodeValue;
    }

    currentChild = followingCurrentChild;
    nextChild = followingNextChild;
  }

  while (currentChild) {
    const followingCurrentChild = currentChild.nextSibling;
    current.removeChild(currentChild);
    currentChild = followingCurrentChild;
  }
}

export function MarkdownContent(props: {
  content: string;
  isStreaming?: boolean;
}) {
  const [displayedContent, setDisplayedContent] = createSignal(props.content);
  let pendingContent = props.content;
  let frameId: number | undefined;
  let microtaskQueued = false;
  let markdownRoot!: HTMLDivElement;

  const flushPendingContent = () => {
    frameId = undefined;
    microtaskQueued = false;
    setDisplayedContent(pendingContent);
  };

  createEffect(() => {
    pendingContent = props.content;

    if (!props.isStreaming) {
      if (frameId !== undefined && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frameId);
      }
      flushPendingContent();
      return;
    }

    if (
      pendingContent === untrack(displayedContent) ||
      frameId !== undefined ||
      microtaskQueued
    ) {
      return;
    }

    if (typeof requestAnimationFrame === "function") {
      frameId = requestAnimationFrame(flushPendingContent);
      return;
    }

    microtaskQueued = true;
    queueMicrotask(() => {
      if (microtaskQueued) flushPendingContent();
    });
  });

  onCleanup(() => {
    microtaskQueued = false;
    if (frameId !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frameId);
    }
  });

  const isHighlighterReady = getHighlighterReadySignal();

  const markdown = createMemo(() => {
    isHighlighterReady();
    return renderMarkdown(displayedContent());
  });

  createEffect(() => {
    patchChildren(markdownRoot, markdown());
  });

  return (
    <div
      aria-atomic="false"
      aria-busy={props.isStreaming ? "true" : "false"}
      aria-live={props.isStreaming ? "polite" : undefined}
      class="conversation-markdown"
      data-streaming={props.isStreaming ? "true" : "false"}
      ref={markdownRoot}
    />
  );
}
