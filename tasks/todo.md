# Settings UI（Mock）任务清单

来源：原始设置页需求已保留在 [tasks/todo.md.bak](/Users/ckrvxr/MyWorkSpace/kiss_worker/tasks/todo.md.bak)，范围与边界见 [SPEC-settings-ui.md](/Users/ckrvxr/MyWorkSpace/kiss_worker/SPEC-settings-ui.md)。

本清单中的设置内容只做前端界面和页面内 mock 反馈；不接入 AgentBridge、Qt/Pi、真实设置配置、OAuth/API 或新生产依赖。应用运行时的会话索引、Pi Session 及其存储迁移另由存储规范任务维护。

## Phase 1：契约与页面骨架

### Task 1：固化设置页信息架构与 mock 数据契约

**描述：** 将四个设置分组、条目 ID、显示名称、默认 mock 值和可交互类型整理成纯数据模型，明确空白条目的处理方式；补充搜索过滤和默认选中项的纯函数。

**验收标准：**

- [x] 用户界面 USER INTERFACE、模型 MODEL、能力 Power、环境 ENVIRONMENT 及原始需求中的所有条目都有稳定 ID 和分组。
- [x] 搜索匹配大小写/空白行为明确；搜索同时支持分组名和条目名。
- [x] mock 数据不包含真实 secret、路径、配置写入动作或 bridge 依赖。

**验证方式：** 为数据分组、默认选中项、搜索命中/无结果补单元测试；运行 `npm --prefix web test`。

**依赖：** 无。

**可能涉及文件：** `SPEC-settings-ui.md`、`web/src/ui/features/settings/settings-data.ts`、`web/src/ui/features/settings/settings-state.ts`、`web/tests/settings-state.test.ts`。

**预计范围：** Medium（3–4 个文件）。

### Task 2：接入 Settings 路由和侧栏入口

**描述：** 扩展现有 History API 路由，增加 `/settings/:entry`；让 Sidebar 的 Settings 按钮通过回调进入 `/settings/general`，并保留 Home、Conversation、未知路径和浏览器前进/后退行为。

**验收标准：**

- [x] 侧栏 Settings 入口能导航到 `/settings/general`，当前入口具有 active/`aria-current` 状态。
- [x] 直接打开 `/settings` 或 `/settings/:entry`、浏览器后退/前进和 New chat 返回 Home 均正确。
- [x] 未知路径仍按现有约定回到 Home，现有会话切换不回归。

**验证方式：** 补充 `app-router`、App 和 Sidebar 测试；运行 `npm --prefix web test` 与 `npm --prefix web run build`。

**依赖：** Task 1。

**可能涉及文件：** `web/src/ui/app/app-router.ts`、`web/src/ui/app/App.tsx`、`web/src/ui/features/shell/Sidebar.tsx`、`web/tests/app-router.test.ts`、`web/tests/app.test.tsx`、`web/tests/sidebar.test.tsx`。

**预计范围：** Medium（5–6 个文件）。

### Task 3：实现设置页共享 shell、导航和搜索

**描述：** 创建 `SettingsView` 及必要的共享子组件，完成页面标题、左侧分组/条目导航、右侧内容占位、当前条目切换、搜索框和无结果状态；让设置页在路由下真实渲染。

**验收标准：**

- [x] 四个分组及其条目可导航，当前条目有明确视觉和语义选中状态。
- [x] 搜索框支持键盘输入、清空和 Escape；无结果显示可访问的空状态。
- [x] 页面没有依赖 bridge/持久化，未实现内容明确显示为 mock/未配置。

**验证方式：** 补充 SettingsView 组件测试，覆盖分组切换、搜索、空状态和键盘焦点；运行前端测试与构建。

**依赖：** Task 1、Task 2。

**可能涉及文件：** `web/src/ui/features/settings/SettingsView.tsx`、`web/src/ui/features/settings/settings-state.ts`、`web/src/ui/styles/global.css`、`web/tests/settings-view.test.tsx`、`web/src/ui/app/App.tsx`。

**预计范围：** Medium（约 5 个文件；导航先保持在 SettingsView 内，只有复用需求明确时再拆组件）。

## Checkpoint：Shell 完成

- [x] `/settings`、侧栏入口、前进/后退和 New chat 路径均通过测试。
- [x] 搜索/键盘交互测试通过，前端可构建。
- [x] 评审页面骨架和信息架构后再实现四个内容分组。

## Phase 2：四个设置内容切片

### Task 4：实现用户界面 USER INTERFACE 分组 mock 内容

**描述：** 在共享 shell 中实现常规/语言、行为、外观（页面内含主页、侧栏、对话页内容分区）、托盘的 mock 设置行和状态反馈，保持数据驱动结构。

**验收标准：**

- [x] 七个条目均可从导航进入，语言和其他条目有明确的未配置/演示状态。
- [x] 主页、侧栏、对话页作为外观详情页的内容分区展示，不生成导航子项或独立路由。
- [x] 开关、选择或按钮等 mock 控件有可见反馈，但刷新页面或离开页面不要求保留。
- [x] 每个控件有可访问名称、键盘操作和可见焦点。

**验证方式：** 补 UI 分组组件测试；运行 `npm --prefix web test`、`npm --prefix web run lint`。

**依赖：** Task 3。

**可能涉及文件：** `web/src/ui/features/settings/SettingsView.tsx`、`web/src/ui/features/settings/settings-data.ts`、`web/src/ui/styles/global.css`、`web/tests/settings-view.test.tsx`。

**预计范围：** Medium（3–4 个文件）。

### Task 5：实现模型 MODEL 分组 mock 内容

**描述：** 实现模型接入、反向代理两个模型设置条目，以 provider 状态卡或设置行展示 mock 状态，并明确不会校验或保存凭证。

**验收标准：**

- [x] 模型接入、反向代理都能进入并展示独立内容。
- [x] 凭证相关区域只显示占位/未配置状态，不读取输入内容、不写入 Web 存储、不调用真实接口。
- [x] 连接/检查等按钮若存在，只显示页面内演示反馈并标注 mock。

**验证方式：** 补模型分组组件测试，断言 AgentBridge 未被调用；运行 `npm --prefix web test`、`npm --prefix web run build`。

**依赖：** Task 3。

**可能涉及文件：** `web/src/ui/features/settings/SettingsView.tsx`、`web/src/ui/features/settings/settings-data.ts`、`web/tests/settings-view.test.tsx`。

**预计范围：** Small–Medium（2–4 个文件）。

### Task 6：实现能力 Power 分组 mock 内容

**描述：** 实现上下文管理、组合技、工具、技能、命令、分析的 mock 展示；组合技作为单一设置页面，在页面内列出 Browser Use、Computer Use、Web search、Paper search、AST-Grep 五个内置预设，并显示独立启用状态。

**验收标准：**

- [x] Power 下的六类入口全部可见且可定位；组合技页面内展示五个内置预设。
- [x] 五个组合技预设不生成子导航或独立路由，各自提供可同时启用的 mock 开关。
- [x] 组合技/工具/技能等状态仅为 mock 反馈，不触发插件加载、命令执行或外部网络请求。
- [x] 长名称、空状态和状态徽标在窄宽度下可换行且不造成横向滚动。

**验证方式：** 补能力分组组件测试，并执行 `npm --prefix web test`、`npm --prefix web run format:check`。

**依赖：** Task 3。

**可能涉及文件：** `web/src/ui/features/settings/SettingsView.tsx`、`web/src/ui/features/settings/settings-data.ts`、`web/src/ui/styles/global.css`、`web/tests/settings-view.test.tsx`。

**预计范围：** Medium（3–4 个文件）。

### Task 7：实现环境 ENVIRONMENT 分组、反馈入口和 AI 引导

**描述：** 实现存储、环境完整性、迁移与修复、调试、反馈五个环境条目，并加入“有任何问题？试试直接问 AI？”引导入口；所有动作只产生 mock 反馈。

**验收标准：**

- [x] 四个环境条目都有明确状态、说明和可操作的 mock 控件/入口。
- [x] 不显示真实 home 路径、Pi 配置、密钥或环境探测结果。
- [x] AI 引导入口可键盘操作，有明确的 mock 反馈，不伪装成已打开真实会话。

**验证方式：** 补环境分组和引导入口组件测试；运行 `npm --prefix web test`、`npm --prefix web run lint`。

**依赖：** Task 3。

**可能涉及文件：** `web/src/ui/features/settings/SettingsView.tsx`、`web/src/ui/features/settings/settings-data.ts`、`web/src/ui/styles/global.css`、`web/tests/settings-view.test.tsx`。

**预计范围：** Medium（3–4 个文件）。

## Checkpoint：内容完成

- [x] 四个分组覆盖原始 `todo.md` 的全部条目，没有遗漏空白条目的处理说明。
- [x] Settings 页面测试与既有 Home、Conversation、Sidebar、bridge 测试全部通过。
- [x] 页面未新增 bridge 方法、配置写入或生产依赖。

## Phase 3：质量门禁

### Task 8：完成响应式、可访问性和动效收尾

**描述：** 根据现有 design tokens 完成设置页视觉层级、窄屏布局、滚动策略、键盘焦点、语义标签和 `prefers-reduced-motion` 处理。

**验收标准：**

- [x] 320/768/1024/1440px 下无横向滚动、内容遮挡或焦点不可见。
- [x] 分组导航、搜索、控件和帮助入口可仅用键盘完成，状态不只依赖颜色。
- [x] 动效遵守现有 token 和减少动效偏好，不引入新的颜色体系。

**验证方式：** 运行组件测试、格式检查，并用浏览器检查上述尺寸和键盘路径。

**依赖：** Task 4、Task 5、Task 6、Task 7。

**可能涉及文件：** `web/src/ui/features/settings/SettingsView.tsx`、`web/src/ui/styles/global.css`、`web/tests/settings-view.test.tsx`。

**预计范围：** Medium（3–4 个文件）。

### Task 9：完整验证和回归修复

**描述：** 执行前端全量测试、构建、lint、格式检查和现有 E2E；根据结果只修复本设置页范围内的问题，并记录仍受环境限制的验证项。

**验收标准：**

- [x] `npm --prefix web test` 通过。
- [x] `npm --prefix web run build`、`lint`、`format:check` 通过。
- [x] `npm --prefix web run test:e2e` 可运行；若受本机 `agent-browser`/Qt 环境限制，记录具体原因和替代验证。
- [x] 不改变 Qt/C++、AgentBridge 契约和数据/配置管理行为。

**验证方式：** 执行上述完整命令并做一次浏览器运行检查；结束前查看 `git diff` 和 `git status`，确认仅有计划/spec/前端设置相关文件。

**依赖：** Task 8。

**可能涉及文件：** 设置页涉及的全部前端源文件、测试文件、`SPEC-settings-ui.md`、`tasks/plan.md`、`tasks/todo.md`。

**预计范围：** Medium（验证/修复范围按失败项控制）。

## 并行建议

Task 4、Task 5、Task 6、Task 7 在 Task 3 完成并冻结共享设置行/状态模型后可以并行；Task 2 与 Task 3 需要顺序完成，Task 8/9 必须最后执行。

## 已确认决策

- [x] 设置页采用外层 Sidebar + 内部左侧导航 + 右侧详情面板。
- [x] 四组默认全部展开且不可折叠；搜索框固定在内部导航顶部并实时过滤。
- [x] 用户界面 USER INTERFACE 中的主页、侧栏、对话页合并到外观详情页，作为内容分区展示，不作为子导航。
- [x] 组合技作为单一设置页面，五个内置预设在页面内容区展示，不作为子导航。
- [x] 控件修改即时显示 mock 状态，不需要保存；选中项同步到 `/settings/:entry`。
- [x] 默认条目为用户界面 USER INTERFACE → 常规；软件显示区域最小宽度为 1000px。
- [x] 本阶段不连接真实会话、配置、bridge 或持久化。

## Phase 4：运行时存储规范

### Task 10：分离 UI 与 Pi 的配置、数据目录

**描述：** 将 UI 配置、UI 数据、Pi 配置和 Pi 数据分离到四个固定目录；UI 文件统一使用 JSONC，Pi 文件继续使用 Pi 原生格式，并为旧版共享目录提供可重试、非破坏性的迁移。

**验收标准：**

- [x] UI 配置：`~/.config/kiss_worker_beta/ui`；UI 数据：`~/.local/share/kiss_worker_beta/ui`。
- [x] Pi 配置：`~/.config/kiss_worker_beta/pi`；Pi 数据：`~/.local/share/kiss_worker_beta/pi`。
- [x] UI 会话索引使用 `ui/tasks.jsonc`，支持注释和尾逗号，并采用原子写入。
- [x] sidecar 的 `HOME`/`PI_CODING_AGENT_DIR` 指向 Pi 配置目录，Pi SDK `SessionManager` 指向 Pi 数据目录。
- [x] 旧配置、Pi Session 和 `tasks.json` 只复制到新目录；源文件保留，转换前生成 `tasks.json.bak`，不覆盖已有目标文件。

**验证方式：** 运行 `ctest --test-dir qt/build --output-on-failure`，并检查存储路径、JSONC 解析/写入和迁移回归测试。

**依赖：** Phase 1 Foundation；与设置页 mock 内容保持边界分离。

### Task 11：从会话索引推导新建会话默认文件夹

**描述：** 不新增 `folder.jsonc`，由 `ui/tasks.jsonc` 的会话创建顺序推导默认文件夹；跳过不存在的历史路径，无有效历史时使用 `~/Documents/KissWorker`。界面继续显示“选择文件夹”，但默认路径作为实际目录提交。

**验收标准：**

- [x] 只有创建新会话时更新索引首位；打开会话、发送消息不更新最近文件夹。
- [x] Qt bridge 遍历会话索引并跳过失效 `folderPath`。
- [x] 没有有效历史时回退到 `~/Documents/KissWorker`。
- [x] `tasks.jsonc` 保留 `version` 和严格字段校验，为未来迁移链预留入口。
- [x] schema 未知、校验失败或迁移失败时不覆盖原文件。

**验证方式：** 运行 Qt `agent_bridge_test`、前端 App/HomeView/QWebChannel 测试，并确认默认目录不会出现在 UI 文案中。

**依赖：** Task 10；不新增文件夹索引持久化格式。

### Task 12：连接真实 Pi 运行时

**描述：** 正常桌面 UI 必须连接系统 Pi SDK sidecar，不能显示 fake response。Qt 启动时使用 PATH 中的系统 `pi`；`KISS_WORKER_PI_PROGRAM` 可显式覆盖。fake sidecar 和 fake bridge 仅保留在自动化测试边界。

**验收标准：**

- [x] 正常 UI 不创建或注入 fake bridge，聊天请求通过 Qt `QWebChannel` 进入真实 Pi SDK sidecar。
- [x] 未设置 `KISS_WORKER_PI_PROGRAM` 时自动发现 PATH 中的真实 Pi。
- [x] 找不到真实 Pi 时宿主明确失败，不回退到 fake response。
- [x] 真实 Pi SDK `AgentSession` 握手成功，Pi 原生历史仍由私有 Session 目录管理。
- [x] fake sidecar 仅用于 Qt 测试，fake bridge 仅用于前端/E2E 测试。

**验证方式：** 使用真实 Pi SDK 在临时私有目录完成无模型 AgentSession 握手，并运行前端构建、前端测试和 Qt CTest。

**依赖：** Phase 2 Real Runtime UI；不把测试替身引入生产启动路径。

## Phase 5：会话管理交互

### Task 13：统一右键菜单与会话删除

**描述：** 为侧栏会话接入统一的自定义右键菜单组件；删除动作在同一个菜单根节点内切换为确认态，并同步删除 Kiss Worker 会话索引与对应的 Pi 原生历史。

**验收标准：**

- [x] 右键会话不显示浏览器原生菜单，而显示可复用的应用内 `ContextMenu`。
- [x] 菜单首版提供“删除会话”；点击后在同一个组件/根节点内显示确认态，支持取消、Escape 和点击外部关闭。
- [x] 只有显式确认才执行删除；UI 索引原子更新，精确匹配的 Pi Session `.jsonl` 移入系统废纸篓，非目标或格式异常文件不受影响。
- [x] 删除当前会话后优先打开侧栏下一条，没有下一条则打开上一条；没有剩余会话时回到新建会话主页；删除非当前会话不改变当前路由。
- [x] 删除失败时保留确认菜单并显示错误，不伪造删除成功状态。

**验证方式：** 运行 Sidebar/App/QWebChannel 前端测试、Qt `agent_bridge_test`，再执行前端全量测试、构建、lint、格式检查和 Qt CTest。

**依赖：** Task 10、Task 12；复用现有 `AgentBridge` 和 Pi Session 目录规范。

**涉及文件：** `web/src/ui/components/ContextMenu.tsx`、`web/src/ui/features/shell/Sidebar.tsx`、`web/src/ui/app/App.tsx`、`web/src/bridge/*`、`qt/src/AgentBridge.*`、对应测试和数据/开发文档。

### Task 14：收敛全局右键菜单边界

**描述：** 统一应用内右键事件边界；只有注册了应用操作的有效控件显示 `ContextMenu`，其他区域包括输入框和对话内容暂时静默，不显示浏览器原生菜单。

**验收标准：**

- [x] 应用根层统一抑制未绑定区域的原生 `contextmenu`，空白区域、输入框和文本区域不弹出任何菜单。
- [x] 右键当前或非当前会话只打开会话菜单，不导航、不改变当前高亮；操作目标仍是被右键的会话。
- [x] `ContextMenu` 根据自身尺寸和视口边缘自动调整位置，菜单态和确认态均不被窗口裁切。
- [x] 后续新增右键操作只需注册到同一菜单组件，不引入第二套菜单样式。

**验证方式：** 运行 Sidebar/App 右键交互测试、前端全量测试、构建、lint、格式检查和浏览器 E2E。

**依赖：** Task 13；继续保持右键操作显式注册、默认静默的安全边界。

### Task 15：对话页回显当前文件夹

**描述：** 对话页的后续消息输入框应回显当前会话对应的项目文件夹；新建会话页面仍保留默认目录但继续显示“选择文件夹”。

**验收标准：**

- [x] 打开或切换已有会话后，输入框显示该会话的当前文件夹名。
- [x] 对话页仍使用当前会话目录发送后续消息，不因显示修复改变目录数据。
- [x] 新建会话默认目录的既有“显示为选择文件夹”交互不回归。

**验证方式：** 运行 ConversationView、实时对话、TaskComposer 测试，以及前端全量构建和测试。

**依赖：** Task 11、Task 12；复用现有 `TaskComposer` 的目录状态模型。

---

## Phase 6：响应式窗口与极小布局

详细规格见 [SPEC-responsive-window-layout.md](/Users/ckrvxr/MyWorkSpace/kiss_worker/SPEC-responsive-window-layout.md)。本阶段不改变真实 Pi、会话数据、bridge 契约或大窗口业务行为。

### Task 16：调整窗口最小尺寸契约

**描述：** 将 Qt 原生窗口和 Web 根容器的最小尺寸统一为 `400 × 400px`，保证窗口可以进入后续两级窄屏布局但不能继续缩小。

**验收标准：**

- [x] Qt 窗口最小宽度和高度均为 400px。
- [x] Web 根容器不再强制 1000px 最小宽度。
- [x] `≥600px` 下的现有完整侧栏布局保持不变。

**验证方式：** Qt 构建、Qt CTest；浏览器检查 `1000×800` 和 `1440×900`。

**依赖：** 无。

**预计范围：** Small（2–3 个文件）。

### Task 17：实现图标侧栏和顶栏模式

**描述：** 建立宽度驱动的侧栏模式：`500–599px` 强制图标侧栏，`400–499px` 将现有入口重排为无收起按钮的固定顶栏；保留所有入口、ARIA 标签和会话横向滚动。

**验收标准：**

- [x] 500–599px 不显示文字侧栏，也不能手动展开。
- [x] 400–499px 不显示收起按钮，所有导航和会话图标均可操作。
- [x] 调整窗口回到宽屏时不自动展开用户当前已收起的侧栏。

**验证方式：** Sidebar/App 组件测试；浏览器 computed style、无障碍快照和 `599×600`/`499×600` 截图。

**依赖：** Task 16。

**预计范围：** Medium（3–5 个文件）。

### Task 18：适配主页、对话页和共享 composer

**描述：** 在不改变正文语义的前提下，缩小窄屏间距，弱化装饰背景，保证消息区独立滚动、composer 底部可见、工具栏可换行且无横向滚动。

**验收标准：**

- [x] Home/Conversation 在 400×400px 下无横向溢出或正文裁切。
- [x] 对话消息区可纵向滚动，composer 发送按钮始终可见。
- [x] 文件夹、上下文、能力和发送控件在窄屏下可操作。

**验证方式：** Home/Conversation/TaskComposer 测试；`499×600` 和 `400×400` 截图。

**依赖：** Task 17。

**预计范围：** Medium（3–5 个文件）。

### Task 19：适配设置页窄屏布局

**描述：** 将设置页在 599px 以下重排为设置导航在上、详情在下；设置导航横向滚动，详情单列并独立纵向滚动，控件和长文案允许换行。

**验收标准：**

- [x] 400–599px 下设置导航不挤压详情，当前条目仍清晰可见。
- [x] 设置详情和控件不被裁切，长标签可换行。
- [x] 设置页核心交互和无障碍名称不回归。

**验证方式：** SettingsView 测试；`499×600` 和 `400×400` 截图、无横向溢出检查。

**依赖：** Task 17。

**预计范围：** Medium（2–4 个文件）。

### Task 20：截图验收与完整回归

**描述：** 固化多视口浏览器验证，覆盖正常大布局、图标侧栏、顶栏、主页、对话页和设置页，并执行完整质量门禁。

**验收标准：**

- [x] 截图覆盖 1440×900、1000×800、599×600、499×600、400×400。
- [x] 浏览器无 console error、无横向溢出，核心入口可操作。
- [x] 前端测试、构建、Lint、格式检查、E2E 和 Qt CTest 通过。

**验证方式：** `npm --prefix web test`、`build`、`lint`、`format:check`、`test:e2e`，以及 Qt CTest 和截图检查。

**依赖：** Task 18、Task 19。

**预计范围：** Medium（测试/验证范围按结果控制）。

## Phase 6 Checkpoint：响应式布局完成

- [x] Qt 窗口最小尺寸为 400×400px。
- [x] 大窗口布局保持不变；两级窄屏模式符合已确认断点。
- [x] Home、Conversation、Settings 均通过截图验收。

## Phase 7：真实 Pi 模型接入与选择

- [x] 21. Pi SDK 控制进程：实现隔离 Node JSONL helper，动态返回 Pi 供应商/可用模型。
- [x] 22. Native bridge：接入 API Key、OAuth 登录、登出、检查和安全错误回传。
- [x] 23. 设置页：替换 `oauth-api` mock，完成真实供应商状态、认证操作和模型刷新。
- [x] 24. Composer：在文件夹选择右侧显示模型按钮；reasoning 模型显示思考强度按钮。
- [x] 25. 会话：新会话启动和当前会话切换均调用 Pi `set_model`/`set_thinking_level`。
- [x] 26. 测试：前端契约/UI、Qt 控制边界、Pi SDK 临时目录实测和安全检查。
- [x] 27. 文档与质量门禁：README/docs、构建、测试、Lint、格式、E2E/浏览器检查。

**验收：** 供应商清单来自 Pi 当前运行时；设置页的 Key/OAuth 操作改变 Pi 私有凭据；模型选择改变真实 Pi SDK 会话；无凭据时无假成功状态。

## Phase 9：对话流处理加固

- [x] 为实时 AgentEvent 增加 `turnId`、`messageId`、`eventId`，并用纯 reducer 按身份归并文本、思考、工具和结束事件。
- [x] sidecar 为每个 prompt/assistant segment 生成身份，处理 `agent_settled`、abort 后迟到事件和 prompt 异常。
- [x] Qt 透传实时事件身份、使用唯一 prompt 命令 ID，并拒绝不属于当前 session/turn 的事件。
- [x] ConversationView 移除按最后 assistant 猜测归属的逻辑，补齐乱序、重复和多 assistant segment 回归测试。

**验证：** `npm --prefix web test`、build、lint、format:check，以及 Qt build/CTest。

## Phase 8：模型接入配置首版

- [x] 内置和自定义供应商均支持打开页面/切换供应商时自动刷新模型目录。
- [x] 支持 API 格式 `Anthropic Messages`、`Chat Completions`、`Responses`，并允许单独配置模型列表地址和认证请求头名称。
- [x] 支持模型手动添加/编辑、别称、上下文窗口、最大输出 Token、输入类型和思考强度配置。
- [x] 支持供应商/模型启用关闭；远端消失模型保留为不可用，自定义供应商可确认删除。
- [x] 通过 Pi SDK native provider 处理自定义供应商认证和实际请求，API Key 不进入 Web UI 持久化。

---

# Node Core Architecture 实施任务

依据：[SPEC-node-core-architecture.md](../SPEC-node-core-architecture.md) 与 [Implementation Plan](plan.md#implementation-plan-node-core-architecture)。当前版本直接 breaking change，不保留旧协议或数据迁移。

## Phase 10：Headless walking skeleton

### Task 28：收敛根 npm workspace 和依赖边界

- [x] 根 `package.json` 统一 `web`、`packages/*`、`server` workspace 以及 build/test/lint/format 脚本。
- [x] 现有 Web 依赖和已批准的新依赖使用 exact version，产生唯一根 lockfile；首次安装禁用 scripts 并审查需要 install script 的包。
- [x] Node `<24` 明确拒绝，旧 `web/package-lock.json` 移入回收站。

**验证：** `npm install --ignore-scripts`、`npm run build --workspace @kiss-worker/web`、`npm test --workspace @kiss-worker/web`，并检查根 lockfile 中的 install scripts。

### Task 29：建立共享 protocol 包

- [x] 先写失败测试，再实现 branded ID、`HealthResponse`、`AppSnapshot`、`ErrorEnvelope`、`ServerEvent` 的 TypeBox schema 和静态类型。
- [x] 未知 variant、多余字段、非法 sequence/revision 在边界被拒绝。

**验证：** `npm test --workspace @kiss-worker/protocol` 与 `npm run build --workspace @kiss-worker/protocol`。

### Task 30：可注入 Node Core 与 health endpoint

- [x] 先写 Fastify `inject()` 失败测试，再实现 app factory、request ID、JSON 错误包络和 `/health`。
- [x] 默认启动仅绑定 loopback，输出一条不含 secret 的结构化 ready 记录，支持有界优雅关闭。

**验证：** server 聚焦测试、build，以及随机 loopback 端口进程验证。

### Task 31：一次性 bootstrap 认证和安全边界

- [x] 先写滥用用例：无 token、重放 token、错 Host/Origin、过大 body 和失败过多必须拒绝。
- [x] 实现高熵单次 bootstrap token、短时效、常量时间比较、HttpOnly/SameSite=Strict cookie、Host/Origin 校验和有界失败限流。
- [x] token/cookie/prompt/secret 不进入日志和错误响应；安全 headers 有自动化断言。

**验证：** auth 聚焦测试、server 全测试、`npm audit --omit=dev`。

### Task 32：SQLite 存储基础

- [x] 使用临时目录先写失败集成测试，再实现 schema version、foreign keys、prepared statements、短事务和有界关闭。
- [x] 建立 task/session index、settings、command receipts 的最小表；唯一约束表达幂等性，不存 secret 或 Pi 消息正文。

**验证：** SQLite integration tests，包括重启、回滚、唯一冲突和 secret 扫描。

### Task 33：初始应用快照与 Web 静态资源

- [x] 实现 application snapshot service 与受保护 `/api/snapshot`，每次启动生成 `serverInstanceId`。
- [x] 生产模式由 Node 提供已构建 Web；Headless 浏览器登入后可读取空快照。

**验证：** transport integration test 与真实浏览器 network/console 检查。

## Phase 11：真实 Pi 会话

### Task 34：Pi 公开 SDK adapter 与 SessionRegistry

- [x] 先用可控 fake 验证每会话独立 runtime、同会话串行队列、替换 session 后重绑订阅和 dispose。
- [x] 仅使用 Pi `0.84.3` 公开 exports 实现真实 adapter，不动态深层导入，不启动 Pi 子进程。

**验证：** fake unit tests 和隔离 Pi 目录的真实 SDK session open/dispose integration test。

### Task 35：会话查询、prompt、stream 和 abort

- [x] 增加分页会话/历史查询和幂等命令路由；prompt 自动排队，abort 只影响目标 session。
- [x] Pi 事件投影保留 `turnId/messageId/toolCallId/eventId`，未知 Pi 事件 fail closed 或忽略时有诊断事件。

**验证：** application/transport/Pi 集成测试，普通浏览器完成真实对话。

### Task 36：官方 Web network client 切片

- [x] 先为 snapshot 初始化、事件缓冲、sequence 去重/缺口和重连写 client 测试。
- [x] 用 HTTP/WS adapter 替代会话主路径的 `AgentBridge`，保持 UI component 依赖可注入客户端。

**验证：** Web unit/component tests、build 和真实浏览器 E2E。

## Phase 12：完整业务与多客户端一致性

### Task 37：迁移模型、凭据和设置能力

- [x] 将 provider/model/auth/catalog/settings 迁入 Node application services 和协议，Web 不再通过 Qt 执行业务。
- [x] 凭据只由 Pi credential store 管理，SQLite/响应/日志仅保存无 secret 状态。

**验证：** provider fake tests、真实 Pi 无凭据测试、Web settings/component tests。

### Task 38：命令收据与多客户端恢复

- [x] 实现 payload hash、in-flight/completed/unknown receipt，重复 ID 同 payload 返回已有结果，不同 payload 明确冲突。
- [x] 验证两客户端可见同一状态，断线、缺口、Node 重启均通过重拉快照恢复。

**验证：** 多连接 transport integration 和双浏览器 E2E。

## Phase 13：Qt 薄宿主与破坏式切换

### Task 39：Qt Node 生命周期与 nativeShell

- [x] Qt 启动 Node Core、解析 ready 记录、加载同源 Web，QWebChannel 只注册 `nativeShell`。
- [x] 关窗口只隐藏，托盘可恢复；明确退出优雅停止 Node，崩溃显示错误不回退 mock。

**验证：** Qt lifecycle/CTest 和 Qt WebView 业务 E2E。

### Task 40：功能对等门禁与旧链路移除

- [x] 对照能力矩阵补齐遗漏，普通浏览器和 Qt WebView 都通过真实 Pi E2E。
- [x] 将 C++ `AgentBridge`/`PiControlProcess`、JSONL sidecar、Web QWebChannel 业务 adapter 和专用 fixture 移入系统回收站，生产仅剩新路径。
- [x] 更新 README、Taskfile 和决策文档，根 JS 门禁、Qt build/CTest、浏览器/Qt E2E 全绿。

**验证：** 执行 SPEC 的全部 Commands 和 Success Criteria；安全扫描确认无 secret、无未认证非 loopback、无旧业务路径。
