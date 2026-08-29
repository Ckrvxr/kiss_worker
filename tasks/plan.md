# Implementation Plan: Conversation UI

## Conversation Stream Processing Hardening

### Overview

参考 t3code 的事件流处理方式，修复 Kiss Worker 中 Pi 对话流在实时增量、工具生命周期、回合切换和异常结束时的状态错配问题。保留现有 UI 结构和 Pi session 存储格式，只重做 sidecar/Qt/Web 之间的实时事件身份与 Web 端纯状态归并。

### Architecture Decisions

- 每次 prompt 生成稳定的 `turnId`，每个 assistant 片段生成稳定的 `messageId`，每条实时事件带 `eventId`；Web 端用 `messageId` 做片段级去重和快照校正，再按 `turnId` 合并成一个可见回答，不按“最后一条 assistant”猜测归属。
- sidecar 使用受控的 active prompt 生命周期；`abort` 可以打断当前 prompt，但旧回合事件不能影响新回合。
- `message_end` 只提供当前 assistant 的最终快照，`agent_end`/`agent_settled` 负责回合收口；Web reducer 对重复结束和未知工具更新保持幂等。
- 工具结果不在 Qt 边界提取单一文本，完整 JSON payload 继续传到执行过程展示层。
- Qt 只做协议边界校验和事件透传，不再重新猜测事件归属；历史消息继续使用已有 Pi session schema。

### Task List

#### Phase 1: Contract and pure reducer

- [x] Task 1：扩展实时 AgentEvent 身份字段，新增可测试的对话流 reducer，覆盖旧回合事件、重复工具事件、多 assistant 片段和错误收口。

#### Phase 2: Sidecar and native boundary

- [x] Task 2：sidecar 为 prompt/assistant segment 生成稳定身份，保留完整事件顺序并正确处理 `agent_settled`、prompt 异常和 abort。
- [x] Task 3：Qt 透传并校验 `turnId/messageId/eventId`，为每个 prompt 使用唯一命令 ID，避免旧响应/旧错误污染当前回合。

#### Phase 3: UI integration and verification

- [x] Task 4：ConversationView 改为消费 reducer，移除可变的“当前 assistant”猜测逻辑，保持历史恢复、自动滚动和停止操作行为。
- [x] Task 5：补充 Web/Qt/sidecar 回归测试，运行全量前端与 Qt 质量门禁并完成代码审查。

#### Phase 4: Streaming UX polish

- [x] Task 6：保持消息卡片和工具步骤 DOM 身份，按用户滚动意图跟随输出，并将 Markdown 更新合并到浏览器帧。
- [x] Task 7：实现经过净化的 GFM、结构化工具结果、平滑折叠动画和长内容内部滚动。
- [x] Task 8：扩展真实浏览器 E2E，覆盖唯一回答卡片、Markdown、工具详情、两轮对话、桌面/499px 响应式和控制台检查。

### Risks and Mitigations

| Risk                                        | Impact | Mitigation                                                                                    |
| ------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| Pi 在一次 turn 中产生多个 assistant message | High   | segment messageId；最终快照只更新同一 messageId，展示层按 turn 合并，工具按 turn/工具 ID 归并 |
| abort 后旧事件晚到                          | High   | turnId/eventId 过滤；active prompt 生命周期结束后不再接受旧回合                               |
| sidecar/Qt/Web 契约同步不完整               | High   | 先写 reducer 和契约测试，再逐层接入；每个切片单独运行测试                                     |
| 事件数量或工具输出无限增长                  | Medium | reducer 按稳定 ID 更新，工具更新不重复追加；保持现有 Pi 输出边界                              |

### Open Questions

- 事件契约按当前开发版本直接做 breaking change，不增加旧协议迁移层。

> 当前仓库布局：前端源码、测试、依赖和 Web 工具配置统一位于 `web/`；Qt 宿主位于 `qt/`；Pi runtime 使用系统安装，不随仓库携带。

## Overview

用真实任务和 Pi Session 把提交任务后的占位工作区替换为可交互的对话页，先完成消息流、AI 执行过程折叠状态和共享 composer，再做响应式与可访问性收尾。所有变化沿用现有 Home 视觉 token，不引入额外运行时依赖。

## Architecture Decisions

- `ConversationView` 作为新的对话路由入口，`App` 负责路由、持久化任务索引加载和当前任务映射。
- 路由使用轻量 History API 实现，不引入第三方路由依赖；`/` 为 Home，`/conversation/:taskId` 为对话页。
- `TaskComposer` 抽取为共享展示/交互组件；Home 负责创建任务，对话页负责追加真实 bridge 消息。
- 对话状态使用本地 Solid signal；执行状态来自 Pi bridge 事件，不用计时器模拟。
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

- [x] 所有 success criteria 满足；`npm --prefix web test`、build、lint、format:check 通过；完成浏览器视觉检查。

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

# Implementation Plan: Pi Agent Integration

## Overview

在现有 Solid.js 对话 UI 后接入 macOS Qt 宿主：Qt 使用 `QProcess` 启动 Node.js sidecar，sidecar 通过系统 Pi SDK 管理 AgentSession、模型和认证，再经 `QWebChannel` 向 Web UI 提供业务级事件。测试显式注入 fake bridge，真实 Pi 运行不依赖模型文本的确定性。

## Architecture Decisions

- Qt 只管理 Node.js sidecar 生命周期；对话、模型目录和认证统一由 sidecar 调用 Pi SDK。
- Pi 使用原生 Session 格式；应用只控制存储位置和项目到稳定 Session ID 的映射，不改 Session schema。
- sidecar 只输出经过筛选的历史和事件，Solid.js 只消费 `AgentBridge` 事件。
- Pi 和 Node 都是系统运行时依赖；默认从 `PATH` 查找，必要时用环境变量显式指定 Pi 路径。
- 项目级 Session 使用 Pi SDK `SessionManager` 指向应用私有目录，应用 agent 数据使用 `PI_CODING_AGENT_DIR`。
- 先完成可测试的 bridge 和 fake sidecar 流程，再接入真实 Conversation UI；fake 只存在于测试边界。

## Task List

### Phase 1: Foundation

- [x] Task 1: Define TypeScript bridge contract and Pi sidecar event mapping.
- [x] Task 2: Add Qt/CMake foundation and a testable Pi sidecar process wrapper.

### Checkpoint: Foundation

- [x] TypeScript contract/parser tests pass.
- [x] Qt Debug build and fake-process tests pass.
- [x] No code path falls back to the system Pi data directory.

### Phase 2: Host Bridge

- [x] Task 3: Expose the process wrapper through a Qt `QWebChannel` QObject.
- [x] Task 4: Add the Web UI QWebChannel adapter and require the Qt bridge at runtime.

### Checkpoint: Host Bridge

- [x] A fake sidecar can be opened, prompted, streamed, aborted, and closed through the bridge contract.
- [x] Invalid sidecar output and process failures become stable error events.

### Phase 3: Conversation Integration

- [x] Task 5: Connect `App` and `ConversationView` to the bridge and project-level Session lifecycle.
- [x] Task 6: Add integration fixtures and end-to-end verification for the real event path.

### Checkpoint: Complete

- [x] Existing UI tests remain green.
- [x] TypeScript and Qt builds pass.
- [x] Data/config/session isolation is verified with an isolated temporary root.
- [x] No secrets, system Pi paths, or raw shell command composition are introduced.

## Risks and Mitigations

| Risk                                                      | Impact   | Mitigation                                                                                                                          |
| --------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Pi sidecar touches system data before opening the session | Critical | Set the private `PI_CODING_AGENT_DIR` and explicit SDK `SessionManager` directory; fail closed if the private roots are unavailable |
| Pi sidecar protocol changes                               | High     | Keep the internal protocol inside Qt and map only the small stable event contract; fixture tests cover unknown events               |
| QWebChannel leaks a powerful host object                  | High     | Expose only typed business slots; validate project paths and never expose arbitrary process/shell methods                           |
| Real bridge event handling regresses                      | Medium   | Keep explicit fake-bridge component tests and Qt event fixtures                                                                     |
| Development mode is not an OS filesystem sandbox          | High     | Document this limit; defer App Sandbox/entitlements to packaging, while enforcing private data roots now                            |

## Open Questions

- Confirm the Pi runtime layout used by development and future bundle builds; use an injected executable path until then.
- Decide whether BYOK is stored only in Keychain or also mirrored into Pi's app-private auth file; never use the system Pi auth file.

---

# Implementation Plan: Storage Layout Standardization

## Overview

将 Kiss Worker 的 UI/Pi 配置与数据/session 分离为四个固定目录，并让 Qt 宿主、Pi SDK sidecar、JSONC 持久化、迁移、开发文档和验证测试保持一致。

## Architecture Decisions

- UI 配置根目录固定为 `~/.config/kiss_worker_beta/ui`，UI 数据根目录固定为 `~/.local/share/kiss_worker_beta/ui`。
- Pi 配置根目录固定为 `~/.config/kiss_worker_beta/pi`，Pi 数据/session 根目录固定为 `~/.local/share/kiss_worker_beta/pi`。
- Qt 使用 `QDir::homePath()` 拼接路径，不再使用 `QStandardPaths::AppDataLocation` 或 `KISS_WORKER_DATA_DIR` 覆盖默认根目录。
- UI 配置和数据统一使用 JSONC；Pi 配置与数据保留 Pi 原生格式。
- 首次启动复制迁移旧根目录，保留源文件并生成 `tasks.json.bak`，不覆盖已经存在的新目标文件。
- 不新增 `folder.jsonc`；新建会话默认目录由 Qt 遍历 `ui/tasks.jsonc` 的创建顺序，跳过失效路径，无有效历史时回退到 `~/Documents/KissWorker`。
- `tasks.jsonc` 的 `version` 是未来迁移入口；未知版本或 schema 失败时保留原文件，新建会话仍可使用默认目录建议。

## Task List

### Phase 1: Runtime Boundary

- [x] 添加四类固定路径、JSONC 和旧数据迁移测试，并修改 Qt 宿主与 `AgentBridge` 使用 UI/Pi 分离目录。

### Phase 2: Documentation

- [x] 新增存储管理规范，更新 Pi sidecar 开发说明和路径描述。

### Checkpoint: Complete

- [x] TypeScript 测试、构建、格式检查通过。
- [x] Qt 构建与测试通过，fake sidecar 收到的配置/session 路径符合规范。
- [x] Qt 实现和开发文档中不再保留旧的 `KISS_WORKER_DATA_DIR` 运行说明；UI/Pi 目录、JSONC 文件和迁移规则已固定。
- [x] 新建会话默认目录只由创建顺序决定；打开会话和发送消息不会改变最近目录。

## Risks and Mitigations

| Risk                                 | Impact | Mitigation                                                                           |
| ------------------------------------ | ------ | ------------------------------------------------------------------------------------ |
| 现有 bridge 构造参数只接受单一根目录 | High   | 先新增分离根目录测试，再最小化修改构造参数和目录准备逻辑                             |
| 旧目录迁移中断或覆盖新文件           | High   | 迁移采用复制、目标存在时跳过，并保留源文件和 `tasks.json.bak`                        |
| 会话索引版本升级或路径失效           | High   | 使用 `version` 迁移入口；校验失败保留原文件，默认目录回退到 `~/Documents/KissWorker` |
| macOS 主目录路径与测试临时目录混淆   | Medium | 路径解析使用可注入 home 的纯函数，bridge 集成继续使用临时根目录                      |

## Open Questions

- UI 文件统一使用 JSONC；Pi 文件由 Pi 原生格式约束；具体 UI 文件按功能继续细化。

---

# Implementation Plan: Real Runtime and Persistent Tasks

## Overview

移除生产运行时的隐式 mock bridge 与演示会话，要求 Web UI 连接真实 Qt/QWebChannel；任务索引通过 UI 数据目录持久化，Pi 原生 session 继续作为对话历史的真实来源。

## Architecture Decisions

- `createRuntimeAgentBridge` 在没有 Qt WebChannel 时失败，不再自动创建 mock bridge。
- Qt 宿主启动时自动发现 PATH 中的真实 Pi；`KISS_WORKER_PI_PROGRAM` 可覆盖，找不到真实 Pi 时直接失败。
- 任务索引由 Qt `AgentBridge` 以 UI 数据目录下的原子 JSONC 文件保存，Web UI 只通过类型化契约读写。
- 生产 UI 不再展示 seeded sidebar、路由 fallback task 或 demo conversation；测试可以显式注入 fake bridge 和 fixture。
- 不改变 Pi 原生 Session schema；对话历史继续由 Pi 的 session 文件恢复。

## Task List

### Phase 1: Contract and Persistence

- [x] 扩展任务 bridge 契约，补充 Qt 任务索引读写测试和 QWebChannel adapter 测试。

### Phase 2: Real Runtime UI

- [x] 移除运行时 mock/demo fallback，加载持久化任务并让 Sidebar、路由和 Conversation 使用真实任务。

### Checkpoint: Complete

- [x] 新任务关闭并重新打开宿主后仍可出现在 Recents，并恢复对应 Pi session 历史。
- [x] 无 Qt host 时不再启动 mock UI，而是显示明确的宿主连接错误。
- [x] 前端与 Qt 全量测试、构建和格式检查通过。

## Risks and Mitigations

| Risk                                         | Impact | Mitigation                                            |
| -------------------------------------------- | ------ | ----------------------------------------------------- |
| 任务 JSON 被手工修改或损坏                   | High   | Qt 边界严格校验，读取失败时返回稳定错误且不覆盖原文件 |
| 新增 bridge 方法破坏现有 QWebChannel adapter | Medium | 先更新类型契约和 adapter 测试，再修改 Qt slot         |
| 移除演示数据后未知路由无任务可渲染           | Medium | 未知任务明确显示不可用状态并返回 Home，不构造伪任务   |

## Open Questions

- 任务索引首版使用单个 `ui/tasks.jsonc` 文件；任务数量增长后的分页/索引优化留待后续。

---

# Implementation Plan: Settings UI（Mock）

## Overview

将 `tasks/todo.md` 中的设置页大任务拆为可独立验收的前端 UI 切片。首版实现 `/settings/:entry` 页面、分组导航、搜索和 mock 控件反馈，不接入 Qt/Pi bridge、真实配置或持久化。详细范围、信息架构和边界见 `SPEC-settings-ui.md`。

## Architecture Decisions

- 继续使用现有轻量 History API，在 `AppRoute` 中增加 `settings`，不引入路由依赖。
- `SettingsView` 负责页面展示和局部交互；设置条目使用纯数据模型驱动，避免四个分组复制结构。
- Settings 入口由 Sidebar 通过回调通知 App；App 负责路由，保持 Sidebar 不直接依赖路由实现。
- 搜索、当前条目和 mock 控件状态只存在于设置页实例中，不进入 `AgentBridge`、session 索引或 Web 存储。
- 用户界面 USER INTERFACE、模型 MODEL、Power、环境 ENVIRONMENT 内容在共享 shell 完成后可并行开发；最终统一做响应式和可访问性检查。

## Task List

### Phase 1: Contract and Shell

- [x] Task 1：固化设置页的信息架构、数据类型和 mock 状态边界。
- [x] Task 2：接入 `/settings/:entry` 路由、Sidebar Settings 入口以及浏览器前进/后退。
- [x] Task 3：实现设置页共享 shell、分组导航、条目选择、搜索和无结果状态。

### Checkpoint: Shell

- [x] `/settings` 和 `/settings/:entry` 可直接访问，Settings 入口可进入，New chat/浏览器后退行为正常。
- [x] 搜索、键盘焦点和空状态测试通过；不触碰 AgentBridge。

### Phase 2: Settings Content Slices

- [x] Task 4：实现用户界面 USER INTERFACE 分组 mock 内容，主页、侧栏、对话页归入外观详情内容分区。
- [x] Task 5：实现模型分组 mock 内容。
- [x] Task 6：实现能力 Power 分组 mock 内容，组合技作为单一页面承载五个内置预设开关。
- [x] Task 7：实现环境 ENVIRONMENT 分组、反馈入口和“直接问 AI”引导。

### Checkpoint: Content

- [x] 四个分组均覆盖 `todo.md` 条目，选中状态、mock 状态反馈和空状态一致。
- [x] Home、Conversation、Sidebar 既有回归测试保持通过。

### Phase 3: Quality Gate

- [x] Task 8：完成响应式、键盘可用性、减少动效和视觉层级收尾。
- [x] Task 9：执行完整验证并修复测试、类型、格式和浏览器运行问题。

### Checkpoint: Complete

- [x] `npm --prefix web test`、build、lint、format:check 通过。
- [x] 浏览器检查 1000px 最小宽度，无横向滚动或 console error；本阶段不做窄屏重排。
- [x] 明确确认本阶段没有真实设置写入、bridge 变更或 secret 存储。

## Risks and Mitigations

| Risk                                | Impact | Mitigation                                                               |
| ----------------------------------- | ------ | ------------------------------------------------------------------------ |
| mock UI 被误解为真实设置已生效      | High   | 页面文案、状态徽标和 spec 明确标注 mock/未配置；不调用任何配置接口       |
| 设置条目增多导致重复组件和难以维护  | Medium | 先定义数据模型和共享 SettingsRow/Section，再实现四个内容切片             |
| 新路由破坏未知路由或会话路由        | Medium | 先补路由纯函数和 App/Sidebar 回归测试，保持未知路径回 Home               |
| 1000px 最小宽度下导航和内容互相挤压 | Medium | 固定桌面最小宽度，检查 1000px 视口下无横向滚动                           |
| 真实配置需求提前渗入首版            | High   | 明确列入 Out of scope；需要 bridge、持久化或 secret 时另开 spec 并先确认 |

## Open Questions

- 页面标题、分组语言和 mock 默认值仍待产品确认；未确认前使用 `SPEC-settings-ui.md` 中的保守默认。
- 帮助引导未来的真实目标未确定；本阶段只做可操作的视觉反馈。

---

# Implementation Plan: Responsive Window Layout

## Overview

在保持现有大窗口视觉结构和业务行为不变的前提下，将原生窗口最小尺寸调整为 `400 × 400px`，实现图标侧栏和顶栏两级窄屏布局，并对主页、对话页、共享 composer 和设置页进行小尺寸适配。具体约束见 `SPEC-responsive-window-layout.md`。

## Task List

### Phase 1: Window and Mode Foundation

- [ ] Task 16：调整 Qt/Web 根容器最小尺寸契约。
- [ ] Task 17：建立 `600px` / `500px` 两级响应式侧栏模式，补充模式可见性和手动状态测试。

### Checkpoint: Shell Modes

- [ ] Qt 窗口可缩小到 `400 × 400px`。
- [ ] `≥600px` 完整侧栏、`500–599px` 图标侧栏、`400–499px` 顶栏的模式边界明确且无横向溢出。

### Phase 2: Core Content Adaptation

- [ ] Task 18：适配主页、对话页和共享 composer 的窄屏间距、滚动、换行和装饰元素。
- [ ] Task 19：适配设置页的上下布局、横向设置导航、单列详情和独立滚动。

### Checkpoint: Core Pages

- [ ] Home、Conversation、Settings 在 `400 × 400px` 和 `499 × 600px` 可正常操作。
- [ ] 消息区、设置详情和 composer 没有横向溢出，发送/导航/设置入口仍可用。

### Phase 3: Screenshot and Regression Gate

- [ ] Task 20：补全浏览器尺寸回归、截图验收和全量质量门禁。

### Checkpoint: Complete

- [ ] 截图覆盖 `1440×900`、`1000×800`、`599×600`、`499×600`、`400×400`。
- [ ] 所有测试、构建、Lint、格式检查和 E2E 通过。
- [ ] 大窗口截图确认无非预期视觉回归。

## Dependency Order

Task 16 → Task 17 → Task 18/19 → Task 20。Task 18 与 Task 19 在壳层模式稳定后可并行；截图验收必须在两者完成后进行。

## Risks and Mitigations

| Risk                          | Impact | Mitigation                                                   |
| ----------------------------- | ------ | ------------------------------------------------------------ |
| CSS 断点覆盖现有宽度/折叠规则 | High   | 先写尺寸回归，使用明确模式选择器和浏览器 computed style 检查 |
| 顶栏内容过多导致入口被裁切    | High   | 会话区单独横向滚动，核心入口保持固定可见                     |
| 设置页窄屏双栏互相挤压        | High   | 在 `599px` 以下切换上下布局，设置导航和详情分别管理滚动      |
| composer 高度挤压消息区       | Medium | 消息区 `min-height: 0` 独立滚动，composer 控件允许换行       |
| 大窗口视觉回归                | High   | 固定 `1440×900`、`1000×800` 截图作为回归基线                 |

## Screenshot Acceptance Matrix

| Viewport   | Expected mode | Required checks                      |
| ---------- | ------------- | ------------------------------------ |
| `1440×900` | 完整侧栏      | 现有大布局、截图无明显回归           |
| `1000×800` | 完整侧栏      | 最小桌面布局、无横向溢出             |
| `599×600`  | 图标侧栏      | 侧栏强制收起、核心图标可见           |
| `499×600`  | 顶栏          | 无收起按钮、入口横向排列、会话可滚动 |
| `400×400`  | 顶栏          | 主页/对话/设置无裁切、核心操作可用   |

---

# Implementation Plan: Real Pi Model Access and Selection

## Overview

将“模型接入”从演示控件替换为 Pi 当前运行时能力：供应商目录和可用模型由 Pi SDK 动态提供，API Key 写入 Pi 私有凭据存储，OAuth 复用 Pi provider 自带登录流程；会话的模型切换和思考强度切换也由同一个 Node.js sidecar 的 Pi SDK 执行。首版继续遵循按需展开，只为模型接入增加自定义供应商、自动/手动模型目录和本地配置，不扩展套餐/余额等设置卡片。

## Task List

### Phase 1: Native Pi capability boundary

- [x] Task 21：加入隔离的 Node Pi SDK 控制进程，定义无 secret 的 JSONL 请求/响应协议。
- [x] Task 22：将供应商目录、API Key、OAuth、登出和状态检查暴露给 QWebChannel，并补充请求相关性与输入校验。

### Checkpoint: Native boundary

- [x] 控制进程使用应用私有 Pi 配置目录和 Pi 原生 `ModelRuntime`。
- [x] stdout/QWebChannel/日志中不出现 API Key、OAuth token 或完整凭据。
- [x] Pi SDK 不可用时设置页收到明确可操作错误，主会话不被静默降级。

### Phase 2: Real settings and model chooser

- [x] Task 23：设置页展示 Pi 实际供应商、认证能力、状态和可用模型，并支持 API Key 保存、OAuth 登录、登出和检查。
- [x] Task 24：在文件夹选择右侧加入模型选择；模型支持思考时显示第二个思考强度按钮。
- [x] Task 25：将选择结果应用到新会话和当前会话的 Pi SDK AgentSession，保持选择只在内存中，不落 Web Storage。

### Checkpoint: User flow

- [x] 设置页可从 Pi 读取全部当前供应商，且真实凭据变更后可刷新可用模型。
- [x] 主页面模型按钮与设置页的可用模型一致；无认证模型时显示清晰的未接入状态。
- [x] 选择 reasoning 模型时显示思考强度，非 reasoning 模型不显示第二按钮。

### Phase 3: Verification and docs

- [x] Task 26：补充前端 bridge、设置、composer、Qt sidecar 集成测试，并用临时私有目录做 Pi SDK 会话实测。
- [x] Task 27：更新 README 和开发文档，执行前端、Qt、格式和浏览器验证。

### Checkpoint: Complete

- [x] 真实 Pi SDK sidecar 协议和 AgentSession 均通过测试。
- [x] 无凭据环境仍可启动应用并浏览供应商目录；真实凭据环境可完成连接检查和模型请求。
- [x] 不提交 commit/push，保留工作区现有用户修改。

### Phase 4: Model access configuration v1

- [x] 内置和自定义供应商按当前供应商刷新模型目录，失败时保留旧目录并回传错误。
- [x] 使用 Pi `native provider` 注册自定义供应商，实际模型调用继续走 Pi SDK API stream。
- [x] 添加模型启停、别称、上下文/输出上限、输入类型、思考强度和默认值配置。
- [x] 添加自定义供应商编辑/确认删除、三种 API 格式和可覆盖的模型列表地址/认证请求头。
- [x] 补充本地 HTTP 目录、认证请求头、远端模型消失保留和前端配置弹窗测试。

## Dependency Order

Task 21 → Task 22 → Task 23/24 → Task 25 → Task 26 → Task 27。Task 23 和 Task 24 可并行实现，但都依赖稳定的前端 bridge 契约。

## Risks and Mitigations

| Risk                             | Impact | Mitigation                                                                |
| -------------------------------- | ------ | ------------------------------------------------------------------------- |
| Pi 版本更换后供应商增加或减少    | Medium | 供应商和模型动态读取 Pi SDK，不在 Web UI 维护硬编码清单                   |
| OAuth 交互需要验证码或选择       | High   | 由 Qt 原生输入对话框承接 Pi `AuthInteraction`，URL 仅允许安全外部协议     |
| API Key 泄露到浏览器持久化或日志 | High   | API Key 仅短暂存在设置组件内存，写入由 native Pi SDK 完成；响应只返回状态 |
| sidecar 不可用                   | Medium | 设置页显示错误；不静默伪造“已连接”                                        |
| 可用模型数量过大                 | Medium | UI 只接收 Pi 已认证的最小模型字段，并在选择器中搜索/分组                  |

---

# Implementation Plan: Node Core Architecture

状态：待批准
依据：[SPEC-node-core-architecture.md](../SPEC-node-core-architecture.md) 与 [ADR-006](../docs/decisions/ADR-006-node-core-service.md)

## Outcome

用一条 `Official Web → HTTP/WebSocket → Node Core → Pi SDK/SQLite` 业务路径替换当前 `QWebChannel → C++ → JSONL → Node` 链路。交付后，普通浏览器与 Qt WebView 共用完全相同的快照、命令和事件协议；Qt 只管窗口、托盘、Node 进程和少量原生能力。

## Source-verified Stack Decisions

| Decision             | Proposed lock                                                              | Reason                                                                                                     |
| -------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Node runtime         | `>=24`                                                                     | Pi `0.84.3` 需要 `>=22.19.0`；Node 24 同时提供稳定、无实验开关的 `node:sqlite`。开发机已是 Node `26.5.0`。 |
| Pi SDK               | `@earendil-works/pi-coding-agent@0.84.3` 与 `@earendil-works/pi-ai@0.84.3` | 锁定已在本机验证的同版本公开 API，不依赖系统全局包或深层路径。                                             |
| HTTP/WS              | `fastify@5.12.1`、`@fastify/websocket@11.3.0`、`@fastify/static@10.1.3`    | 一个同源服务器承载 JSON、WebSocket 和 Web 静态资源；官方插件可共用 lifecycle hook 与测试注入能力。         |
| Runtime schema       | `typebox@1.3.7`                                                            | 用一份 schema 同时产生静态类型和边界校验；与锁定 Pi 版本已使用的版本对齐。                                 |
| Application database | Node 内置 `node:sqlite` + 显式 SQL                                         | 不加 ORM 和原生 addon；使用 prepared statement、事务、外键和唯一约束表达持久化不变式。                     |
| Tests                | 现有 Vitest + Fastify `inject()` + Qt CTest + 真实浏览器 E2E               | 先在进程内验证协议/应用/传输，再验证随机端口和 Qt 生命周期。                                               |

上表是本计划要求批准的生产依赖与版本决策。实施时使用 exact version，不使用 `latest` 或宽泛版本范围。

## Runtime Decisions

- 每个已打开会话对应一个 `SessionRuntimeEntry`，内含 Pi `AgentSessionRuntime`、当前 session 订阅和该会话的命令队列。Pi 替换 session 后立即重绑订阅，不保留全局 `activeSession`。
- SQLite 只存 Kiss Worker 元数据、设置和命令收据；Pi 会话、模型配置和凭据继续由 Pi 原生文件管理。同步 SQLite API 只用于短小元数据事务，长耗时 Pi/网络操作不持有数据库事务。
- 本地启动认证使用 Node `crypto` 生成的一次性 bootstrap token。Qt 从 Node 就绪记录获取 token，Web 通过 `nativeShell` 取用一次并 `POST /api/auth/bootstrap`；Node 设置 `HttpOnly`/`SameSite=Strict` 会话 cookie。Headless 模式在终端显示一次性 token，由官方 Web 登入。
- Node 默认只监听 loopback，并校验 Host/Origin。非 loopback 监听、设备身份和撤销仍属于下游 `remote-access`。
- 本轮开发和未有安装器的运行使用系统 Node `>=24`；Qt launcher 接受可注入可执行路径，为后续安装包使用应用相对 Node 留好边界。打包 Node 可执行文件不扩入本轮架构切换。
- 当前版本直接 breaking change：不读取旧 UI JSONC，不保留旧协议 adapter，旧文件不删除。

## Dependency Graph

```text
root npm workspace + protocol schemas
  → Node bootstrap/auth/static transport + SQLite foundation
    → application core + Pi runtime/session adapters
      → HTTP commands + WebSocket event projection
        → official Web network client
          → multi-client consistency and recovery
            → Qt thin shell lifecycle/nativeShell
              → parity gate and legacy-path removal
```

`remote-access` 只依赖最后稳定的协议和认证边界，不与本轮任务并行。

## Vertical Delivery Slices

### Slice 1: Headless walking skeleton

- 建立根 npm workspace、`packages/protocol`、`server` 包和 exact dependency lock。
- 实现可注入的 Fastify app factory、loopback 启动、就绪记录、bootstrap 认证、`/health`、初始 snapshot 与生产 Web 静态资源。
- 普通浏览器可以不启动 Qt 登入并看到空应用快照。

### Slice 2: Real conversation through Node

- 实现 SQLite schema/repository、任务索引、Pi 路径边界、`SessionRegistry` 和 Pi 公开 SDK adapter。
- 串通创建/打开会话、历史、prompt 自动排队、stream、abort 和会话列表；每个命令显式带 `sessionId`。
- Web 改用 network client 后，普通浏览器可完成一轮真实 Pi 对话；生产还未删除旧链路。

### Checkpoint A: Browser-first core

- protocol、SQLite、Pi integration、HTTP/WS transport 和 Web client 测试通过。
- 隔离的 Pi 临时目录中可执行真实 session 打开、prompt、abort 和重启恢复。
- 用真实浏览器验证不需要 Qt/QWebChannel 业务对象。

### Slice 3: Models, credentials and application settings

- 把已有 provider/model/auth/catalog/settings 能力迁入 Node application service，只调用 Pi 公开 `ModelRuntime` API。
- 凭据只进入 Pi 原生 credential store；HTTP 响应、SQLite、事件和日志只包含状态。
- 将任务、UI 设置和当前 runtime 选择收归 Node snapshot，移除 Web 业务持久化。

### Slice 4: Multi-client consistency

- 实现 `serverInstanceId/stateRevision/eventSequence`、连接期间事件缓冲、序列缺口重拉快照和服务器重启恢复。
- 实现 `clientCommandId` 收据、payload hash、SQLite 唯一约束和单会话命令串行化；重启中断的命令返回明确 `unknown` 而不自动重执行。
- 同时连接至少两个官方 Web 客户端，验证快照、流式事件、命令结果和设置更新可见。

### Checkpoint B: Authoritative server

- 两客户端、断线重连、序列缺口、Node 重启和重复命令集成测试通过。
- 传输层无直接 SQL/Pi 调用；应用层无 Fastify/Qt/Solid 导入；SQLite 不含 secret 或完整 Pi 消息。
- 非 loopback、无凭据、错误 Origin 和非官方 schema 请求均 fail closed。

### Slice 5: Qt thin shell cutover

- Qt 改为启动 Node Core、解析就绪记录、加载同源页面，并仅注册 `nativeShell`。
- 完成关窗口隐藏到托盘、恢复窗口、明确退出前有界优雅停止 Node，以及 Node 崩溃的显式错误状态。
- Qt WebView 与普通浏览器执行同一套 HTTP/WS 业务 E2E，Qt 测试不再复制 Pi 业务 fixture。

### Slice 6: Parity gate and destructive cutover

- 对照现有会话、模型、设置、存储和桌面生命周期能力矩阵补齐遗漏，运行全量 JS/Qt/浏览器门禁。
- 功能对等通过后，一次性删除 C++ `AgentBridge`/`PiControlProcess`、JSONL sidecar、Web QWebChannel 业务 adapter 及专用 fixture；删除操作移入系统回收站，不使用 `rm`。
- 更新 README、Taskfile、开发/运行文档和 ADR 索引，确认生产只有新路径。

### Final Gate

- `npm install`、根工作区 build/test/lint/format、Qt build/CTest、普通浏览器 E2E 和 Qt WebView E2E 全部通过。
- Node Core 可独立启动，Qt 不存在业务 bridge，Pi SDK 不存在子进程/RPC 路径，Web 不存在业务持久化。
- 快照/事件、命令幂等、托盘生命周期、secret 边界和回收站删除均有自动化证据。

## Detailed-task Rules

计划批准后才在 `tasks/todo.md` 写详细任务。每个任务：

- 一次只交付一个可验证行为，通常不超过 5 个实现文件；契约、测试、实现按 TDD 顺序完成。
- 每个 slice 完成后运行局部门禁，Checkpoint 再运行跨包/真实运行时验证。
- 旧生产路径在 Slice 6 前仅用于对等验证，不为它新增功能或兼容层。
- 任何新生产依赖、非 loopback 监听、CI 修改、远程访问或已确认边界变更继续 ask first。

## Risks and Mitigations

| Risk                                 | Impact   | Mitigation                                                                                           |
| ------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------- |
| Pi runtime session 替换后订阅失效    | High     | `SessionRuntimeEntry` 拥有当前订阅；`new/switch/fork/import` 后原子重绑并发 runtime snapshot。       |
| 继续使用 Pi 私有/深层导入            | High     | 只导入 Pi 包公开 exports；把 `pi-ai` 声明为同版本直接依赖；类型和真实 SDK 集成测试同时锁定。         |
| 同步 SQLite 阻塞事件流               | Medium   | 仅保存小元数据，prepared statement 和短事务；不存 Pi 消息/工具 payload；在集成测试中测量事件延迟。   |
| snapshot 与 WebSocket 连接竞态       | High     | 连接后缓冲事件，快照返回 sequence 水位，应用后丢弃旧事件；缺口直接重拉。                             |
| 命令在进程崩溃时结果不可知           | High     | 执行前持久化 receipt/payload hash，成功后持久化结果；遗留 in-flight 状态不自动重放，返回 `unknown`。 |
| bootstrap token 泄漏或无认证本地服务 | Critical | token 高熵、单次、短时效，不写日志；cookie 为 HttpOnly/Strict；校验 Host/Origin；默认 loopback。     |
| 对等判断过早导致删除旧路径后缺功能   | High     | 维护现有能力矩阵；普通浏览器与 Qt 各跑真实 Pi E2E；只在 Final Gate 前执行一次性切换。                |

## Source Notes

- Node `node:sqlite` 官方文档确认 `DatabaseSync`、prepared statements、transaction/backup 能力，且该模块已不再需要实验开关：[Node.js SQLite](https://nodejs.org/api/sqlite.html)。
- Fastify 官方文档覆盖 TypeScript schema route、lifecycle hook、`inject()` 测试以及官方 static/WebSocket 插件：[TypeScript](https://fastify.dev/docs/latest/Reference/TypeScript/)、[Testing](https://fastify.dev/docs/latest/Guides/Testing/)。
- TypeBox 官方文档确认 `Type.Object`、`Type.Static`、runtime compile/parse 和 discriminated union 用法：[TypeBox package](https://www.npmjs.com/package/typebox)。
- 已安装 Pi `0.84.3` 文档明确 SDK 用于自定义 Web/桌面 UI，并公开 `createAgentSessionRuntime`、`ModelRuntime`、`SessionManager` 和事件订阅：[Pi SDK documentation](/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md)。
