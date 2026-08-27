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

| Risk                             | Impact | Mitigation                                                         |
| -------------------------------- | ------ | ------------------------------------------------------------------ |
| 抽取 composer 破坏现有 Home 行为 | High   | 先保留现有可观测行为，先写 Home 组件回归测试再替换实现             |
| 计时器导致测试不稳定             | Medium | 使用可控的短延迟和 fake timers/明确清理，状态测试优先验证纯逻辑    |
| 对话过程区挤压消息流或 composer  | Medium | 主区独立滚动、composer 固定在内容区底部，按 320/768/1024/1440 检查 |
| 过程信息视觉权重过高             | Low    | 使用现有 muted token，默认只在执行中展开，完成后自动收起           |

## Open Questions

- 首条任务名称是否作为会话标题；当前按 spec 默认使用。

---

# Implementation Plan: Pi RPC Integration

## Overview

在现有 Solid.js 对话 UI 后接入 macOS Qt 宿主：Qt 使用 `QProcess` 启动本地 Pi RPC，设置 `PI_CODING_AGENT_DIR` 和 `PI_CODING_AGENT_SESSION_DIR` 到 Kiss Worker 私有目录，再经 `QWebChannel` 向 Web UI 提供业务级事件。首版保留 mock bridge，真实 Pi 运行不依赖模型文本的确定性。

## Architecture Decisions

- Qt 直接管理 Pi RPC，不引入 Node sidecar。
- Pi 使用原生 Session 格式；应用只控制存储位置和项目到稳定 Session ID 的映射，不改 Session schema。
- 所有 Pi 原始 JSON 在 Qt 内解析和映射，Solid.js 只消费 `AgentBridge` 事件。
- 首版开发运行支持显式 runtime 路径；未完成 bundle 前不从系统 `PATH` 随机选择 Pi。
- 项目级 Session 使用 `--session-dir`/`PI_CODING_AGENT_SESSION_DIR`，应用 agent 数据使用 `PI_CODING_AGENT_DIR`。
- 先完成可测试的 bridge 和 fake Pi 流程，再接入真实 Conversation UI。

## Task List

### Phase 1: Foundation

- [x] Task 1: Define TypeScript bridge contract and Pi JSONL event mapping.
- [x] Task 2: Add Qt/CMake foundation and a testable Pi JSONL process wrapper.

### Checkpoint: Foundation

- [x] TypeScript contract/parser tests pass.
- [x] Qt Debug build and fake-process tests pass.
- [x] No code path falls back to the system Pi data directory.

### Phase 2: Host Bridge

- [x] Task 3: Expose the process wrapper through a Qt `QWebChannel` QObject.
- [x] Task 4: Add the Web UI QWebChannel adapter and keep the mock bridge for browser tests.

### Checkpoint: Host Bridge

- [x] A fake Pi process can be opened, prompted, streamed, aborted, and closed through the bridge contract.
- [x] Invalid RPC output and process failures become stable error events.

### Phase 3: Conversation Integration

- [x] Task 5: Connect `App` and `ConversationView` to the bridge and project-level Session lifecycle.
- [x] Task 6: Add integration fixtures and end-to-end verification for the real event path.

### Checkpoint: Complete

- [x] Existing UI tests remain green.
- [x] TypeScript and Qt builds pass.
- [x] Data/config/session isolation is verified with an isolated temporary root.
- [x] No secrets, system Pi paths, or raw shell command composition are introduced.

## Risks and Mitigations

| Risk                                                      | Impact   | Mitigation                                                                                                                           |
| --------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Pi CLI startup touches system data before parsing options | Critical | Set `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR` in the child environment; fail closed if the private root is unavailable |
| Pi JSONL protocol changes                                 | High     | Keep raw protocol inside Qt and map only the small stable event contract; fixture tests cover unknown events                         |
| QWebChannel leaks a powerful host object                  | High     | Expose only typed business slots; validate project paths and never expose arbitrary process/shell methods                            |
| Existing demo conversation regresses                      | Medium   | Preserve mock bridge and add UI tests before replacing demo behavior                                                                 |
| Development mode is not an OS filesystem sandbox          | High     | Document this limit; defer App Sandbox/entitlements to packaging, while enforcing private data roots now                             |

## Open Questions

- Confirm the Pi runtime layout used by development and future bundle builds; use an injected executable path until then.
- Decide whether BYOK is stored only in Keychain or also mirrored into Pi's app-private auth file; never use the system Pi auth file.

---

# Implementation Plan: Storage Layout Standardization

## Overview

将 Kiss Worker 的配置与数据/session 存储边界固定为两个用户主目录下的根目录，并让 Qt 宿主、Pi RPC bridge、开发文档和验证测试保持一致。

## Architecture Decisions

- 配置根目录固定为 `~/.config/kiss_worker_beta`。
- 数据与 session 根目录固定为 `~/.local/share/kiss_worker_beta`。
- Qt 使用 `QDir::homePath()` 拼接路径，不再使用 `QStandardPaths::AppDataLocation` 或 `KISS_WORKER_DATA_DIR` 覆盖默认根目录。
- 现有 `pi-agent/` 与 `sessions/` 子目录不再作为本次规范的一部分；Pi 的配置根和 session 根直接使用上述两个目录。
- 不兼容或迁移旧路径；本次不规定更细的子目录、文件名、格式和权限策略。

## Task List

### Phase 1: Runtime Boundary

- [ ] 添加固定路径解析测试，并修改 Qt 宿主与 `AgentBridge` 使用分离的配置根、数据/session 根。

### Phase 2: Documentation

- [ ] 新增存储管理规范，更新 Pi RPC 开发说明和现有集成规格中的路径描述。

### Checkpoint: Complete

- [ ] TypeScript 测试、构建、格式检查通过。
- [ ] Qt 构建与测试通过，fake Pi 收到的配置/session 环境路径符合规范。
- [ ] 差异中不再保留旧的 `KISS_WORKER_DATA_DIR` 运行说明或嵌套根目录约定。

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| 现有 bridge 构造参数只接受单一根目录 | High | 先新增分离根目录测试，再最小化修改构造参数和目录准备逻辑 |
| 用户误以为本次会迁移历史文件 | Medium | 文档明确“不兼容、不迁移旧路径” |
| macOS 主目录路径与测试临时目录混淆 | Medium | 路径解析使用可注入 home 的纯函数，bridge 集成继续使用临时根目录 |

## Open Questions

- 子目录、具体文件名、格式和权限策略留待后续开发按实际功能细化。
