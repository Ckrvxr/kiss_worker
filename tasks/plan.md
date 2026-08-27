# Implementation Plan: Conversation UI

## Overview

用演示数据把提交任务后的占位工作区替换为可交互的对话页，先完成消息流、AI 执行过程折叠状态和共享 composer，再做响应式与可访问性收尾。所有变化沿用现有 Home 视觉 token，不引入真实 Agent 或新依赖。

## Architecture Decisions

- `ConversationView` 作为新的对话路由入口，`App` 负责路由、当前任务映射和 recent task 状态。
- 路由使用轻量 History API 实现，不引入第三方路由依赖；`/` 为 Home，`/conversation/:taskId` 为对话页。
- `TaskComposer` 抽取为共享展示/交互组件；Home 负责创建任务，对话页负责追加演示消息。
- 对话状态使用本地 Solid signal；演示执行用可清理的计时器模拟，避免引入全局状态。
- 每条 AI 回复只有一个过程区，过程步骤是统一列表；过程区的展开状态由执行状态驱动，并允许完成后手动切换。

## Task List

### Phase 1: Foundation

- [x] Task 1：定义对话消息与演示执行状态，并补充状态单元测试。
- [x] Task 2：抽取共享 `TaskComposer`，保持 Home 现有行为并补充组件回归测试。

### Checkpoint: Foundation

- 任务状态测试和 Home 组件测试通过；项目可构建。

### Phase 2: Core Conversation

- [x] Task 3：实现 `ConversationView` 消息流、统一过程区和执行中到完成的自动折叠。
- [x] Task 4：接入 `App`，让首条任务和后续 composer 消息进入对话页，并更新 Recents 回归测试。

### Checkpoint: Core Conversation

- App 核心路径可完成：Home 提交 → 对话执行中 → 自动折叠 → 手动展开 → 追加消息。

### Phase 3: Polish

- [x] Task 5：补充对话页样式、响应式布局、键盘焦点和减少动效处理。
- [x] Task 6：实现 Home、对话页、侧栏会话和浏览器前进后退的路由切换。
- [x] Task 7：运行完整验证并修复格式、类型、测试或浏览器运行问题。

### Checkpoint: Complete

- [x] 所有 success criteria 满足；npm test、build、lint、format:check 通过；完成浏览器视觉检查。

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| 抽取 composer 破坏现有 Home 行为 | High | 先保留现有可观测行为，先写 Home 组件回归测试再替换实现 |
| 计时器导致测试不稳定 | Medium | 使用可控的短延迟和 fake timers/明确清理，状态测试优先验证纯逻辑 |
| 对话过程区挤压消息流或 composer | Medium | 主区独立滚动、composer 固定在内容区底部，按 320/768/1024/1440 检查 |
| 过程信息视觉权重过高 | Low | 使用现有 muted token，默认只在执行中展开，完成后自动收起 |

## Open Questions

- 首条任务名称是否作为会话标题；当前按 spec 默认使用。
