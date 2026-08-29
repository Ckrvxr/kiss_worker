import { createSignal } from "solid-js";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

import githubDark from "shiki/themes/github-dark.mjs";
import githubLight from "shiki/themes/github-light.mjs";

import langBash from "shiki/langs/bash.mjs";
import langC from "shiki/langs/c.mjs";
import langCpp from "shiki/langs/cpp.mjs";
import langCss from "shiki/langs/css.mjs";
import langDiff from "shiki/langs/diff.mjs";
import langDockerfile from "shiki/langs/dockerfile.mjs";
import langGo from "shiki/langs/go.mjs";
import langHtml from "shiki/langs/html.mjs";
import langIni from "shiki/langs/ini.mjs";
import langJava from "shiki/langs/java.mjs";
import langJavascript from "shiki/langs/javascript.mjs";
import langJson from "shiki/langs/json.mjs";
import langJsonc from "shiki/langs/jsonc.mjs";
import langJsx from "shiki/langs/jsx.mjs";
import langKotlin from "shiki/langs/kotlin.mjs";
import langLua from "shiki/langs/lua.mjs";
import langMarkdown from "shiki/langs/markdown.mjs";
import langPython from "shiki/langs/python.mjs";
import langRust from "shiki/langs/rust.mjs";
import langScss from "shiki/langs/scss.mjs";
import langSql from "shiki/langs/sql.mjs";
import langSwift from "shiki/langs/swift.mjs";
import langToml from "shiki/langs/toml.mjs";
import langTsx from "shiki/langs/tsx.mjs";
import langTypescript from "shiki/langs/typescript.mjs";
import langYaml from "shiki/langs/yaml.mjs";

const BUNDLED_LANGS = [
  langBash,
  langC,
  langCpp,
  langCss,
  langDiff,
  langDockerfile,
  langGo,
  langHtml,
  langIni,
  langJava,
  langJavascript,
  langJson,
  langJsonc,
  langJsx,
  langKotlin,
  langLua,
  langMarkdown,
  langPython,
  langRust,
  langScss,
  langSql,
  langSwift,
  langToml,
  langTsx,
  langTypescript,
  langYaml,
].map((item: any) => item.default || item);

const BUNDLED_THEMES = [githubDark, githubLight].map(
  (item: any) => item.default || item,
);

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
