import type { Translate } from "../../../i18n/i18n";
import type { IconName } from "../../components/Icon";

export type ToolDisplayStatus = "running" | "completed" | "error";
export type ToolDisplayTone = "read" | "shell" | "write" | "search" | "generic";

export type ToolPresentationInput = {
  name: string;
  arguments?: string;
  output: string;
  isError?: boolean;
  status?: ToolDisplayStatus;
};

export type ToolPresentation = {
  action: string;
  subject: string;
  context: string;
  result: string;
  icon: IconName;
  tone: ToolDisplayTone;
  monospace: boolean;
};

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

function parseRecord(value: string | undefined): JsonRecord {
  if (!value) return {};
  try {
    return record(JSON.parse(value)) ?? {};
  } catch {
    return {};
  }
}

function textContent(value: unknown): { text: string; hasImage: boolean } {
  if (typeof value === "string") return { text: value, hasImage: false };
  if (!Array.isArray(value)) return { text: "", hasImage: false };
  const text = value
    .map((item) => record(item))
    .filter((item): item is JsonRecord => item !== undefined)
    .map((item) => (typeof item.text === "string" ? item.text : ""))
    .filter(Boolean)
    .join("\n");
  return {
    text,
    hasImage: value.some((item) => record(item)?.type === "image"),
  };
}

function parseResult(output: string): {
  text: string;
  details: JsonRecord;
  hasImage: boolean;
} {
  try {
    const parsed: unknown = JSON.parse(output);
    const result = record(parsed);
    if (!result) return { text: output, details: {}, hasImage: false };
    const content = textContent(result.content);
    return {
      text: content.text || output,
      details: record(result.details) ?? {},
      hasImage: content.hasImage,
    };
  } catch {
    return { text: output, details: {}, hasImage: false };
  }
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function lineCount(value: string): number {
  return value.length === 0 ? 0 : value.split(/\r\n|\r|\n/).length;
}

function formatBytes(value: string): string {
  const bytes = new TextEncoder().encode(value).byteLength;
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024)
    return `${kilobytes.toFixed(kilobytes < 10 ? 1 : 0)} KB`;
  return `${(kilobytes / 1024).toFixed(1)} MB`;
}

function firstLine(value: string): string {
  return (
    value
      .split(/\r\n|\r|\n/)
      .find((line) => line.trim())
      ?.trim() ?? ""
  );
}

function displayError(text: string): string {
  return firstLine(text).replace(/^Error:\s*/i, "");
}

function action(t: Translate, name: string, status: ToolDisplayStatus): string {
  return t(`conversation.toolDisplay.action.${name}.${status}`);
}

function range(args: JsonRecord): string {
  const offset = number(args.offset);
  const limit = number(args.limit);
  if (offset === undefined && limit === undefined) return "";
  const start = offset ?? 1;
  return limit === undefined ? `L${start}–` : `L${start}–${start + limit - 1}`;
}

function resultLines(text: string): string[] {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\[.*\]$/.test(line));
}

function quoted(value: string): string {
  return `"${value}"`;
}

function shellSubject(prefix: string, command: string): string {
  const oneLine = command
    .replace(/\r\n|\r|\n/g, " ↵ ")
    .replace(/[\t ]+/g, " ")
    .trim();
  return `${prefix} ${oneLine || "…"}`;
}

function shellError(text: string, t: Translate): string {
  const exitCode = text.match(/(?:exited with code|exit code)\s+(\d+)/i)?.[1];
  if (exitCode)
    return t("conversation.toolDisplay.shell.exitCode", { code: exitCode });
  const timeout = text.match(/timed out after\s+(\d+)\s+seconds?/i)?.[1];
  if (timeout)
    return t("conversation.toolDisplay.shell.timedOut", { seconds: timeout });
  if (/aborted/i.test(text)) return t("conversation.toolDisplay.shell.aborted");
  return displayError(text);
}

function diffStats(diff: string): { additions: number; removals: number } {
  let additions = 0;
  let removals = 0;
  for (const line of diff.split(/\r\n|\r|\n/)) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    if (line.startsWith("-") && !line.startsWith("---")) removals += 1;
  }
  return { additions, removals };
}

function firstArgument(args: JsonRecord): string {
  for (const [key, value] of Object.entries(args)) {
    if (
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean"
    )
      continue;
    const rendered = String(value);
    return `${key}=${rendered.length > 60 ? `${rendered.slice(0, 57)}…` : rendered}`;
  }
  return "";
}

export function presentTool(
  input: ToolPresentationInput,
  t: Translate,
): ToolPresentation {
  const args = parseRecord(input.arguments);
  const output = parseResult(input.output);
  const status: ToolDisplayStatus = input.isError
    ? "error"
    : (input.status ?? "completed");

  if (input.name === "read") {
    const truncation = record(output.details.truncation);
    const shown = number(truncation?.outputLines);
    const total = number(truncation?.totalLines);
    const result =
      status === "error"
        ? displayError(output.text)
        : status === "running"
          ? ""
          : output.hasImage
            ? t("conversation.toolDisplay.read.image")
            : truncation?.truncated &&
                shown !== undefined &&
                total !== undefined
              ? t("conversation.toolDisplay.read.truncated", { shown, total })
              : output.text
                ? t("conversation.toolDisplay.read.lines", {
                    count: lineCount(output.text),
                  })
                : "";
    return {
      action: action(t, "read", status),
      subject: string(args.path) || input.name,
      context: range(args),
      result,
      icon: "file-search",
      tone: "read",
      monospace: true,
    };
  }

  if (input.name === "bash" || input.name === "powershell") {
    const timeout = number(args.timeout);
    return {
      action: action(t, "shell", status),
      subject: shellSubject(
        input.name === "bash" ? "$" : "PS>",
        string(args.command),
      ),
      context:
        status === "running" && timeout !== undefined
          ? t("conversation.toolDisplay.shell.timeout", { seconds: timeout })
          : "",
      result: status === "error" ? shellError(output.text, t) : "",
      icon: "terminal",
      tone: "shell",
      monospace: true,
    };
  }

  if (input.name === "edit") {
    const edits = Array.isArray(args.edits) ? args.edits.length : 0;
    const diff = string(output.details.diff);
    const stats = diffStats(diff);
    return {
      action: action(t, "edit", status),
      subject: string(args.path) || input.name,
      context: "",
      result:
        status === "error"
          ? displayError(output.text)
          : status === "completed" && diff
            ? `+${stats.additions} −${stats.removals}`
            : edits > 0
              ? t("conversation.toolDisplay.edit.blocks", { count: edits })
              : "",
      icon: "file-pencil",
      tone: "write",
      monospace: true,
    };
  }

  if (input.name === "write") {
    const content = string(args.content);
    return {
      action: action(t, "write", status),
      subject: string(args.path) || input.name,
      context: "",
      result:
        status === "error"
          ? displayError(output.text)
          : content.length === 0
            ? t("conversation.toolDisplay.write.empty")
            : t("conversation.toolDisplay.write.summary", {
                lines: lineCount(content),
                size: formatBytes(content),
              }),
      icon: "file-plus",
      tone: "write",
      monospace: true,
    };
  }

  if (input.name === "grep") {
    const pattern = string(args.pattern);
    const pairs = resultLines(output.text)
      .map((line) => line.match(/^(.*):(\d+):/))
      .filter((match): match is RegExpMatchArray => match !== null);
    const files = new Set(pairs.map((match) => match[1]));
    const limit = number(output.details.matchLimitReached);
    const noMatches = /no matches found/i.test(output.text);
    return {
      action: action(t, "grep", status),
      subject: quoted(pattern || "…"),
      context: string(args.path) || string(args.glob),
      result:
        status === "error"
          ? displayError(output.text)
          : limit !== undefined
            ? t("conversation.toolDisplay.grep.atLeast", { count: limit })
            : noMatches
              ? t("conversation.toolDisplay.grep.none")
              : pairs.length > 0
                ? t("conversation.toolDisplay.grep.matches", {
                    count: pairs.length,
                    files: files.size,
                  })
                : output.text
                  ? t("conversation.toolDisplay.grep.found")
                  : "",
      icon: "search",
      tone: "search",
      monospace: true,
    };
  }

  if (input.name === "find") {
    const lines = resultLines(output.text);
    const limit = number(output.details.resultLimitReached);
    const none = /no files found matching pattern/i.test(output.text);
    return {
      action: action(t, "find", status),
      subject: quoted(string(args.pattern) || "…"),
      context: string(args.path),
      result:
        status === "error"
          ? displayError(output.text)
          : limit !== undefined
            ? t("conversation.toolDisplay.find.atLeast", { count: limit })
            : none
              ? t("conversation.toolDisplay.find.none")
              : output.text
                ? t("conversation.toolDisplay.find.count", {
                    count: lines.length,
                  })
                : "",
      icon: "folder-search",
      tone: "search",
      monospace: true,
    };
  }

  if (input.name === "ls") {
    const lines = resultLines(output.text);
    const limit = number(output.details.entryLimitReached);
    const empty = /\(empty directory\)/i.test(output.text);
    const directories = lines.filter((line) => line.endsWith("/")).length;
    const files = lines.length - directories;
    const result =
      status === "error"
        ? displayError(output.text)
        : limit !== undefined
          ? t("conversation.toolDisplay.list.atLeast", { count: limit })
          : empty
            ? t("conversation.toolDisplay.list.empty")
            : directories > 0 && files > 0
              ? t("conversation.toolDisplay.list.filesDirectories", {
                  files,
                  directories,
                })
              : output.text
                ? t("conversation.toolDisplay.list.items", {
                    count: lines.length,
                  })
                : "";
    return {
      action: action(t, "list", status),
      subject:
        !args.path || args.path === "."
          ? t("conversation.toolDisplay.workdir")
          : string(args.path),
      context: "",
      result,
      icon: "folder-open",
      tone: "search",
      monospace: true,
    };
  }

  const argument = firstArgument(args);
  return {
    action: action(t, "call", status),
    subject: `${input.name}${argument ? ` · ${argument}` : ""}`,
    context: "",
    result: status === "error" ? displayError(output.text) : "",
    icon: "tool",
    tone: "generic",
    monospace: true,
  };
}
