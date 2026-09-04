# Spec: Kiss 前端设计系统重构

状态：已完成（2026-09-04）

## Objective

为 Kiss Web UI 建立一套模块化、可复用、响应式的设计系统，重排 Home、对话、设置、能力、计划和统计页面，让工作台保持温暖、清楚、可爱且以任务为中心。业务状态仍以 Node Core 为唯一权威，重构只改变前端呈现、组件边界和主题配置。

## Design contract

- 8 个 Geist 色板：Gray、Blue、Red、Amber、Green、Teal、Purple、Pink。
- 每个色板提供 Light/Dark 两套语义令牌，共 16 种配色；`system` 仅作为跟随系统的显示模式入口。
- 令牌使用 Geist Colors 页面公开的 10 级色阶，页面组件只消费语义令牌，不直接散落色值。
- 间距以 4px 为基础；圆角固定为 8px、12px、16px、24px、32px 五级；字体使用 12px、14px、16px、20px、28px、40px 字阶。
- 工作区内容最大宽度 1200px；400px、600px、900px 是关键响应式断点。400px 仍为最小窗口宽度，核心入口不能被隐藏或横向溢出。
- 通用组件优先使用原生 button、input、textarea 和可组合 JSX children，并提供可见或 ARIA accessible name。

## Project structure

```text
web/src/ui/
├── components/        # 可组合的通用 UI primitive
├── features/          # 页面与领域组件
├── styles/            # 既有行为样式 + 新设计令牌和组件样式
└── theme/             # 主题元数据、色阶和主题解析
```

## Commands

- Test: `npm --prefix web test`
- Build: `npm --prefix web run build`
- Type check: `npm --prefix web run lint`
- Format: `npm --prefix web run format:check`

## Testing strategy

- 为主题解析、16 个显式配色和设置值校验写 Vitest 单元测试。
- 保留现有 Solid 组件行为测试，并为通用 primitive 与关键页面补充可访问名称/结构断言。
- 通过 T3 collaborative preview 在 1280px、768px、400px 视口检查真实渲染、主题切换、控制台和可访问性树。

## Boundaries

- Always：保留现有业务 API、会话/队列行为、i18n 机制和文件安全边界；新页面使用语义令牌；交互控件可键盘操作。
- Ask first：引入新 UI 框架、引入新依赖、修改 Node Core 协议、修改版本号或执行 commit/push。
- Never：把凭据写进 Web Storage；用 mock 数据替代真实状态；删除现有行为测试；永久删除用户文件。

## Success criteria

- [x] 16 个显式配色可被设置页选择并实时应用到整个工作区。
- [x] Home、对话、设置、能力、计划和统计页面共享同一套令牌、按钮、卡片、状态和页面标题风格。
- [x] 在 400px、768px、1024px、1440px 下无横向溢出，核心操作仍可达。
- [x] `npm --prefix web test`、`npm --prefix web run build`、`npm --prefix web run format:check` 通过。
- [x] 浏览器预览无新增 console error/warning，关键导航、主题和提交流程可运行。
