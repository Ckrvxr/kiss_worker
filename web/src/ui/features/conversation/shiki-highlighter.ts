import { createSignal } from "solid-js";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const BUNDLED_LANGS = [
  import("shiki/langs/bash.mjs"),
  import("shiki/langs/c.mjs"),
  import("shiki/langs/cpp.mjs"),
  import("shiki/langs/css.mjs"),
  import("shiki/langs/diff.mjs"),
  import("shiki/langs/dockerfile.mjs"),
  import("shiki/langs/go.mjs"),
  import("shiki/langs/html.mjs"),
  import("shiki/langs/ini.mjs"),
  import("shiki/langs/java.mjs"),
  import("shiki/langs/javascript.mjs"),
  import("shiki/langs/json.mjs"),
  import("shiki/langs/jsonc.mjs"),
  import("shiki/langs/jsx.mjs"),
  import("shiki/langs/kotlin.mjs"),
  import("shiki/langs/lua.mjs"),
  import("shiki/langs/markdown.mjs"),
  import("shiki/langs/python.mjs"),
  import("shiki/langs/rust.mjs"),
  import("shiki/langs/scss.mjs"),
  import("shiki/langs/sql.mjs"),
  import("shiki/langs/swift.mjs"),
  import("shiki/langs/toml.mjs"),
  import("shiki/langs/tsx.mjs"),
  import("shiki/langs/typescript.mjs"),
  import("shiki/langs/yaml.mjs"),
];

const BUNDLED_THEMES = [import("shiki/themes/github-dark.mjs")];

const [isHighlighterReady, setIsHighlighterReady] = createSignal(false);
let highlighterInstance: HighlighterCore | null = null;
let initPromise: Promise<HighlighterCore> | null = null;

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
  go: "go",
  rs: "rust",
  rust: "rust",
  yml: "yaml",
  yaml: "yaml",
  docker: "dockerfile",
  dockerfile: "dockerfile",
  md: "markdown",
  htm: "html",
  html: "html",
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

export async function initHighlighter(): Promise<HighlighterCore> {
  if (highlighterInstance) return highlighterInstance;
  if (initPromise) return initPromise;

  initPromise = createHighlighterCore({
    themes: BUNDLED_THEMES,
    langs: BUNDLED_LANGS,
    engine: createJavaScriptRegexEngine(),
  })
    .then((h) => {
      highlighterInstance = h;
      setIsHighlighterReady(true);
      return h;
    })
    .catch((err) => {
      console.error("Failed to initialize Shiki highlighter:", err);
      initPromise = null;
      throw err;
    });

  return initPromise;
}

// Auto-trigger initialization on import
initHighlighter().catch(() => {});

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
    }
  }

  const escaped = escapeHtml(code);
  const langClass =
    lang && lang !== "text" ? ` language-${escapeHtml(lang)}` : "";
  return `<pre class="shiki github-dark${langClass}" tabindex="0"><code>${escaped}</code></pre>`;
}
