# Conversation UI Tasks

- [x] Task 1: 定义对话消息与演示执行状态，并补充状态单元测试。
  - Acceptance: 消息、步骤和执行状态有明确类型；执行中/完成规则有纯函数测试。
  - Verify: `npm test -- tests/conversation-state.test.ts`
  - Files: `src/ui/features/conversation/conversation-state.ts`, `tests/conversation-state.test.ts`

- [x] Task 2: 抽取共享 `TaskComposer`，保持 Home 现有行为并补充组件回归测试。
  - Acceptance: Home 使用共享 composer；目录、能力、上下文和提交行为不回归。
  - Verify: `npm test -- tests/home-view.test.tsx`
  - Files: `src/ui/components/TaskComposer.tsx`, `src/ui/features/home/HomeView.tsx`, `tests/home-view.test.tsx`

- [x] Task 3: 实现 `ConversationView` 消息流、统一过程区和执行中到完成的自动折叠。
  - Acceptance: 执行中展开，完成后折叠，完成后可手动展开；步骤按顺序可见。
  - Verify: `npm test -- tests/conversation-view.test.tsx`
  - Files: `src/ui/features/conversation/ConversationView.tsx`, `tests/conversation-view.test.tsx`

- [x] Task 4: 接入 `App`，让首条任务和后续 composer 消息进入对话页。
  - Acceptance: Home 提交进入对话页；Recents 保持更新；后续消息追加。
  - Verify: `npm test -- tests/app.test.tsx`
  - Files: `src/ui/app/App.tsx`, `src/ui/features/conversation/ConversationView.tsx`, `tests/app.test.tsx`

- [x] Task 5: 补充对话页样式、响应式布局、键盘焦点和减少动效处理。
  - Acceptance: 复用现有视觉 token；运行状态灯清晰可读；320/768/1024/1440 宽度可用；无横向滚动。
  - Verify: `npm run build && npm run lint && npm run format:check`，再做浏览器检查。
  - Files: `src/ui/styles/global.css`, `tests/conversation-view.test.tsx`

- [x] Task 6: 实现 Home、对话页、侧栏会话和浏览器前进后退的路由切换。
  - Acceptance: `/` 渲染 Home；`/conversation/:taskId` 渲染对话页；提交、侧栏点击、返回和 `popstate` 都同步页面与 URL。
  - Verify: `npm test -- tests/app-router.test.ts tests/app.test.tsx tests/sidebar.test.tsx`，再做浏览器路由检查。
  - Files: `src/ui/app/app-router.ts`, `src/ui/app/App.tsx`, `src/ui/features/shell/Sidebar.tsx`, `tests/app-router.test.ts`, `tests/app.test.tsx`, `tests/sidebar.test.tsx`

## Checkpoint

- [x] Foundation tests and build pass before starting ConversationView.
- [x] Core conversation flow passes before visual polish.
- [x] Full test/build/lint/format and browser verification pass before completion.
