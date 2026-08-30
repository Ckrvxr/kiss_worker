# Spec: Kiss Worker Settings UI

状态：已确认，首版已实现（含设置持久化）
模块 ID：`settings-ui`

## Objective

为 Kiss Worker 增加一个设置页面。用户可以从侧栏进入设置，在分组导航中查看用户界面 USER INTERFACE、模型 MODEL、能力 Power 和环境 ENVIRONMENT 相关条目，并通过搜索快速定位条目。非动作控件修改后立即保存到应用专用 UI 配置，并在应用重启后恢复；技能管理条目读取已安装技能并即时作用于 Pi 会话，其他动作按钮仍只提供演示反馈。

## Capability Map

| Module id                 | Responsibility                                      | Depends on       |
| ------------------------- | --------------------------------------------------- | ---------------- |
| `settings-shell`          | `/settings/:entry` 路由、侧栏入口、设置页布局和搜索 | —                |
| `settings-ui-preferences` | 用户界面 USER INTERFACE 分组及持久化控件            | `settings-shell` |
| `settings-model`          | 模型接入、反向代理分组及持久化状态                  | `settings-shell` |
| `settings-power`          | 上下文管理、连招、工具、技能、命令、分析分组        | `settings-shell` |
| `settings-environment`    | 存储、环境完整性、迁移与修复、调试、反馈和帮助入口  | `settings-shell` |

构建顺序：`settings-shell` → 四个内容模块。四个内容模块在 shell 完成后可以并行开发。

## Scope

### In scope

- 新增 `/settings` 和 `/settings/:entry` 路由，并支持侧栏 Settings 入口、浏览器前进/后退和 New chat 返回 Home。
- 设置页采用左侧分组/条目导航、右侧内容面板的单页布局。
- 四个分组默认全部展开且不可折叠；选中条目同步到 URL，默认条目为用户界面 USER INTERFACE → 常规。
- 提供搜索框，按条目名称和分组名称过滤导航；无结果时显示明确的空状态。
- 展示用户界面 USER INTERFACE、模型 MODEL、能力 Power、环境 ENVIRONMENT 四组设置内容。
- 非动作控件具备可见状态反馈，并保存到应用专用 UI 配置。
- 模型接入默认显示空状态；添加供应商时从 Pi 内置预设中一次选择一个并确认，添加后自动进入该供应商详情。
- 提供“有任何问题？试试直接问 AI？”的引导入口；首版只做视觉和点击反馈。
- 沿用现有 design tokens、图标、字体、圆角和动效约定。

### Out of scope

- 不接入 Keychain，也不实现模型发现、OAuth、API 校验或反向代理连接测试。
- 不实现真实插件/MCP/命令加载；技能管理的范围仅限 `SPEC-skill-management.md` 规定的两组已安装技能，不包含安装、删除、编辑或市场能力。
- 不引入路由库、全局状态管理或新的生产依赖。

## Information Architecture

- 用户界面 USER INTERFACE：常规/语言、行为、外观（详情页内含主页、侧栏、对话页内容分区）、托盘；主页、侧栏、对话页不作为子导航。
- 模型 MODEL：模型接入、反向代理。
- 能力 Power：上下文管理、连招（页面内展示 Browser Use、Computer Use、Web search、Paper search、AST-Grep 五个内置预设）、工具、技能、命令、分析；五个预设不作为子导航。
- 环境 ENVIRONMENT：存储、环境完整性、迁移与修复、调试、反馈。

首版对“语言”和连招预设不定义额外业务动作；控件值会持久化，仍不暗示未实现的外部功能已经接通。

## Tech Stack and Project Structure

- Solid.js + TypeScript + Vite，沿用 `web/src/ui/app`、`web/src/ui/features`、`web/src/ui/components` 和 `web/tests`。
- 路由继续由 `web/src/ui/app/app-router.ts` 的轻量 History API 管理。
- 设置数据使用纯 TypeScript 常量和明确类型；页面交互状态使用局部 Solid signal。
- 建议目录：

```text
web/src/ui/features/settings/
  SettingsView.tsx
  settings-data.ts
  settings-state.ts
web/tests/
  settings-state.test.ts
  settings-view.test.tsx
```

## Code Style

设置导航应保持数据驱动，避免为每个条目复制一套结构：

```ts
type SettingsEntry = {
  id: string;
  label: string;
  group: "ui" | "model" | "power" | "environment";
  defaultValue?: string | boolean;
};
```

组件保持单一职责；共享的分组标题、设置行、状态徽标和空状态优先组合复用；所有可点击元素使用原生 button 或 link，并提供可访问名称。

## Commands

```sh
npm --prefix web test
npm --prefix web run build
npm --prefix web run lint
npm --prefix web run format:check
npm --prefix web run test:e2e
```

## Testing Strategy

- 单元测试：设置数据分组、搜索过滤、默认选中项、值校验和持久化恢复。
- 组件测试：路由进入、分组/条目切换、搜索命中/无结果、控件状态反馈、帮助入口反馈。
- 回归测试：Home、Conversation、Sidebar 既有测试保持通过；Settings active 状态不影响会话切换。
- 浏览器验证：检查无 console error；验证键盘搜索、导航和控件操作；软件显示区域最小宽度为 1000px，本阶段不做更窄屏幕适配。

## Boundaries

- Always：沿用现有 design tokens；控件有明确标签和焦点样式；设置值立即持久化；提供 loading/error/empty 等必要状态的合理占位；先写失败测试再实现行为。
- Ask first：改变设置页信息架构、接入真实配置或 bridge、增加依赖、引入全局状态、修改 Qt 协议。
- Never：读取或写入系统 Pi/Codex 配置；在 Web 或 UI 设置文件中保存 API/OAuth secret；把尚未实现的动作描述成已生效的真实功能；commit 或 push。

## Success Criteria

1. 侧栏 Settings 可以进入 `/settings/general`，直接打开 `/settings` 或 `/settings/:entry` 也能渲染设置页。
2. 设置页展示四个分组及 `todo.md` 中列出的全部条目，当前条目有清晰选中状态。
3. 搜索可以按分组/条目文本过滤，搜索无结果时有可访问的空状态，清空搜索可恢复完整列表。
4. 用户界面 USER INTERFACE、模型 MODEL、能力 Power、环境 ENVIRONMENT 的非动作控件均能产生页面内可见反馈，并在重启后恢复；API/OAuth secret 不进入设置文件。
5. 帮助引导入口可操作且有明确反馈，不声称已经连接真实 AI。
6. 关键路径可键盘完成，软件显示区域最小宽度为 1000px；现有前端测试、构建、lint、格式检查通过。

## Open Questions

- 设置页是否需要独立的页面标题文案和分组中文/英文显示策略？当前沿用 `todo.md` 的中英混排。
- 设置控件的默认值是否需要产品指定？当前使用安全的空值、未配置或跟随系统默认。
- “有任何问题？试试直接问 AI？”未来应跳转新会话、打开对话，还是仅保留视觉入口？首版暂不接真实行为。
