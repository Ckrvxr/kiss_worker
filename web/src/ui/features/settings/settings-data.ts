import type { Translate } from "../../../i18n/i18n";

export type SettingsGroupId = "ui" | "model" | "power" | "environment";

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

export type SettingsPreset = {
  id: string;
  label: string;
  description: string;
  defaultEnabled?: boolean;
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
  children?: readonly SettingsEntry[];
  presets?: readonly SettingsPreset[];
  sections?: readonly SettingsSection[];
};

export type SettingsGroup = {
  id: SettingsGroupId;
  label: string;
  entries: readonly SettingsEntry[];
};

const settingsControls = {
  action(id: string, label: string, actionLabel = "查看演示") {
    return {
      id,
      label,
      description: "仅用于展示交互反馈，不会执行真实操作。",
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
  toggle(id: string, label: string, defaultValue = false) {
    return {
      id,
      label,
      description: "切换后立即保存。",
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
        description: "管理语言和基础界面行为。",
        group: "ui",
        controls: [
          settingsControls.select(
            "language",
            "语言",
            ["system", "zh-CN", "en-US"],
            "system",
          ),
          settingsControls.toggle("show-tips", "显示操作提示", true),
        ],
      },
      {
        id: "behavior",
        label: "行为",
        description: "调整应用在日常操作中的响应方式。",
        group: "ui",
        controls: [
          settingsControls.select("confirmation", "确认方式", [
            "需要确认",
            "直接执行",
          ]),
          settingsControls.toggle("smart-suggestions", "显示智能建议"),
        ],
      },
      {
        id: "appearance",
        label: "外观",
        description: "预览主题、密度和视觉偏好。",
        group: "ui",
        controls: [
          settingsControls.select("theme", "主题", ["奶油绿", "跟随系统"]),
          settingsControls.select("density", "内容密度", ["舒适", "紧凑"]),
          settingsControls.toggle("animations", "启用短动效", true),
        ],
        sections: [
          {
            id: "home",
            label: "主页",
            description: "设置打开应用时的起始页面。",
            controls: [
              settingsControls.select("start-page", "启动页", [
                "Home",
                "上次会话",
              ]),
              settingsControls.toggle("welcome-message", "显示欢迎语", true),
            ],
          },
          {
            id: "sidebar",
            label: "侧栏",
            description: "预览侧栏显示和导航偏好。",
            controls: [
              settingsControls.select("sidebar-width", "默认宽度", [
                "标准",
                "宽",
              ]),
              settingsControls.toggle("sidebar-search", "显示搜索入口", true),
            ],
          },
          {
            id: "conversation",
            label: "对话页",
            description: "调整消息流和执行过程的展示方式。",
            controls: [
              settingsControls.select("message-density", "消息密度", [
                "舒适",
                "紧凑",
              ]),
              settingsControls.toggle("auto-scroll", "自动滚动", true),
            ],
          },
        ],
      },
      {
        id: "tray",
        label: "托盘",
        description: "预览桌面托盘入口的显示方式。",
        group: "ui",
        controls: [
          settingsControls.toggle("tray-icon", "显示托盘图标"),
          settingsControls.action("tray-preview", "托盘菜单", "预览托盘菜单"),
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
        description: "预览 OpenAI-compatible 反向代理入口。",
        group: "model",
        controls: [
          settingsControls.text("proxy-url", "代理地址"),
          settingsControls.toggle("proxy-enabled", "启用反向代理"),
          settingsControls.action("proxy-check", "代理检查", "演示代理检查"),
        ],
      },
    ],
  },
  {
    id: "power",
    label: "能力 Power",
    entries: [
      {
        id: "prompts",
        label: "上下文管理",
        description: "预览默认提示词和项目上下文偏好。",
        group: "power",
        controls: [
          settingsControls.text("default-prompt", "默认提示词"),
          settingsControls.toggle("project-context", "启用项目上下文", true),
        ],
      },
      {
        id: "pack",
        label: "组合技",
        description: "管理由多个内置能力组成的组合技。",
        group: "power",
        controls: [],
        presets: [
          {
            id: "browser-use",
            label: "Browser Use",
            description: "浏览器自动化与页面交互能力。",
          },
          {
            id: "computer-use",
            label: "Computer Use",
            description: "桌面应用和系统界面操作能力。",
          },
          {
            id: "web-search",
            label: "Web search",
            description: "通过 Web 搜索补充最新信息。",
          },
          {
            id: "paper-search",
            label: "Paper search",
            description: "检索学术论文与研究资料。",
          },
          {
            id: "ast-grep",
            label: "AST-Grep",
            description: "结构化代码搜索和匹配能力。",
          },
        ],
      },
      {
        id: "mcp",
        label: "工具",
        description: "预览 MCP server 的连接状态。",
        group: "power",
        controls: [
          settingsControls.select("mcp-status", "连接状态", [
            "未配置",
            "演示在线",
          ]),
          settingsControls.action("mcp-manage", "MCP 管理", "查看 MCP 演示"),
        ],
      },
      {
        id: "skills",
        label: "技能",
        description: "预览已安装技能和技能状态。",
        group: "power",
        controls: [
          settingsControls.select("skills-status", "技能状态", [
            "未配置",
            "演示可用",
          ]),
          settingsControls.action("skills-manage", "技能管理", "查看技能演示"),
        ],
      },
      {
        id: "commands",
        label: "命令",
        description: "预览命令能力的安全开关。",
        group: "power",
        controls: [
          settingsControls.toggle("commands-enabled", "启用演示命令"),
          settingsControls.action("commands-review", "命令审查"),
        ],
      },
      {
        id: "analysis",
        label: "分析",
        description: "预览分析和思考强度偏好。",
        group: "power",
        controls: [
          settingsControls.select("thinking-level", "思考强度", [
            "low",
            "medium",
            "high",
          ]),
          settingsControls.toggle("analysis-summary", "显示分析摘要", true),
        ],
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
        description: "预览应用私有存储和 session 管理说明。",
        group: "environment",
        controls: [
          settingsControls.select("storage-status", "存储状态", [
            "演示正常",
            "未配置",
          ]),
          settingsControls.action("storage-details", "存储说明"),
        ],
      },
      {
        id: "integrity",
        label: "环境完整性",
        description: "预览本地运行环境的检查结果。",
        group: "environment",
        controls: [
          settingsControls.select("integrity-status", "检查状态", [
            "尚未检查",
            "演示通过",
          ]),
          settingsControls.action(
            "integrity-check",
            "完整性检查",
            "运行检查演示",
          ),
        ],
      },
      {
        id: "migration-repair",
        label: "迁移与修复",
        description: "预览配置迁移和运行环境修复入口。",
        group: "environment",
        controls: [
          settingsControls.select("migration-status", "迁移状态", [
            "尚未检查",
            "无需迁移",
            "待处理",
          ]),
          settingsControls.action(
            "migration-check",
            "检查迁移",
            "运行迁移检查演示",
          ),
          settingsControls.action(
            "environment-repair",
            "环境修复",
            "运行环境修复演示",
          ),
        ],
      },
      {
        id: "debug",
        label: "调试",
        description: "预览开发调试选项。",
        group: "environment",
        controls: [
          settingsControls.select("log-level", "日志级别", ["标准", "详细"]),
          settingsControls.toggle("debug-mode", "启用调试模式"),
        ],
      },
      {
        id: "feedback",
        label: "反馈",
        description: "预览反馈入口和问题描述。",
        group: "environment",
        controls: [
          settingsControls.text("feedback-topic", "反馈主题"),
          settingsControls.action(
            "feedback-submit",
            "反馈入口",
            "提交反馈演示",
          ),
        ],
      },
    ],
  },
];

export const defaultSettingsEntryId = "general";

const optionKeyByValue: Record<string, string> = {
  简体中文: "zh",
  需要确认: "confirm",
  直接执行: "direct",
  奶油绿: "creamGreen",
  跟随系统: "followSystem",
  舒适: "comfortable",
  紧凑: "compact",
  Home: "home",
  上次会话: "lastSession",
  标准: "standard",
  宽: "wide",
  未配置: "unconfigured",
  演示在线: "demoOnline",
  演示可用: "demoAvailable",
  low: "low",
  medium: "medium",
  high: "high",
  演示正常: "demoNormal",
  尚未检查: "notChecked",
  演示通过: "demoPassed",
  无需迁移: "noMigration",
  待处理: "pending",
  详细: "verbose",
};

function localizeControl(
  control: SettingsControl,
  t: Translate,
): SettingsControl {
  const optionLabels = control.options?.map((option) => {
    const key =
      control.id === "language"
        ? `settings.option.language.${option}`
        : `settings.option.${optionKeyByValue[option] ?? option}`;
    return t(key, undefined, option);
  });
  const description = t(
    `settings.desc.${control.kind}`,
    undefined,
    control.description,
  );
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
    ...(entry.presets
      ? {
          presets: entry.presets.map((preset) => ({
            ...preset,
            label: t(
              `settings.preset.${preset.id}.label`,
              undefined,
              preset.label,
            ),
            description: t(
              `settings.preset.${preset.id}.description`,
              undefined,
              preset.description,
            ),
          })),
        }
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
