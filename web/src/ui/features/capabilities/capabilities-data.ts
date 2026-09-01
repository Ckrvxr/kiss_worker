import type { IconName } from "../../components/Icon";
import {
  PI_BUILTIN_TOOLS,
  type PiBuiltinToolName,
} from "@kiss-worker/protocol";

export type CapabilityTab =
  "combos" | "context" | "tools" | "skills" | "analysis";

export type CapabilityTabDefinition = {
  id: CapabilityTab;
  icon: IconName;
  labelKey: string;
};

export const capabilityTabs: readonly CapabilityTabDefinition[] = [
  { id: "combos", icon: "puzzle", labelKey: "capabilities.tab.combos" },
  {
    id: "context",
    icon: "folder-search",
    labelKey: "capabilities.tab.context",
  },
  { id: "tools", icon: "tool", labelKey: "capabilities.tab.tools" },
  {
    id: "skills",
    icon: "sparkle-highlight",
    labelKey: "capabilities.tab.skills",
  },
  { id: "analysis", icon: "spark", labelKey: "capabilities.tab.analysis" },
];

const piBuiltinToolDescriptions: Record<PiBuiltinToolName, string> = {
  read: "读取文件内容。",
  bash: "执行 Bash 命令。",
  powershell: "执行 PowerShell 命令。",
  edit: "编辑现有文件。",
  write: "写入或创建文件。",
  grep: "搜索文件内容。",
  find: "查找文件路径。",
  ls: "列出目录内容。",
};

const piBuiltinToolOrder: readonly PiBuiltinToolName[] = [
  "read",
  "write",
  "edit",
  "bash",
  "ls",
  "grep",
  "find",
  "powershell",
];

function browserPlatform(): string {
  if (typeof navigator === "undefined") return "";
  return `${navigator.platform} ${navigator.userAgent}`;
}

export function getVisiblePiBuiltinTools(
  platform = browserPlatform(),
): ReadonlyArray<(typeof PI_BUILTIN_TOOLS)[number]> {
  const isMacOS = /mac/i.test(platform);
  const visibleTools = PI_BUILTIN_TOOLS.filter(
    (tool) => !isMacOS || tool.name !== "powershell",
  );
  const toolOrder = new Map(
    piBuiltinToolOrder.map((toolName, index) => [toolName, index]),
  );
  return visibleTools.sort(
    (left, right) =>
      (toolOrder.get(left.name) ?? Number.MAX_SAFE_INTEGER) -
      (toolOrder.get(right.name) ?? Number.MAX_SAFE_INTEGER),
  );
}

export function getPiBuiltinToolDescription(name: PiBuiltinToolName): string {
  return piBuiltinToolDescriptions[name];
}
