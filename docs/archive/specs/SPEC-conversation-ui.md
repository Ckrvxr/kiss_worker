# Spec: Kiss Worker Conversation UI

状态：已实现（演示对话页）
模块 ID：`conversation-ui`

## Objective

将提交任务后的 `WorkspacePreview` 占位页替换为第一版对话页。页面面向个人开发者、研究者、工作者和学生，沿用 Home 的多邻国式亲和视觉基调，同时借鉴 Codex App 的信息布局：AI 回复的思考、执行步骤和工具结果放进一个统一的执行过程区。

首版使用演示数据，不接真实 Agent。用户能够看到“执行中展开 → 执行完成 → 自动折叠”的完整状态变化，并继续通过与 Home 共用的 composer 发送后续消息。

## Scope

### In scope

- 提交 Home 任务后进入 `ConversationView`。
- 使用浏览器路由区分 Home（`/`）和对话页（`/conversation/:taskId`）；提交任务和侧栏会话点击同步更新 URL。
- 支持浏览器前进/后退触发页面切换。
- 展示用户消息和 AI 回复。
- 每条 AI 回复最多包含一个统一执行过程区；展开后按顺序展示思考、执行和工具结果。
- 执行中过程区自动展开，执行完成后自动折叠；完成后用户仍可手动重新展开。
- 使用演示计时器模拟执行状态变化，并支持通过 composer 发送后续演示消息。
- 将 Home 现有 composer 抽取为 Home 与对话页共用的组件，保留目录选择、上下文文件和能力选择能力。
- 延续现有 design tokens、圆润布局、活力绿、奶油色和减少动效偏好。
- 关键交互具备键盘可用性、可访问名称和清晰的执行状态。

### Out of scope

- 真实 Agent、流式响应、真实思考内容、工具调用和后端接口。
- 消息持久化、重新加载历史会话和跨页面恢复状态。
- 真实会话数据加载；直接打开未知 `taskId` 时仅展示演示回退任务。
- 复制 Codex 的颜色、品牌或视觉风格。
- 修改 Qt/Web bridge 协议、引入全局状态管理或新增生产依赖。

## User Flow

1. 用户在 Home 选择项目并提交首条任务，应用导航到 `/conversation/:taskId`。
2. 用户点击侧栏中的历史会话，也导航到对应的演示对话路由。
3. 应用进入对话页，首条用户消息可见，AI 演示回复处于执行中，执行过程区自动展开。
4. 演示执行完成后，过程区自动收起，只保留执行摘要和最终回答。
5. 用户可以展开摘要，按顺序查看思考、执行步骤和工具结果。
6. 用户在底部 composer 输入后续消息；页面追加新的用户消息和 AI 演示回复，并重复执行中到完成的状态变化。
7. 用户使用浏览器后退，回到 `/`。

## UI Layout

- 保留现有左侧 Sidebar，不改变其导航和折叠行为。
- 对话页主区采用顶部会话标题/运行状态灯、中部可滚动消息流、底部固定在主区内的 composer。
- 用户消息和 AI 最终回答始终是主要内容；执行过程以 AI 回复内部的低权重折叠区呈现。
- 执行过程折叠区显示状态、步骤数量和简短摘要；展开后每个步骤显示类型、名称和结果描述。
- 主区在 1280×800、1024×640 和 320px 最小宽度下不出现横向滚动；消息长文本可换行。

## Tech Stack and Conventions

- Solid.js + TypeScript + Vite，沿用现有 `web/src/ui/features`、`web/src/ui/components` 和 `web/tests` 结构。
- 共享 composer 放在 `web/src/ui/components/TaskComposer.tsx`，对外通过明确 props 回调提交内容。
- 对话专属类型和演示状态放在 `web/src/ui/features/conversation/`，展示逻辑与状态逻辑保持可测试。
- 路由契约放在 `web/src/ui/app/app-router.ts`，只负责 `/`、`/conversation/:taskId` 的解析、History API 导航和 `popstate` 同步；任务数据仍由 App 内存维护。
- 样式继续使用 `web/src/ui/styles/global.css` 中的 design tokens，不新增任意颜色体系。
- 不使用 Node.js 文件系统 API、shell 命令或宿主全局变量实现 UI 行为。

## Testing Strategy

- 单元测试：对话演示数据、执行状态变化和自动折叠规则。
- 路由测试：路径解析、URL 导航、浏览器 `popstate` 回退和未知路径回到 Home。
- 组件测试：消息内容、执行中展开、完成后折叠、手动展开，以及 composer 在 Home/Conversation 中的提交行为。
- 回归测试：现有 Home、Sidebar、App 测试全部保持通过；App 流程改为验证进入对话页。
- 浏览器验证：检查无 console error，键盘可操作折叠按钮和 composer，并检查 1280×800、1024×640、320px 布局。

## Commands

```sh
npm --prefix web test
npm --prefix web run build
npm --prefix web run lint
npm --prefix web run format:check
npm --prefix web run test:e2e
```

## Boundaries

- Always：先写失败测试；沿用现有视觉 token；保持执行状态可访问；尊重 `prefers-reduced-motion`；每个实现切片后运行相关测试。
- Ask first：新增依赖、修改 bridge 协议、引入持久化/后端、改变确认过的视觉方向。
- Never：commit、push；读取或修改电脑已有的 Codex/CLIProxyAPI 配置；把演示执行伪装成真实 Agent 能力。

## Success Criteria

1. Home 提交任务后进入对话页，而不是 `WorkspacePreview` 占位页。
2. 对话页展示首条用户消息和 AI 最终回答。
3. AI 执行中统一过程区自动展开，并显示思考、执行、工具结果步骤。
4. 执行完成后过程区自动折叠，只显示摘要和最终回答；用户可重新展开。
5. Home 与对话页使用同一个 composer 组件，视觉和基础交互一致。
6. composer 可在对话页追加一轮演示对话，并触发同样的状态变化。
7. 现有测试不回归，新增行为有组件或单元测试覆盖，构建、lint 和格式检查通过。
8. Home、侧栏会话和浏览器前进/后退都能在路由层完成页面切换。

## Open Questions

- 对话页的标题是否直接使用首条任务名称？实现阶段默认使用首条任务名称。
- 执行过程摘要的具体中文文案？实现阶段使用短状态文案，后续可替换为产品文案。
