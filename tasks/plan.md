# Implementation Plans

当前阶段所有既定实施方案（对话流处理加固、真实 Pi 模型接入、设置中心重构与 Node-core 架构迁移）已全部实施并验证完成。后续新特性的实施方案将在此持续更新。

## 设置页面规划

### 已确认的信息架构

- 用户界面：常规、行为、外观、托盘
- 模型：模型接入、反向代理
- 能力：上下文管理、连招、工具、技能、命令、分析
- 环境：存储、环境完整性、迁移与修复、调试、反馈

### Task 1：设置页「常规」

**状态：** 已实现并验证。

**目标：** 提供应用语言、冷启动窗口状态、冷启动默认入口和应用更新相关的基础设置。页面保持轻量，不承载视觉样式、引导提示、AI 能力或敏感凭据配置。

**功能范围：**

1. **语言**
   - 支持跟随系统、简体中文和 English。
   - 语言切换后立即生效，不要求重启应用。
   - 语言偏好需要持久化，冷启动后恢复。

2. **启动时窗口形态**
   - **恢复上次窗口状态**：冷启动时恢复上次关闭时的窗口大小、位置和窗口状态。
   - **使用默认窗口状态**：冷启动时使用固定的默认窗口尺寸并居中显示，不默认全屏或最大化。
   - 该设置只在冷启动时生效；从后台恢复或普通窗口切换不触发。

3. **启动时默认会话**
   - **新会话**：冷启动后进入 Home 页面。
   - **最近一次会话**：冷启动后尝试恢复最近一次可用会话。
   - 没有历史会话、历史会话无法恢复或恢复失败时，自动回到 Home。
   - 不因选择“新会话”而预先创建空会话记录。

4. **应用更新**
   - 展示当前应用版本。
   - 支持用户手动检查更新。
   - 有新版本时展示版本信息和更新内容。
   - 通过更新提示让用户自行选择是否下载和安装。
   - 不提供“自动更新”设置，不静默下载、安装或重启应用。

**已完成的实现工作：**

- 已定义常规页设置值、默认值和持久化规则。
- 已将语言设置接入现有 i18n 状态和应用设置存储。
- 已接入 Qt 宿主窗口状态读取、保存和冷启动应用时机。
- 已将默认会话选择接入启动路由，并在最近会话不可恢复时回退 Home。
- 已完成应用更新入口、当前版本展示和手动检查边界；发布服务接入前不假设下载/安装实现。
- 已补充设置页交互、持久化、冷启动路由和 Qt 宿主契约测试。

**验收标准：**

- 用户能分别选择语言、窗口形态和默认会话入口，选项含义清晰且互不重复。
- 窗口形态和默认会话设置仅影响冷启动。
- 选择最近一次会话但无法恢复时稳定回到 Home。
- 更新功能只提示并交由用户决定，不包含自动更新行为。
- 设置值在重启后保持，且不保存 API Key、OAuth 或其他敏感凭据。

**明确不包含：**

- 引导提示（归入外观）。
- 主题、动效、密度等视觉设置（归入外观）。
- 默认工作目录和具体操作确认策略（不属于本页当前范围）。
- 自动更新开关或静默更新。
- 不包含发布服务接入前的真实下载、安装和重启流程。

**依赖与风险：**

- 窗口状态恢复依赖桌面宿主能力，不能只依靠 Web UI 完成。
- 默认会话恢复依赖会话索引和启动路由的可用性，必须保留 Home 回退路径。
- 应用更新依赖后续发布、版本检查和安装机制；在这些基础能力确定前，只冻结用户体验和边界，不假设具体更新服务。

## 环境完整性实施计划

规格：[SPEC-environment-integrity.md](../SPEC-environment-integrity.md)

### 实施顺序

1. **协议与检查服务**：增加环境检查响应 schema/type，实现固定命令、Node.js 版本解析、超时和稳定错误原因，并用可注入执行器覆盖服务行为。
2. **HTTP 与 Web client**：增加认证的 `GET /api/environment/integrity`，在 NetworkAgentClient 和 AgentBridge contract 中暴露查询能力。
3. **设置页垂直切片**：将 `integrity` 从演示型设置控件改为专用面板，接入自动检查、重新检查、加载/请求错误和中英文文案。
4. **验证与复核**：运行协议、服务、Web focused tests，再运行 workspace tests、build、lint 和 format check；最后检查安全边界、未授权文件变化和文档状态。

### 风险与应对

| 风险                                    | 影响                             | 应对                                                                               |
| --------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| `PATH` 中的命令与启动 Node 的命令不一致 | 检查结果和实际运行环境可能不一致 | Node Core 使用其自身继承的 `PATH`，不读取 Web 或 Qt 提供的命令路径                 |
| 工具版本输出格式变化                    | 可用项被误判为失效               | 只有 Node.js 解析主版本；其他工具只判断退出码                                      |
| 命令长时间不退出                        | 页面一直加载                     | 每项独立超时，超时转换为失效结果                                                   |
| 本机命令输出包含敏感信息                | 信息泄露                         | 服务端只返回稳定错误分类，不返回完整 stdout/stderr                                 |
| 设置页旧 demo 控件残留                  | 结果被当作可持久化设置           | 移除 `integrity-status` 和 `integrity-check` 演示控件，改由专用 panel 管理临时状态 |

### 提交策略

按项目规则，本次只创建开发分支和工作区改动，不执行 commit 或 push；每个实现切片以测试通过作为保存点，最终由用户审核后决定是否提交。

## QQ 风格聊天时间节点

### 目标

在消息流中按真实消息时间戳插入时间分隔节点：同日连续聊天不显示时间，静默超过 30 分钟后显示时间，跨天或跨年显示更完整的日期与时间。

### 实施顺序

1. **协议与数据来源**：为历史消息与实时消息补充可选 `createdAt` 时间戳；没有时间戳的旧消息不显示时间节点。
2. **时间分段逻辑**：实现 30 分钟阈值、跨天/跨年判断和本地时区下的中英文格式化。
3. **消息流展示**：将时间节点作为消息流元素插入到新时间段第一条消息之前，不放入消息气泡内部。
4. **验证**：覆盖缺失时间戳、30 分钟边界、跨天、跨年、历史消息和实时消息，并运行完整工作区检查。

### 约束

- 时间取自消息自身的 `createdAt`；实时消息由客户端在发送/接收时记录。
- 使用设备本地时区和当前界面语言。
- 不新增独立时区设置，不为缺失时间戳的消息猜测时间。

## 技能管理实施计划

规格：[SPEC-skill-management.md](../SPEC-skill-management.md)
能力图：[CAPABILITY-MAP-skill-management.md](../CAPABILITY-MAP-skill-management.md)
状态：已实施，待用户验收。

### Overview

在设置「能力 → 技能」中接入两组真实技能目录：`~/.agents/skills`（用户技能）和 `~/.pi/agent/skills`（应用技能）。Node Core 负责扫描、持久化偏好和协调 Pi session reload；Web 只消费协议；Qt 只提供两个固定根目录的打开能力。

### Architecture Decisions

1. 保留 Kiss Worker 当前私有 Pi `agentDir`，不把模型、凭据和 Session 迁移到 `~/.pi/agent`；Pi loader 通过显式额外技能路径读取 `~/.agents/skills` 和 `~/.pi/agent/skills`。
2. 技能目录清单、启用偏好和运行时切换由 Node Core 统一管理；Web 不直接读取文件系统，Qt 不承载技能业务逻辑。
3. 启用偏好复用现有 SQLite `settings` 存储边界，以技能规范化身份为 key；没有历史偏好的技能默认启用，不新增迁移链。
4. 运行时使用 Pi 的 `skillsOverride` 过滤禁用技能，并使用 `AgentSession.reload()` 重建资源和 system prompt。活动 turn 不打断；idle 立即刷新，streaming 在 settle 后刷新。
5. 目录打开采用两个无参数 nativeShell 能力，Qt 内部只解析固定路径，不接受 Web 任意路径。
6. 同名技能先按“用户技能覆盖应用技能”固定下来，目录清单仍分组展示；协议和 Pi 集成测试锁定该优先级。

### Dependency Graph

```text
protocol + preference storage
        ↓
skill catalog query
        ↓
Pi loader filtering/reload ← set-enabled command/event
        ↓
Web client contract → settings panel
        ↓
Qt fixed-directory actions → desktop integration
```

### Task List

#### Phase 1: Foundation

##### Task 1: Define skill protocol and preference storage

**Description：**增加技能 scope、清单、命令和事件的共享 schema/type；为现有 SQLite settings 边界增加技能偏好的类型化读写，不改变技能文件。

**Acceptance criteria：**

- [x] 合法的 user/application scope、skill descriptor、catalog、set-enabled command 和 updated event 可通过 schema 校验。
- [x] 非法 scope、空名称、超长描述、未知字段和非法 enabled 值被拒绝。
- [x] 偏好没有记录时返回 enabled；单技能状态可写入并在数据库重开后恢复。

**Verification：**`npm --prefix packages/protocol test`；`npm --prefix server test -- database.test.ts`。

**Dependencies：** None。

**Files likely touched：**

- `packages/protocol/src/index.ts`
- `packages/protocol/tests/protocol.test.ts`
- `server/src/storage/database.ts`
- `server/tests/database.test.ts`

**Estimated scope：** Medium。

##### Task 2: Implement skill catalog and query endpoint

**Description：**实现两个固定根目录的解析、规范化、分组和稳定排序，并接入认证的 `GET /api/skills`；测试使用注入的临时目录，不触碰真实用户目录。

**Acceptance criteria：**

- [x] 响应始终包含 user/application 两组，根目录不存在时返回空组。
- [x] 只返回 Pi 规则认可的有效技能；名称冲突的优先级稳定且用户技能优先。
- [x] 查询、路径越界和解析错误使用统一 API 错误语义，不泄漏堆栈。

**Verification：**`npm --prefix server test -- skill-catalog-service.test.ts skills-route.test.ts`；`npm --prefix server run build`。

**Dependencies：** Task 1。

**Files likely touched：**

- `server/src/application/skill-catalog-service.ts`
- `server/src/app.ts`
- `server/src/main.ts`
- `server/tests/skill-catalog-service.test.ts`
- `server/tests/app.test.ts`

**Estimated scope：** Medium。

#### Checkpoint: Foundation

- [x] Task 1–2 focused tests pass。
- [x] 协议和目录清单可以在不启动 Web UI 的情况下独立验证。
- [x] 已复核两个根目录、同名优先级和空目录行为。

#### Phase 2: Runtime and command path

##### Task 3: Add Pi skill filtering and deferred session reload

**Description：**将两个额外技能路径接入 `DefaultResourceLoader`，用当前偏好过滤技能；为活动 session 增加 idle 立即 reload、streaming settle 后 reload 的协调逻辑。

**Acceptance criteria：**

- [x] 禁用技能不进入 system prompt，也不能通过 `/skill:name` 展开；文件仍保留。
- [x] 新建 session 和 reload 都使用当前偏好，当前 session 无需重建。
- [x] streaming 中的切换不取消工具/模型调用，下一轮调用使用新集合。

**Verification：**`npm --prefix server test -- pi-tool-settings.test.ts session-registry.test.ts`；使用 Pi SDK 临时目录验证真实 loader 过滤。

**Dependencies：** Task 1–2。

**Files likely touched：**

- `server/src/pi/pi-sdk-adapter.ts`
- `server/src/pi/pi-sdk-adapter.ts`
- `server/src/application/session-service.ts`
- `server/tests/pi-tool-settings.test.ts`

**Estimated scope：** Medium。

##### Task 4: Wire set-enabled command and skills.updated event

**Description：**将技能偏好更新接入命令服务、认证 HTTP transport 和事件广播；保证命令幂等、未知 skillId 拒绝、运行时刷新失败不报告成功。

**Acceptance criteria：**

- [x] 合法切换持久化成功后刷新所有受影响活动 session，并广播更新后的清单/描述。
- [x] 重复提交相同状态不会产生额外效果；未知身份和越界身份返回验证错误。
- [x] Pi reload 失败时错误包络一致，偏好与运行时不悄悄分叉。

**Verification：**`npm --prefix server test -- command-service.test.ts app.test.ts`；覆盖重复命令、失败回滚和事件 fixture。

**Dependencies：** Task 3。

**Files likely touched：**

- `server/src/application/skill-catalog-service.ts`
- `server/src/application/command-service.ts`
- `server/src/app.ts`
- `server/src/main.ts`
- `server/tests/command-service.test.ts`

**Estimated scope：** Medium。

#### Checkpoint: Runtime

- [x] Task 3–4 focused tests pass。
- [x] 端到端 backend path 已覆盖：查询 → 切换 → 事件 → Pi 下一轮调用。
- [x] 已确认当前 turn 通过队列不被中断，且禁用不会删除文件。

#### Phase 3: Web and desktop experience

##### Task 5: Add Web client skill adapter contract

**Description：**在 `AgentBridge`、NetworkAgentClient 和 E2E fake 中加入清单查询、启停命令、更新事件和两个目录动作的可注入契约。

**Acceptance criteria：**

- [x] NetworkAgentClient 能查询清单并发送 set-enabled command，复用现有认证/命令封装。
- [x] `skills.updated` 能替换客户端清单，不在客户端猜测其他技能状态。
- [x] E2E fake 可为 UI 测试提供固定目录和可控失败结果。

**Verification：**`npm --prefix web test -- network-agent-client.test.ts`；`npm --prefix web run lint`。

**Dependencies：** Task 4。

**Files likely touched：**

- `web/src/bridge/agent-contract.ts`
- `web/src/bridge/e2e-agent-bridge.ts`
- `web/src/client/network-client.ts`
- `web/tests/network-agent-client.test.ts`

**Estimated scope：** Small。

##### Task 6: Replace settings skill demo with management panel

**Description：**将设置页技能条目接入真实面板，展示两组技能、名称/描述/开关和两个根目录按钮；移除旧下拉框与演示按钮。

**Acceptance criteria：**

- [x] 两组固定顺序展示，技能默认启用，切换反馈即时可见。
- [x] 页面除了每个技能开关外只有两个目录按钮；不展示独立加载状态。
- [x] 空目录、查询失败、切换失败和 nativeShell 不可用均有可访问反馈。

**Verification：**`npm --prefix web test -- skill-management.test.tsx settings-view.test.tsx`；键盘操作手动验证。

**Dependencies：** Task 5。

**Files likely touched：**

- `web/src/ui/features/settings/SkillManagementPanel.tsx`
- `web/src/ui/features/settings/SettingsView.tsx`
- `web/src/ui/features/settings/settings-data.ts`
- `web/tests/skill-management.test.tsx`

**Estimated scope：** Medium。

##### Task 7: Add localized copy and design-token styling

**Description：**补充中英文技能管理文案、按钮可访问名称、空/错误/反馈文案，并沿用设置页现有 design tokens 完成布局样式。

**Acceptance criteria：**

- [x] 中文和 English 均覆盖组标题、开关状态、目录按钮、空状态和错误反馈。
- [x] 视觉层级与现有设置页一致，焦点样式、键盘操作和窄内容区域可用。
- [x] 不通过 innerHTML 渲染技能名称或描述。

**Verification：**`npm --prefix web test -- i18n.test.ts global-styles.test.ts`；`npm --prefix web run format:check`。

**Dependencies：** Task 6。

**Files likely touched：**

- `web/src/i18n/locales/zh-CN.json`
- `web/src/i18n/locales/en-US.json`
- `web/src/ui/styles/global.css`
- `web/tests/global-styles.test.ts`

**Estimated scope：** Small。

##### Task 8: Implement fixed Qt directory actions

**Description：**为 Qt nativeShell 增加两个无参数目录操作，使用 `QDir::homePath()` 解析固定目录并调用系统文件管理器；不接受 Web 任意路径。

**Acceptance criteria：**

- [x] 两个操作分别打开 `~/.agents/skills` 和 `~/.pi/agent/skills` 根目录。
- [x] 目录不存在时按规格创建后打开；创建/打开失败返回失败结果。
- [x] 单元测试证明不存在任意路径参数；固定路径和失败结果由实现保证。

**Verification：**`cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`。

**Dependencies：** Task 5。

**Files likely touched：**

- `qt/src/NativeShell.h`
- `qt/src/NativeShell.cpp`
- `qt/tests/native_shell_test.cpp`
- `web/src/client/network-client.ts`

**Estimated scope：** Medium。

#### Checkpoint: User experience

- [x] Task 5–8 focused tests pass。
- [x] Qt WebView 中可切换技能、观察即时反馈并打开两个根目录。
- [x] 普通浏览器缺少 nativeShell 时不执行本地路径操作。

#### Phase 4: Integration and handoff

##### Task 9: Run full regression and reconcile documentation

**Description：**完成跨层回归、规格核对和旧设置演示文案清理；只修复本功能引入的问题，不改动工作区已有无关变更。

**Acceptance criteria：**

- [x] `SPEC-settings-ui.md` 不再把真实技能管理描述为未实现 demo，并链接本规格。
- [x] Node、protocol、Web、Qt focused tests 和完整测试/build/format 均通过；lint 仍有一个预存 app.test 类型错误和格式检查的预存 AGENTS.md 问题。
- [x] 已检查 git diff；未执行 commit/push。

**Verification：**`npm test && npm run build && npm run lint && npm run format:check && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`。

**Dependencies：** Task 1–8。

**Files likely touched：**

- `SPEC-settings-ui.md`
- `SPEC-skill-management.md`
- `tasks/plan.md`
- `tasks/todo.md`

**Estimated scope：** Small。

#### Checkpoint: Complete

- [x] 所有规格 success criteria 已逐项验收。
- [x] 已完成运行时边界和安全边界审核；DevTools MCP 未配置，浏览器运行时检查改由 Web 自动化测试覆盖。
- [x] 未执行 commit 或 push，等待用户明确授权。

### Risks and Mitigations

| Risk                                                                          | Impact | Mitigation                                                        |
| ----------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------- |
| 当前 Pi `agentDir` 是 Kiss Worker 私有目录，默认不会扫描 `~/.pi/agent/skills` | High   | 使用显式 `additionalSkillPaths`，并用 loader 集成测试验证真实清单 |
| `AgentSession.reload()` 与 streaming turn 竞争                                | High   | idle 立即执行，streaming 只排队到 settle 后；测试工具调用未被取消 |
| 两个目录出现同名技能                                                          | Medium | 固定用户技能优先，目录清单保留分组，协议测试锁定顺序              |
| 技能目录或 SKILL.md 是不可信本地内容                                          | High   | 根目录白名单、Pi 原生校验、文本编码渲染；不执行正文或任意路径     |
| nativeShell 在普通浏览器不可用                                                | Medium | 目录动作做成可选能力，失败时给可访问反馈，不降级为任意文件 API    |
| 现有设置页仍保留旧 demo 控件                                                  | Medium | Task 6 删除真实渲染路径，Task 9 同步清理规格和文案                |

### Open Questions

- 规格已按用户确认的 `~/.pi/agent/skills` 作为“应用技能”；实现前若要改为 Kiss Worker 私有技能目录，需要重新审核规格。
- 规格已固定同名优先级为用户技能优先；如要改为应用技能优先，必须先更新协议和运行时测试。
