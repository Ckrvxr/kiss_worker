# Implementation Plan: Complete Kiss Workbench

## Active change: Rename the application to Kiss

This change keeps version `0.1.0` and intentionally applies a breaking identity change without migrating old data. The product name becomes `Kiss`, the repository slug becomes `kiss`, workspace package scopes become `@kiss/*`, runtime identifiers use the `kiss`/`KISS` prefix, and all application-owned config/data roots use `kiss_beta`. Existing legacy data is left untouched and is not read by the new defaults.

Acceptance criteria:

- [x] No active product, package, runtime, UI, test, or documentation reference still uses the legacy product identity.
- [x] New defaults use `~/.config/kiss_beta` and `~/.local/share/kiss_beta`.
- [x] Package, Qt, environment, cookie, storage, MCP, PWA, and local UI identifiers consistently use the new identity.
- [x] Workspace build, tests, lint, formatting, and Qt CTest pass.
- [x] GitHub repository is renamed to `Ckrvxr/kiss`; no commit or push is performed.

状态：代码实现完成；自动化验证通过；真实 EasyTier 跨公网拓扑与正式 macOS 发布验收待完成
范围依据：[能力地图](../docs/capability-maps/CAPABILITY-MAP-workbench.md) 与 [总体规格](../docs/specs/SPEC-complete-workbench.md)

## Overview

已按垂直切片完成 Kiss 的现有缺口和已确认主线：设置页、共享状态边界、定时自然语言任务、系统交互、内部 MCP、反向代理、EasyTier 远程适配、macOS 后台宿主和移动 PWA 均已接入 Node Core/Web/Qt 边界。

## Current implementation status

| Area                               | Status                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------- |
| Settings, capabilities, statistics | 12 个设置入口和子栏已接入真实状态/动作；保存失败回滚；自动化测试和人工入口巡检通过             |
| Scheduled automation               | 一次性、间隔、每日、每周、命名触发、执行历史、重启恢复和默认跳过已实现                         |
| OS manager and internal MCP        | typed system operations、loopback MCP、内部 bearer token、Pi extension 注册已实现              |
| Model gateway                      | loopback OpenAI-compatible models/completions、流式/非流式和真实错误状态已实现                 |
| Remote/PWA                         | EasyTier 子进程适配、配对/撤销、多设备、HTTP/WS 认证、fragment QR、PWA shell 已实现            |
| macOS host                         | Qt Node 生命周期、窗口/托盘、登录项、后台启动接口已实现；CTest 通过                            |
| Remaining acceptance               | 当前环境无 `easytier-core`，因此双机跨公网、手机扫码和正式 bundle/launchctl 矩阵待真实环境验收 |

以下任务清单保留实现追踪和验收依据；`tasks/todo.md` 是当前待办的精简视图。

## Architecture Decisions

- Node Core 是唯一业务权威；Pi Agent 是唯一执行后端。
- 官方业务协议继续使用 HTTP JSON + WebSocket；状态以 snapshot/event sequence 同步。
- 设置、计划任务、设备和运行态使用 SQLite；API key/OAuth/MCP/设备 secret 不进入 SQLite 或 Web Storage。
- 远程连接通过 `easytier-core` 建立虚拟网络；Node 不直接开放裸公网端口。
- 内置 MCP 运行在 Node Core 的额外 loopback 端口，只供同一应用的 Pi Agent 使用。
- 单个项目/会话手动选择一个模型，会话内不做模型路由、子智能体或复杂 workflow。
- 当前版本号不变；根据项目规则不新增兼容迁移层。用户明确禁止本轮自动 commit/push，因此增量只保存工作区，不执行 Git 写操作。

## Dependency Graph

```text
protocol/storage foundation
        ├── settings completion ── macOS host settings
        ├── OS manager ─────────── internal MCP
        ├── scheduled automation ─ internal MCP
        ├── model gateway
        └── remote protocol ────── EasyTier runtime ── mobile PWA
                                             └───────── macOS background host
```

## Task List

### Phase 0: Baseline and contracts

#### Task 1: Establish a verified baseline and complete-gap inventory

**Description:** 运行现有 workspace、Qt 和格式检查，记录失败项；同时核对所有 UI 路由、设置入口、能力页、统计页和文档中标记为开发中/空状态/mock 的功能，形成后续任务的实际文件边界。

**Acceptance criteria:**

- [x] 基线命令、版本和失败原因被记录。
- [x] 当前缺口按 server、protocol、web、Qt 分类，不遗漏设置页每个入口和子栏。
- [x] 不修改业务代码。

**Verification:** `npm test`; `npm run lint`; `npm run format:check`; `cmake --build qt/build`; `ctest --test-dir qt/build --output-on-failure`。

**Baseline result (2026-09-01):** `npm test` passed (protocol 24, server 157, web 244); `npm run lint` passed; Qt configure/build passed; Qt CTest passed (2/2). `npm run format:check` reports only the newly created capability-map Markdown, which will be formatted before the implementation checkpoint. The inventory and remaining scope are recorded in `docs/capability-maps/CAPABILITY-MAP-workbench.md` and the module specs under `docs/specs/`.

**Dependencies:** None

**Files likely touched:** `tasks/plan.md`, `tasks/todo.md`

**Estimated scope:** Small

#### Task 2: Lock shared settings/runtime contract

**Description:** 为设置值、平台状态、应用更新、存储/迁移/反馈状态定义共享协议和服务端查询/事件边界，确保后续设置 UI 不再靠任意字符串和 mock feedback 连接业务。

**Acceptance criteria:**

- [x] 新增状态具有 TypeBox schema、明确错误语义和客户端类型。
- [x] 设置更新保持幂等，未知/无效值不会覆盖有效状态。
- [x] 现有 snapshot、settings command 和客户端测试保持通过。

**Verification:** focused protocol/server/client tests; `npm run build`; `npm run lint`。

**Dependencies:** Task 1

**Files likely touched:** `packages/protocol/src/index.ts`, `packages/protocol/tests/protocol.test.ts`, `server/src/application/settings-command-handler.ts`, `web/src/client/agent-contract.ts`, `web/src/client/network-client.ts`

**Estimated scope:** Medium

### Phase 1: Settings completion

#### Task 3: Complete general and appearance settings

**Description:** 将常规、主页、侧栏、对话页和主题相关控件接入真实运行时，包括语言、启动状态、欢迎语、密度、动效、侧栏宽度/搜索、消息自动滚动等；设置仍由 Node Core 权威保存。

**Acceptance criteria:**

- [x] 每个控件保存后在当前运行时生效，重启后恢复。
- [x] 不再出现通用 mock feedback；错误可见且保留旧值。
- [ ] 320/768/1024/1440px 的正式截图矩阵仍待发布验收；键盘路径已有组件覆盖。

**Verification:** settings state/view tests; browser screenshot/DOM/accessibility check; `npm --prefix web run build`。

**Dependencies:** Task 2

**Files likely touched:** `web/src/ui/features/settings/settings-data.ts`, `web/src/ui/features/settings/settings-state.ts`, `web/src/ui/features/settings/SettingsView.tsx`, `web/src/ui/styles/global.css`, `web/tests/settings-view.test.tsx`

**Estimated scope:** Medium

#### Task 4: Complete behavior and macOS tray settings

**Description:** 将行为和托盘入口接入实际 Node/Qt 状态；托盘显示、窗口隐藏/恢复、退出、后台任务状态和相关偏好不再是开发中占位。

**Acceptance criteria:**

- [x] 行为设置有真实运行时效果。
- [ ] 托盘设置、窗口关闭与退出语义已接入代码并通过 CTest；正式 macOS bundle/launchctl 仍待验收。
- [x] Web/Qt 边界仍不承载业务状态。

**Verification:** server application tests; Qt CTest; browser settings tests; `task test` checkpoint。

**Dependencies:** Task 2

**Files likely touched:** `server/src/application/settings-command-handler.ts`, `server/src/application/transport-ports.ts`, `qt/src/main.cpp`, `qt/src/NodeProcessManager.cpp`, `web/src/ui/features/settings/SettingsView.tsx`

**Estimated scope:** Medium

#### Task 5: Complete storage, migration/repair, debug and feedback settings

**Description:** 将环境设置从占位页变成真实状态和动作：显示应用/Pi/Session 存储位置与容量，执行完整性/迁移检查，提供可控日志级别和调试状态，以及本地可复制/导出的反馈诊断信息。

**Acceptance criteria:**

- [x] 存储和环境信息来自 Node Core，不伪造演示状态。
- [x] 迁移/修复遵守当前版本不自动迁移的规则，动作结果可解释。
- [x] 调试和反馈不泄露 secret、完整 prompt 或环境变量。

**Verification:** service/storage tests; settings component tests; security-focused tests; `npm run format:check`。

**Dependencies:** Task 2

**Files likely touched:** `server/src/application/environment-integrity-service.ts`, `server/src/storage/database.ts`, `server/src/transport/http-server.ts`, `web/src/ui/features/settings/EnvironmentIntegrityPanel.tsx`, `web/src/ui/features/settings/SettingsView.tsx`

**Estimated scope:** Large — split into storage/migration and debug/feedback increments during implementation

#### Task 6: Implement application update status and model reverse-proxy settings

**Description:** 将应用更新检查和反向代理入口接入实际 provider/status；更新页只做明确的手动检查，反向代理提供最小 OpenAI-compatible 本机 API，并使用当前 Pi 模型配置。

**Acceptance criteria:**

- [x] 更新检查显示真实 current/latest/unavailable 状态，不伪造成功，不自动安装。
- [x] 反向代理可配置、启停、健康检查，并处理模型/端口/流式错误。
- [x] 默认 loopback，凭据和完整 prompt 不进入日志。

**Verification:** model gateway unit/integration tests; settings view tests; HTTP contract tests。

**Dependencies:** Task 2

**Files likely touched:** `server/src/application/transport-ports.ts`, `server/src/transport/http-server.ts`, `web/src/ui/features/settings/AppUpdatePanel.tsx`, `web/src/ui/features/settings/SettingsView.tsx`, `server/tests/app.test.ts`

**Estimated scope:** Large — implement update status and gateway as separate increments

### Checkpoint: Settings

- [x] 设置页 12 个入口和所有子栏不再显示开发中/预览/mock。
- [x] `npm test`、`npm run lint`、`npm run format:check` 和 web build 通过。
- [x] agent-browser 关键设置路径通过；Chrome DevTools MCP 未配置，正式发布仍需补浏览器控制台/截图矩阵。

### Phase 2: Scheduled automation

#### Task 7: Add scheduled task protocol and SQLite store

**Description:** 定义计划任务、执行记录、计划状态和相关命令/事件，在 SQLite 中提供原子保存、更新、暂停、删除和执行记录。

**Acceptance criteria:**

- [x] 一次性/周期计划可持久化，使用本机时区并校验自然语言指令和项目目录。
- [x] 关闭/重启后计划和历史保留；重复命令幂等。
- [x] 错过计划默认跳过，不自动重试。

**Verification:** protocol tests; in-memory SQLite tests; schema boundary tests。

**Dependencies:** Task 2

**Files likely touched:** `packages/protocol/src/index.ts`, `server/src/application/storage-ports.ts`, `server/src/storage/database.ts`, `server/tests/database.test.ts`, `server/tests/scheduled-task-store.test.ts`

**Estimated scope:** Medium

#### Task 8: Implement scheduler runner and server commands

**Description:** 在 Node Core 中实现后台 scheduler，创建/更新/暂停/恢复/删除/立即执行计划，并将触发的自然语言指令交给现有 Pi session/queue 边界。

**Acceptance criteria:**

- [x] Node 后台运行时按计划触发，页面关闭不影响执行。
- [x] 同一计划不会重复触发；错过时间不补执行。
- [x] 运行结果、失败和 unknown 状态可追踪，不自动重放副作用任务。

**Verification:** fake clock + fake registry tests; restart recovery tests; server command tests。

**Dependencies:** Task 7

**Files likely touched:** `server/src/application/scheduled-task-service.ts`, `server/src/application/scheduled-task-runner.ts`, `server/src/application/command-dispatcher.ts`, `server/src/main.ts`, `server/tests/scheduled-task-service.test.ts`

**Estimated scope:** Medium

#### Task 9: Ship scheduled task UI

**Description:** 将 Scheduled 路由从开发中页面变成可用列表、编辑、暂停/恢复、删除和立即运行界面，使用 snapshot/event 与 Node Core 同步。

**Acceptance criteria:**

- [x] 用户可保存一段自然语言指令和计划，并看到下一次执行与最近结果。
- [x] 编辑、暂停、恢复、删除和立即运行使用真实命令，不靠本地假状态。
- [x] 空、加载、错误、离线、移动布局和键盘操作完整。

**Verification:** component/client tests; browser E2E; DevTools DOM/network/console/accessibility checks。

**Dependencies:** Task 8

**Files likely touched:** `web/src/client/agent-contract.ts`, `web/src/client/network-client.ts`, `web/src/ui/features/shell/DevelopmentView.tsx`, `web/src/ui/features/scheduled/ScheduledView.tsx`, `web/tests/scheduled-view.test.tsx`

**Estimated scope:** Medium

### Phase 3: System manager and internal MCP

#### Task 10: Define and implement the macOS system operations port

**Description:** 统一文件、目录、命令、应用、进程、系统状态和桌面动作的 platform port，接入 Node Core；不让 Web 直接接触系统能力。

**Acceptance criteria:**

- [x] Pi、计划任务和远程层可调用同一个 typed system operations port。
- [x] 参数、cwd、输出大小、超时和错误边界受校验。
- [x] macOS 端支持接近个人系统管理员级别的无人值守操作；真实用户授权仍由 macOS 运行环境决定。

**Verification:** fake platform unit tests; macOS integration tests; abuse-case tests for injection and oversized output。

**Dependencies:** Task 2

**Files likely touched:** `server/src/application/system-operations-port.ts`, `server/src/platform/macos-system-operations.ts`, `server/src/application/system-operations-service.ts`, `server/tests/system-operations.test.ts`, `server/src/main.ts`

**Estimated scope:** Medium

#### Task 11: Add the internal MCP server port

**Description:** 在 Node Core 上启动额外 loopback MCP 服务端口，注册为 Pi Agent 的内部 MCP，并将工作台、计划任务和系统操作映射为 typed tools。

**Acceptance criteria:**

- [x] Pi session 能发现并调用内部工具。
- [x] 错误参数和异常结果不会越过 schema 边界；工具结果有限长。
- [x] 外部 MCP 客户端无法通过缺少内部连接凭据调用。

**Verification:** MCP protocol/transport integration tests; Pi extension tests; port conflict and shutdown tests。

**Dependencies:** Task 8, Task 10

**Files likely touched:** `server/src/pi/mcp-extension.ts`, `server/src/application/mcp-runtime-state.ts`, `server/src/transport/http-server.ts`, `server/src/main.ts`, `server/tests/internal-mcp.test.ts`

**Estimated scope:** Large — first prove transport, then add tool groups

### Phase 4: Remote connectivity and macOS runtime

#### Task 12: Add remote device pairing protocol and store

**Description:** 定义设备、多对多关系、一次性扫码配对、撤销、连接状态和远程会话协议，使用 Node Core 权威存储。

**Acceptance criteria:**

- [x] 一次性 pairing payload 可过期、消费、撤销并防重放。
- [x] 一台电脑可配多个手机，一个手机可管理多台电脑。
- [x] 未配对/撤销设备不能读取 snapshot 或发送 command。

**Verification:** protocol and SQLite tests; pairing abuse-case tests; replay/expiry tests。

**Dependencies:** Task 2

**Files likely touched:** `packages/protocol/src/index.ts`, `server/src/application/storage-ports.ts`, `server/src/storage/database.ts`, `server/src/application/remote-device-service.ts`, `server/tests/remote-device-service.test.ts`

**Estimated scope:** Medium

#### Task 13: Integrate EasyTier runtime and remote transport

**Description:** 由 macOS host/Node 管理 `easytier-core` 生命周期、虚拟网络状态和远程监听，把已配对设备接入同一官方 HTTP/WS 协议。

**Acceptance criteria:**

- [ ] 双机/手机跨公网连接仍待安装 EasyTier 的真实拓扑验收；网络状态可观察，EasyTier 缺失/失败有明确错误。
- [x] Node 不裸监听公网；远程请求必须来自已配对设备网络和凭据。
- [x] 断线重连、服务重启和连接撤销已有确定的代码路径与自动化覆盖，真实拓扑仍待验收。

**Verification:** EasyTier process fake tests; macOS integration test; cross-network manual/E2E test。

**Dependencies:** Task 12

**Files likely touched:** `server/src/platform/easytier-process.ts`, `server/src/application/remote-device-service.ts`, `server/src/transport/auth.ts`, `server/src/transport/http-server.ts`, `server/tests/easytier-process.test.ts`

**Estimated scope:** Large — prove process lifecycle before public transport

#### Task 14: Add mobile PWA remote client

**Description:** 让同一份官方 Web UI 在移动端完成扫码配对、设备选择、远程 snapshot/event/command 和所有电脑端官方操作。

**Acceptance criteria:**

- [ ] 移动 Web/PWA 的真实跨公网配对和多设备重连仍待拓扑验收。
- [x] 对话、设置、计划、系统管理和状态查看与桌面端使用同一协议。
- [x] 远程离线、撤销和连接错误不会显示假成功。

**Verification:** browser E2E with remote fake; responsive DevTools checks at 320/768px; accessibility and console checks。

**Dependencies:** Task 9, Task 13

**Files likely touched:** `web/index.html`, `web/src/client/network-client.ts`, `web/src/client/remote-client.ts`, `web/src/ui/features/remote/RemoteDevicesView.tsx`, `web/tests/remote-client.test.ts`

**Estimated scope:** Medium

#### Task 15: Complete macOS background/autostart lifecycle

**Description:** 将开机自启、后台运行、托盘和 Node/EasyTier 生命周期整合到可验证的 macOS host 行为，远程和计划任务不依赖主窗口。

**Acceptance criteria:**

- [x] 关闭窗口后后台 Node、scheduler、remote 和 tray 的代码生命周期已接入并通过 CTest。
- [x] 退出时 Node/EasyTier 有界优雅停止；崩溃状态真实可见。
- [ ] 正式 macOS bundle 中的 launchctl 登录项仍待真实安装环境验收。

**Verification:** Qt CTest; macOS launch/quit manual check; server lifecycle tests。

**Dependencies:** Task 4, Task 13

**Files likely touched:** `qt/src/main.cpp`, `qt/src/NodeProcessManager.cpp`, `qt/src/NodeProcessManager.h`, `qt/tests/node_process_manager_test.cpp`, `web/src/ui/features/settings/SettingsView.tsx`

**Estimated scope:** Medium

### Phase 5: Completion, review and documentation

#### Task 16: Finish remaining capability/statistics placeholders

**Description:** 根据 Task 1 的缺口清单，完成能力页 combo/analysis、统计页空实现以及其它仍显示开发中的官方入口；每项要么实现真实能力，要么从导航中移除并更新规格，不能保留伪实现。

**Acceptance criteria:**

- [x] 所有仍可见的开发中、预览、mock 和无数据假页面已完成或有明确真实状态。
- [x] 能力、统计和设置入口之间的职责不重复。
- [x] 相关协议、服务、UI 和测试同步更新。

**Verification:** full web/server tests; browser E2E; visual/accessibility review。

**Dependencies:** Tasks 3–15

**Files likely touched:** `web/src/ui/features/capabilities/CapabilitiesView.tsx`, `web/src/ui/features/statistics/StatisticsView.tsx`, `web/src/ui/features/shell/DevelopmentView.tsx`, `web/src/ui/styles/global.css`, `web/tests/capabilities-view.test.tsx`

**Estimated scope:** Large — split according to Task 1 inventory

#### Task 17: Final security/performance review and active docs update

**Description:** 对所有新增跨层能力做五轴代码审查、威胁模型、输入/LLM 输出校验、依赖审计和浏览器运行时验证；更新活动架构、约束、数据管理、ADR 和 README，归档已完成计划。

**Acceptance criteria:**

- [x] Critical/Required review findings resolved or explicitly documented。
- [x] `npm test`、`npm run build`、`npm run lint`、`npm run format:check`、依赖审计和 Qt CTest 全部通过。
- [x] 活动文档准确描述实际实现，不把未验证能力标为完成。

**Verification:** `task test`; `npm run lint`; `npm run format:check`; `npm run deps:audit`; browser DevTools and manual macOS checks。

**Dependencies:** Task 16

**Files likely touched:** `docs/architecture.md`, `docs/constraints-and-standards.md`, `docs/data-and-config-management.md`, `docs/decisions/README.md`, `README.md`

**Estimated scope:** Medium

## Checkpoints

### Checkpoint A: after Tasks 1–2

- [ ] Baseline is recorded and shared settings/runtime contract is tested.

### Checkpoint B: after Tasks 3–6

- [ ] Settings page is fully real and build/test clean.

### Checkpoint C: after Tasks 7–11

- [ ] Scheduled execution and internal MCP work in headless Node Core.

### Checkpoint D: after Tasks 12–15

- [ ] Cross-network pairing, mobile PWA, background host and full desktop operations work in a test topology.

### Checkpoint E: after Tasks 16–17

- [ ] No unverified placeholder remains in the product surface; full review and documentation complete.

## Risks and Mitigations

| Risk                                                                           | Impact | Mitigation                                                                                                                                                        |
| ------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EasyTier binary/API is unavailable on the development host                     | High   | Verify official distribution first; isolate a process adapter and expose explicit unavailable state                                                               |
| Full administrator-level unattended operations create destructive side effects | High   | Do not add an in-app permission system per user decision, but validate tool arguments, pair remote devices, audit actions and never allow untrusted public access |
| Settings values are persisted but not applied                                  | High   | Define runtime contract first and test observable behavior per control                                                                                            |
| Node/Pi/MCP lifecycle races                                                    | High   | Risk-first integration tests, single ownership, explicit shutdown and unknown states                                                                              |
| Remote UI duplicates desktop state logic                                       | Medium | Reuse official protocol and same Web client; no remote-specific business state                                                                                    |
| Large scope hides untouched placeholders                                       | Medium | Task 1 inventory and Task 16 completion gate enumerate every visible route and placeholder                                                                        |

## Working Rules

- Implement one task/increment at a time; write a failing behavior test before logic changes.
- After each increment run the focused test, build/lint as applicable, and inspect the diff.
- Do not commit or push without explicit user approval, even when an implementation increment is otherwise ready.
- If a task discovers a requirement that is not in the map/spec, update the relevant document before coding it.
