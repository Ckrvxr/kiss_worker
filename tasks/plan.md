# Implementation Plan: Kiss 前端设计系统重构

## Overview

在不触碰 Node Core 与业务协议的前提下，把现有 Solid UI 统一到一个可复用的设计系统：先建立 Geist 色阶和语义令牌，再抽取通用组件，最后逐页调整工作台布局并通过真实浏览器验收。

## Architecture decisions

- 主题配置放在 `web/src/ui/theme/`，以 `data-palette` + `data-color-mode` 驱动 CSS，页面不保存颜色值。
- 共享 primitive 放在 `web/src/ui/components/`，采用 children 组合，保留现有领域组件的状态与协议调用。
- 新样式独立放在 `web/src/ui/styles/` 并在既有行为样式之后加载，避免破坏已验证的业务选择器和测试契约。
- `theme` 仍是现有设置键；16 个显式值为 `palette-mode`，`system` 负责跟随系统，`creamGreen` 作为当前默认绿浅色别名。

## Task list

### Phase 1: Foundation

- [x] Task 1: Geist 主题元数据、语义令牌和解析测试
- [x] Task 2: 通用 UI primitive 与全局尺寸/焦点规范

### Checkpoint: Foundation

- [x] 主题单元测试通过
- [x] 前端类型检查和构建通过

### Phase 2: Shell and core flows

- [x] Task 3: App shell、Sidebar、Home 和 Composer 视觉/组件重构
- [x] Task 4: Conversation 页面布局与状态层级重构

### Checkpoint: Core flows

- [x] Home 创建会话、侧栏切换/删除、对话发送流程保持可用
- [x] 400px、768px、1280px 预览无横向溢出

### Phase 3: Workbench pages

- [x] Task 5: Settings 页面与主题选择界面重构
- [x] Task 6: Capabilities、Scheduled、Statistics 页面统一卡片/标题/控制器

### Checkpoint: Complete

- [x] 全量测试、构建、格式检查通过
- [x] 真实浏览器预览、运行时结构和可访问性名称验证通过
- [x] 用户审核后再决定是否 commit；本次代理不执行 commit/push

## Risks and mitigations

| Risk                  | Impact | Mitigation                                                                       |
| --------------------- | ------ | -------------------------------------------------------------------------------- |
| 既有页面选择器很多    | Medium | 保留已验证行为样式，新设计样式单独加载并只覆盖呈现层                             |
| 16 个色板对比度不一致 | High   | 主文本使用 Gray 1000/100，强调色使用 Geist 700/600，浏览器检查 computed contrast |
| 旧测试依赖旧主题值    | Medium | 保留 `creamGreen` 和 `system` 语义，增加显式主题测试                             |
| 窄窗口出现溢出        | High   | 以 400px 为基线，使用 grid minmax、可滚动区域和 preview resize 验证              |

## Open questions

- 暂无；主题命名采用 Geist 色板名，显示文案通过 i18n 补齐。
