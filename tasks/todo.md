# Conversation UI Tasks

> 当前前端相关文件统一位于 `web/`；下方已完成任务保留实施时的历史路径记录。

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

---

# Pi RPC Integration Tasks

## Phase 1: Foundation

- [x] Task 1: Define TypeScript bridge contract and Pi JSONL event mapping.
  - Acceptance: UI-facing types are discriminated unions; known Pi events map to stable events; unknown/invalid JSON is rejected without throwing through the UI.
  - Verify: `npm test -- tests/agent-contract.test.ts tests/pi-rpc-events.test.ts`
  - Files: `src/bridge/agent-contract.ts`, `src/bridge/pi-rpc-events.ts`, `tests/agent-contract.test.ts`, `tests/pi-rpc-events.test.ts`

- [x] Task 2: Add Qt/CMake foundation and a testable Pi JSONL process wrapper.
  - Acceptance: Qt starts Pi with explicit private agent/session directories, selected project cwd, and no shell interpolation; stdout JSONL is parsed incrementally; exit/error/abort states are observable.
  - Verify: `cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`
  - Files: `qt/CMakeLists.txt`, `qt/src/PiProcess.h`, `qt/src/PiProcess.cpp`, `qt/src/JsonLineParser.h`, `qt/src/JsonLineParser.cpp`, `qt/tests/pi_process_test.cpp`

## Checkpoint: Foundation

- [x] TypeScript tests pass.
- [x] Qt Debug build and fake-process tests pass.
- [x] Private Pi roots are required and system Pi directories are not used.

## Phase 2: Host Bridge

- [x] Task 3: Expose Pi process operations through Qt `QWebChannel`.
  - Acceptance: QObject exposes only the business operations `openProjectSession`, `prompt`, `abort`, `close` and native `pickProjectDirectory`; Pi events become Qt signals; paths and messages are validated at the boundary.
  - Verify: Qt bridge unit/integration tests and `cmake --build qt/build`.
  - Files: `qt/src/AgentBridge.h`, `qt/src/AgentBridge.cpp`, `qt/src/main.cpp`, `qt/CMakeLists.txt`, `qt/tests/agent_bridge_test.cpp`

- [x] Task 4: Add the Web UI adapter and require the Qt bridge at runtime.
  - Acceptance: Browser tests explicitly inject a fake; Qt runtime uses `qt.webChannelTransport`; UI never references raw Pi RPC JSON.
  - Verify: `npm test -- tests/agent-bridge.test.ts tests/app.test.tsx` and `npm run build`.
  - Files: `src/bridge/agent-bridge.ts`, `src/main.tsx`, `tests/qwebchannel-agent-bridge.test.ts`

## Phase 3: Conversation Integration

- [x] Task 5: Replace demo execution with real bridge events and project Session lifecycle.
  - Acceptance: Home task opens a project Session; prompt/stream/abort/end/error update Conversation UI; app-private Session resume is represented in the UI.
  - Verify: `npm test -- tests/conversation-view.test.tsx tests/app.test.tsx` and a fake bridge integration test.
  - Files: `src/ui/app/App.tsx`, `src/ui/features/conversation/ConversationView.tsx`, `src/ui/features/conversation/conversation-state.ts`, `tests/conversation-view.test.tsx`, `tests/app.test.tsx`

- [x] Task 6: Run full verification and document the real-runtime check.
  - Acceptance: Existing tests, TypeScript build, Qt build/tests, and fake Pi stream all pass; real Pi smoke test uses a temporary private root and never touches system Pi data.
  - Verify: `npm test && npm run build && npm run lint && npm run format:check && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`.
  - Files: `SPEC-pi-rpc-integration.md`, `docs/`, `tests/`, `qt/tests/`

- [x] Task 7: Restore native Pi Session history and render the live message stream.
  - Acceptance: `get_messages` is consumed after Session startup; history is shown without resending the first prompt; streamed text, tool results, and errors remain visible in the Conversation UI.
  - Verify: `npm test -- tests/conversation-live.test.tsx tests/conversation-state.test.ts tests/qwebchannel-agent-bridge.test.ts && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`
  - Files: `src/bridge/agent-contract.ts`, `src/bridge/agent-bridge.ts`, `src/ui/features/conversation/ConversationView.tsx`, `src/ui/features/conversation/ConversationMessageCard.tsx`, `src/ui/features/conversation/conversation-state.ts`, `qt/src/AgentBridge.*`, `qt/src/PiProcess.*`, `qt/tests/`

## Checkpoint: Complete

- [x] All implemented Pi RPC success criteria pass.
- [x] No secrets or system Pi paths appear in the diff or logs.

## Checkpoint

- [x] Foundation tests and build pass before starting ConversationView.
- [x] Core conversation flow passes before visual polish.
- [x] Full test/build/lint/format and browser verification pass before completion.

---

# Storage Layout Standardization Tasks

- [x] Task 1: 固定配置根与数据/session 根，并让 Qt bridge 分离使用。
  - Acceptance: `~/.config/kiss_worker_beta` 作为配置根；`~/.local/share/kiss_worker_beta` 作为数据/session 根；不再读取 `KISS_WORKER_DATA_DIR`。
  - Verify: `cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`。
  - Files: `qt/src/StoragePaths.*`, `qt/src/main.cpp`, `qt/src/AgentBridge.*`, `qt/tests/storage_paths_test.cpp`, `qt/tests/agent_bridge_test.cpp`。

- [x] Task 2: 编写并同步存储管理规范与开发说明。
  - Acceptance: 文档明确两个固定根目录、职责边界、不迁移旧路径和暂不细分的范围；旧开发命令不再要求自定义数据根。
  - Verify: `rg -n "KISS_WORKER_DATA_DIR|AppDataLocation|pi-agent/|sessions/" docs SPEC-pi-rpc-integration.md` 只保留历史说明中必要的内容，且文档内容与实现一致。
  - Files: `docs/data-and-config-management.md`, `docs/pi-rpc-dev.md`, `SPEC-pi-rpc-integration.md`。

## Checkpoint: Storage Layout Complete

- [x] `npm test && npm run build && npm run lint && npm run format:check` 通过。
- [x] Qt 构建与测试通过。
- [x] 未执行 commit 或 push；保留本次之前工作区的既有改动。

---

# Real Runtime and Persistent Tasks

- [x] Task 1: 扩展 AgentBridge 任务读写契约并实现 Qt 持久化索引。
  - Acceptance: 任务可通过 QWebChannel 读取和原子保存到数据根；无效输入或损坏文件不会覆盖原文件；缺少 Qt bridge 时不创建 mock。
  - Verify: `npm test -- tests/qwebchannel-agent-bridge.test.ts tests/agent-contract.test.ts` 与 `ctest --test-dir qt/build --output-on-failure`。
  - Files: `src/bridge/agent-contract.ts`, `src/bridge/agent-bridge.ts`, `qt/src/AgentBridge.*`, `qt/tests/agent_bridge_test.cpp`, `tests/qwebchannel-agent-bridge.test.ts`。

- [x] Task 2: 切换生产 UI 到真实 bridge 和持久化任务。
  - Acceptance: App 启动加载真实任务；创建任务先持久化再导航；Sidebar 只显示真实任务；Conversation 不再使用 demo 分支；无 Qt host 显示连接错误。
  - Verify: `npm test && npm run build && npm run lint && npm run format:check`，再运行 Qt 构建/测试。
  - Files: `src/main.tsx`, `src/ui/app/App.tsx`, `src/ui/features/shell/Sidebar.tsx`, `src/ui/features/conversation/ConversationView.tsx`, `src/ui/features/home/task-state.ts`, `tests/`。

## Checkpoint: Real Runtime Complete

- [x] 关闭并重新启动真实 Qt 宿主后，任务索引和 Pi session 历史仍可恢复。
- [x] 未执行 commit 或 push。
