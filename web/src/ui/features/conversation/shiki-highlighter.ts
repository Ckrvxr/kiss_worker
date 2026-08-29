import { createSignal } from "solid-js";
import { createHighlighter, type Highlighter } from "shiki";

const [isHighlighterReady, setIsHighlighterReady] = createSignal(false);
let highlighterInstance: Highlighter | null = null;
let initPromise: Promise<Highlighter> | null = null;

const SUPPORTED_LANGS = [
  "typescript",
  "javascript",
  "jsx",
  "tsx",
  "python",
  "go",
  "rust",
  "c",
  "cpp",
  "java",
  "kotlin",
  "swift",
  "html",
  "css",
  "scss",
  "json",
  "jsonc",
  "yaml",
  "toml",
  "markdown",
  "bash",
  "shellscript",
  "diff",
  "sql",
  "dockerfile",
  "ini",
  "lua",
];

const LANGUAGE_ALIASES: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  python3: "python",
  sh: "bash",
  zsh: "bash",
  shell: "bash",
  bash: "bash",
  diff: "diff",
  patch: "diff",
  golang: "go",
  rs: "rust",
  yml: "yaml",
  docker: "dockerfile",
  md: "markdown",
  htm: "html",
};

export function getHighlighterReadySignal() {
  return isHighlighterReady;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export async function initHighlighter(): Promise<Highlighter> {
  if (highlighterInstance) return highlighterInstance;
  if (initPromise) return initPromise;

  initPromise = createHighlighter({
    themes: ["github-dark", "github-light"],
    langs: SUPPORTED_LANGS,
  }).then((h) => {
    highlighterInstance = h;
    setIsHighlighterReady(true);
    return h;
  });

  return initPromise;
}

// Auto-trigger initialization on import
if (typeof window !== "undefined") {
  initHighlighter().catch((err) => {
    console.warn("Failed to initialize Shiki highlighter:", err);
  });
}

export function resolveLanguage(lang?: string): string {
  if (!lang) return "text";
  const clean = lang.trim().toLowerCase().split(/\s+/)[0] || "";
  return LANGUAGE_ALIASES[clean] || clean;
}

export function highlightCode(code: string, rawLang?: string): string {
  const lang = resolveLanguage(rawLang);

  if (highlighterInstance) {
    const loadedLangs = highlighterInstance.getLoadedLanguages();
    if (loadedLangs.includes(lang as any)) {
      try {
        return highlighterInstance.codeToHtml(code, {
          lang,
          theme: "github-dark",
        });
      } catch (err) {
        console.warn(`Shiki failed to highlight lang "${lang}":`, err);
      }
    } else {
      highlighterInstance
        .loadLanguage(lang as any)
        .then(() => setIsHighlighterReady(true))
        .catch(() => {});
    }
  }

  const escaped = escapeHtml(code);
  const langClass =
    lang && lang !== "text" ? ` language-${escapeHtml(lang)}` : "";
  return `<pre class="shiki github-dark${langClass}" tabindex="0"><code>${escaped}</code></pre>`;
}
