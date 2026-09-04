import type { Translate } from "../../../i18n/i18n";
import { THEME_SETTING_OPTIONS } from "../../theme/theme";

export type SettingsGroupId = "ui" | "model" | "environment";

export type SettingsControl = {
  id: string;
  label: string;
  description: string;
  kind: "toggle" | "select" | "text" | "action";
  defaultValue?: string | boolean;
  options?: readonly string[];
  optionLabels?: readonly string[];
  actionLabel?: string;
};

export type SettingsSection = {
  id: string;
  label: string;
  description: string;
  controls: readonly SettingsControl[];
};

export type SettingsEntry = {
  id: string;
  label: string;
  description: string;
  group: SettingsGroupId;
  controls: readonly SettingsControl[];
  panel?:
    | "app-update"
    | "storage"
    | "migration-repair"
    | "feedback"
    | "reverse-proxy"
    | "remote-control";
  children?: readonly SettingsEntry[];
  sections?: readonly SettingsSection[];
};

export type SettingsGroup = {
  id: SettingsGroupId;
  label: string;
  entries: readonly SettingsEntry[];
};

const settingsControls = {
  action(id: string, label: string, actionLabel = "执行") {
    return {
      id,
      label,
      description: "执行真实操作，并显示 Node Core 返回的结果。",
      kind: "action" as const,
      actionLabel,
    };
  },
  select(
    id: string,
    label: string,
    options: readonly string[],
    defaultValue = options[0] ?? "",
  ) {
    return {
      id,
      label,
      description: "修改后会保存到应用配置。",
      kind: "select" as const,
      defaultValue,
      options,
    };
  },
  text(id: string, label: string, defaultValue = "") {
    return {
      id,
      label,
      description: "内容会保存到应用配置，不包含敏感凭据。",
      kind: "text" as const,
      defaultValue,
    };
  },
  toggle(
    id: string,
    label: string,
    defaultValue = false,
    description = "切换后立即保存。",
  ) {
    return {
      id,
      label,
      description,
      kind: "toggle" as const,
      defaultValue,
    };
  },
};

export const settingsGroups: readonly SettingsGroup[] = [
  {
    id: "ui",
    label: "用户界面 USER INTERFACE",
    entries: [
      {
        id: "general",
        label: "常规",
        description: "管理语言、启动状态和应用更新。",
        group: "ui",
        controls: [
          settingsControls.select(
            "language",
            "语言",
            ["system", "zh-CN", "en-US"],
            "system",
          ),
          settingsControls.select(
            "startup-window-mode",
            "启动时窗口形态",
            ["restore-last", "default"],
            "default",
          ),
          settingsControls.toggle("launch-at-login", "登录时自动启动"),
        ],
        panel: "app-update",
      },
      {
        id: "behavior",
        label: "行为",
        description: "调整应用在日常操作中的响应方式。",
        group: "ui",
        controls: [
          settingsControls.toggle("smart-suggestions", "显示智能建议", true),
          settingsControls.toggle("animations", "启用短动效", true),
        ],
      },
      {
        id: "appearance",
        label: "外观",
        description: "管理主题和引导提示。",
        group: "ui",
        controls: [
          settingsControls.select("theme", "主题", THEME_SETTING_OPTIONS),
          settingsControls.toggle("show-tips", "显示操作提示", true),
        ],
        sections: [
          {
            id: "home",
            label: "主页",
            description: "设置应用启动后打开主页还是最近会话。",
            controls: [
              settingsControls.select(
                "start-page",
                "启动后打开",
                ["home", "last-session"],
                "home",
              ),
              settingsControls.toggle("welcome-message", "显示欢迎语", true),
            ],
          },
          {
            id: "sidebar",
            label: "侧栏",
            description: "调整侧栏宽度和会话搜索入口。",
            controls: [
              settingsControls.select(
                "sidebar-width",
                "默认宽度",
                ["compact", "default", "wide"],
                "default",
              ),
              settingsControls.toggle("sidebar-search", "显示搜索入口", true),
            ],
          },
          {
            id: "conversation",
            label: "对话页",
            description: "调整消息流和执行过程的展示方式。",
            controls: [
              settingsControls.select("message-density", "消息密度", [
                "comfortable",
                "compact",
              ]),
              settingsControls.toggle("auto-scroll", "自动滚动", true),
              settingsControls.toggle("show-execution", "显示执行过程", true),
            ],
          },
        ],
      },
      {
        id: "tray",
        label: "托盘",
        description: "控制 macOS 托盘入口和运行状态预览。",
        group: "ui",
        controls: [
          settingsControls.toggle("tray-icon", "显示托盘图标", true),
          settingsControls.toggle("tray-preview", "显示运行状态预览", true),
        ],
      },
    ],
  },
  {
    id: "model",
    label: "模型 MODEL",
    entries: [
      {
        id: "oauth-api",
        label: "模型接入",
        description:
          "通过 Pi 原生运行时接入 OAuth 和 API provider，并读取已认证模型。",
        group: "model",
        controls: [],
      },
      {
        id: "reverse-proxy",
        label: "反向代理",
        description: "提供给兼容 OpenAI API 客户端的本机入口。",
        group: "model",
        controls: [
          settingsControls.text(
            "proxy-url",
            "代理地址",
            "http://127.0.0.1:4010",
          ),
          settingsControls.toggle("proxy-enabled", "启用反向代理", false),
        ],
        panel: "reverse-proxy",
      },
    ],
  },
  {
    id: "environment",
    label: "环境 ENVIRONMENT",
    entries: [
      {
        id: "storage",
        label: "存储",
        description: "查看应用私有存储位置、容量和文件数量。",
        group: "environment",
        controls: [],
        panel: "storage",
      },
      {
        id: "integrity",
        label: "环境完整性",
        description: "检查系统 PATH 中 node.js、pi、rg 和 fd 是否可用。",
        group: "environment",
        controls: [],
      },
      {
        id: "migration-repair",
        label: "迁移与修复",
        description: "检查当前版本数据状态并提供可解释的修复结果。",
        group: "environment",
        controls: [],
        panel: "migration-repair",
      },
      {
        id: "remote-control",
        label: "远程控制",
        description: "通过 EasyTier 和一次性二维码安全连接移动设备。",
        group: "environment",
        controls: [
          settingsControls.toggle("remote-enabled", "启用远程控制", false),
          settingsControls.text("easytier-ip", "EasyTier 虚拟 IP", ""),
          settingsControls.text(
            "easytier-network-name",
            "EasyTier 网络名称",
            "",
          ),
          settingsControls.text("easytier-peers", "EasyTier 引导节点", ""),
          settingsControls.text("remote-port", "远程服务端口", "4011"),
        ],
        panel: "remote-control",
      },
      {
        id: "debug",
        label: "调试",
        description: "控制本地日志详细程度，不会把凭据和完整提示词写入日志。",
        group: "environment",
        controls: [
          settingsControls.select("log-level", "日志级别", [
            "standard",
            "verbose",
          ]),
          settingsControls.toggle("debug-mode", "启用调试模式"),
        ],
      },
      {
        id: "feedback",
        label: "反馈",
        description: "生成可复制的本地诊断摘要，内容会自动去除敏感值。",
        group: "environment",
        controls: [],
        panel: "feedback",
      },
    ],
  },
];

export const defaultSettingsEntryId = "general";

const optionKeyByValue: Record<string, string> = {
  简体中文: "zh",
  奶油绿: "creamGreen",
  跟随系统: "followSystem",
  舒适: "comfortable",
  紧凑: "compact",
  Home: "home",
  上次会话: "lastSession",
  标准: "standard",
  standard: "standard",
  宽: "wide",
  "restore-last": "restoreLast",
  default: "default",
  system: "followSystem",
  creamGreen: "creamGreen",
  "gray-light": "grayLight",
  "gray-dark": "grayDark",
  "blue-light": "blueLight",
  "blue-dark": "blueDark",
  "red-light": "redLight",
  "red-dark": "redDark",
  "amber-light": "amberLight",
  "amber-dark": "amberDark",
  "green-light": "greenLight",
  "green-dark": "greenDark",
  "teal-light": "tealLight",
  "teal-dark": "tealDark",
  "purple-light": "purpleLight",
  "purple-dark": "purpleDark",
  "pink-light": "pinkLight",
  "pink-dark": "pinkDark",
  comfortable: "comfortable",
  compact: "compact",
  home: "home",
  wide: "wide",
  "new-session": "newSession",
  "last-session": "lastSession",
  未配置: "unconfigured",
  low: "low",
  medium: "medium",
  high: "high",
  尚未检查: "notChecked",
  无需迁移: "noMigration",
  待处理: "pending",
  详细: "verbose",
  verbose: "verbose",
};

function localizeControl(
  control: SettingsControl,
  t: Translate,
): SettingsControl {
  const optionLabels = control.options?.map((option) => {
    const optionKey =
      control.id === "sidebar-width" && option === "default"
        ? "sidebarDefault"
        : (optionKeyByValue[option] ?? option);
    const key =
      control.id === "language"
        ? `settings.option.language.${option}`
        : `settings.option.${optionKey}`;
    return t(key, undefined, option);
  });
  const defaultDescription = t(
    `settings.desc.${control.kind}`,
    undefined,
    control.description,
  );
  const description = control.id.startsWith("pi-tool-")
    ? t(`settings.desc.${control.id}`, undefined, defaultDescription)
    : defaultDescription;
  const actionLabel = control.actionLabel
    ? t(`settings.action.${control.id}`, undefined, control.actionLabel)
    : undefined;

  return {
    ...control,
    label: t(`settings.control.${control.id}`, undefined, control.label),
    description,
    ...(optionLabels ? { optionLabels } : {}),
    ...(actionLabel ? { actionLabel } : {}),
  };
}

function localizeEntry(entry: SettingsEntry, t: Translate): SettingsEntry {
  return {
    ...entry,
    label: t(`settings.entry.${entry.id}.label`, undefined, entry.label),
    description: t(
      `settings.entry.${entry.id}.description`,
      undefined,
      entry.description,
    ),
    controls: entry.controls.map((control) => localizeControl(control, t)),
    ...(entry.children
      ? { children: entry.children.map((child) => localizeEntry(child, t)) }
      : {}),
    ...(entry.sections
      ? {
          sections: entry.sections.map((section) => ({
            ...section,
            label: t(
              `settings.section.${section.id}.label`,
              undefined,
              section.label,
            ),
            description: t(
              `settings.section.${section.id}.description`,
              undefined,
              section.description,
            ),
            controls: section.controls.map((control) =>
              localizeControl(control, t),
            ),
          })),
        }
      : {}),
  };
}

export function localizeSettingsGroups(
  groups: readonly SettingsGroup[],
  t: Translate,
): SettingsGroup[] {
  return groups.map((group) => ({
    ...group,
    label: t(`settings.group.${group.id}`, undefined, group.label),
    entries: group.entries.map((entry) => localizeEntry(entry, t)),
  }));
}

export function flattenSettingsEntries(
  groups: readonly SettingsGroup[],
): SettingsEntry[] {
  const entries: SettingsEntry[] = [];
  const visit = (nestedEntries: readonly SettingsEntry[]) => {
    for (const entry of nestedEntries) {
      entries.push(entry);
      if (entry.children) visit(entry.children);
    }
  };

  for (const group of groups) visit(group.entries);
  return entries;
}

function filterEntries(
  entries: readonly SettingsEntry[],
  query: string,
  groupMatches: boolean,
): SettingsEntry[] {
  return entries.flatMap((entry) => {
    const entryMatches =
      groupMatches || entry.label.toLowerCase().includes(query);
    const children = entry.children
      ? filterEntries(entry.children, query, entryMatches)
      : [];

    if (!entryMatches && children.length === 0) return [];
    return [
      {
        ...entry,
        ...(entry.children
          ? { children: entryMatches ? entry.children : children }
          : {}),
      },
    ];
  });
}

export function filterSettingsGroups(
  groups: readonly SettingsGroup[],
  rawQuery: string,
): SettingsGroup[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...groups];

  return groups.flatMap((group) => {
    const groupMatches = group.label.toLowerCase().includes(query);
    const entries = filterEntries(group.entries, query, groupMatches);
    return entries.length > 0 ? [{ ...group, entries }] : [];
  });
}

export function findSettingsEntry(entryId: string): SettingsEntry | undefined {
  return findSettingsEntryIn(settingsGroups, entryId);
}

export function findSettingsEntryIn(
  groups: readonly SettingsGroup[],
  entryId: string,
): SettingsEntry | undefined {
  const canonicalEntryId =
    entryId === "api" || entryId === "oauth" ? "oauth-api" : entryId;
  return flattenSettingsEntries(groups).find(
    (entry) => entry.id === canonicalEntryId,
  );
}
