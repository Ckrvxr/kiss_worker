# Implementation Plan: Session Lifecycle, Live Recovery, and Sidebar Indicators

## Overview

将会话运行状态从当前页面局部状态提升为 Node Core 的服务端权威状态，并为每个活动 turn 建立可恢复的增量投影。用户切换会话、隐藏窗口到托盘、重新连接或下次启动时，都能继续看到已经产生的文本、思考和工具进度；侧栏根据服务端状态显示运行、完成、错误、中断和未知指示器。

本方案已在当前 `main` 工作树实施。本文同时记录实际落地边界和后续验证项。

## Confirmed Product Rules

- 运行中：`◉`，品牌绿色，圆点轻微呼吸。
- 已完成：`✓`，品牌绿色，静态；当前会话显示 3 秒，其他会话保留为未读关注状态。
- 错误：`!`，珊瑚红，静态；当前会话显示 3 秒，其他会话保留。
- 中断：`—`，琥珀色，静态；当前会话显示 3 秒，其他会话保留。
- 未知：`?`，紫灰色，静态；当前会话显示 3 秒，其他会话保留。
- 完成、错误、中断、未知的关注状态写入 SQLite，应用重启后仍保留。
- 当前会话在 3 秒反馈期间切换离开时，立即清除，不转为未读。
- Pi 的模型输出、工具执行、排队、自动重试和上下文压缩统一显示为运行中。
- 用户主动停止归类为中断；Pi 最终失败归类为错误；应用或 Node 意外退出且无法确认结果归类为未知。
- 暂不显示网络/WebSocket 断开指示器。
- 多个会话可以同时运行；同一会话仍只允许一个 Pi prompt。

## Current Findings

1. `SessionRegistry` 的 Map 生命周期本身可以同时承载多个会话，但 `ConversationView` 卸载时仍调用 `bridge.close`；网络 client 当前虽然 no-op，却让会话运行时所有权语义不清晰。
2. `getSessionSnapshot` 通过同一个 per-session `tail` 读取 Pi 历史，活动 prompt 未结束时，打开/切换会话会被排在 prompt 后面。
3. `SessionSummary`、`SessionSnapshot` 和 `/api/sessions` 当前把 `isStreaming` 写死为 `false`，没有发布 prompt 的开始、结束或错误状态。
4. WebSocket 事件只发送给当前订阅者；切换页面时订阅者被移除，健康连接仍会推进 `lastSequence`，因此不会触发已有的序列缺口恢复。
5. `EventBroadcaster` 只有内存中的 500 条事件缓冲，不能覆盖页面切换后的事件，也不能覆盖 Node 重启。
6. Pi 的 `agent_end` 不是最终结束边界，当前适配器正确地以 `agent_settled` 投影最终成功/失败；但活动增量还没有写入应用持久化层。
7. Pi 原生历史在活动 turn 尚未 settled 时可能没有最终文本或工具结果，因此只重新读取 Pi history 无法恢复中间状态。
8. Qt 的窗口关闭到托盘行为基本符合目标；明确退出会停止 Node。Node 意外退出后当前只显示故障提示，没有把遗留活动 turn 转成可恢复的未知状态。

## Architecture Decisions

### 1. Node Core 是唯一会话状态权威

新增 `SessionStateService`/`SessionProjection` 层，接收 Pi 适配器事件，维护每个 session 的：

```text
execution: idle | running | aborting
attention: none | completed | error | interrupted | unknown
activeTurnId: TurnId | null
liveTurn: 可恢复的活动/终态 turn 投影
```

对外的侧栏指示器由这两层派生：`execution !== idle` 优先显示运行中，否则显示未读 attention；`attention = none` 时不显示。

Pi 的 retry、compaction、queue 和 tool 阶段可保留为内部 `phase`，但不增加侧栏状态枚举。

### 2. 活动 turn 使用 SQLite 持久化投影

Pi 原生 Session 继续保存正式历史；SQLite 额外保存活动/异常结束 turn 的应用投影，不复制所有已 settled 历史。当前已落地：

- `session_runtime`：每个 session 一行，保存执行态、关注态、活动 turn、关注 turn、时间和 `liveTurn` JSON 投影。
- 每个归一化 Pi 事件先更新 SQLite 投影，再广播 WebSocket；切换页面、重连和 Node 重启都能恢复最后一次成功落盘的文本、思考和工具状态。
- 当前版本没有单独的 event journal，也没有按 eventId 做事件去重；状态投影是本版本的持久化边界。后续若需要审计/精确重放，再单独引入事件表。

服务端崩溃时，快照重建的是最后成功落盘的 projection；进程崩溃瞬间尚未写入的字节不作保证。

### 3. 页面切换不拥有 runtime，也不拥有事件订阅

应用级别在 `App` 生命周期内订阅一次 `session.updated`，维护侧栏会话状态。`ConversationView` 不在 mount/unmount 时创建或销毁 Pi runtime；它在重新打开时从 Node 快照中的正式历史和 `liveTurn` 恢复内容。当前版本没有再复制一份 App 级完整会话文本 store，文本权威仍在 Node SQLite projection + Pi history。

这样切换会话不会丢可恢复内容；即使 view 尚未挂载，Node 仍持续落盘，返回会话时由快照重新 hydrate。

### 4. Snapshot 是恢复入口，事件是实时增量

`SessionSnapshot` 返回正式历史加上尚未被 Pi history 吸收的 `liveTurn`/recovered turn。打开会话不能等待当前 prompt 完成；活动状态和增量投影从 SQLite 直接读取，Pi history 使用 registry 的非排队 `inspect`，不会阻塞 abort 或状态查询。

WebSocket 重连、服务器实例变化或序列缺口时，客户端以快照为权威，再按顺序应用快照之后的事件。修复当前 snapshot drain 顺序，避免先把 `lastSequence` 设置到快照末尾而丢弃缓冲中的新事件。

### 5. 命令和 runtime 生命周期分离

- `session.open`：确保 runtime 存在并返回当前快照，不代表当前页面独占 runtime。
- 页面离开：不关闭 runtime。
- `session.delete`：显式关闭并删除 session。
- `session.abort`：绕过 prompt 的排队 tail，直接请求当前 Pi session abort，并把状态置为 `aborting`。
- 应用退出：停止接受新命令，尽量 abort 活动 turn；已确认中止的 turn 写成 `interrupted`，超时未能确认的 turn 留给下次启动转成 `unknown`。
- Node 意外重启：启动时扫描遗留 `running` turn，恢复其增量投影并标记 `unknown`；不自动重新提交原 prompt。

### 6. 已读是显式、幂等的命令

增加 `session.mark-read` 命令，携带 session 和已观察的 turn/attention 版本。当前会话完成或失败时，UI 可展示 3 秒反馈并立即提交已读；非当前会话不提交，直到用户进入。使用版本条件避免旧的 3 秒 timer 清除更新一轮产生的新关注状态。

## Implemented Contract Shape

避免继续只依赖单一布尔 `isStreaming`，共享协议增加明确的 execution/attention 字段；为了当前版本允许破坏式切换，不保留第二套并行状态模型：

```ts
type SessionExecutionState = "idle" | "running" | "aborting";
type SessionAttentionState =
  "none" | "completed" | "error" | "interrupted" | "unknown";
```

`SessionSummary` 和 `SessionSnapshot` 共享 `executionState`、`attentionState`、`activeTurnId`、`attentionTurnId`；快照额外携带可恢复的 `liveTurn`。`liveTurn` 包含 assistant 当前文本、思考步骤、工具参数/部分输出/最终输出、turn 状态和错误信息，使前端无需等待 Pi 最终 history 才能显示。

## Dependency Graph

```text
SQLite session_runtime projection
        │
        ├── Node session state machine ── Pi event adapter / abort path
        │                 │
        │                 ├── session snapshot + mark-read command
        │                 └── session.updated / agent.event broadcasts
        │                                      │
        └────────────── Web session status subscription + replay/resync
                                               │
                                  ConversationView + Sidebar indicator
```

## Ordered Implementation Slices

### Phase 1: State and persistence foundation (已完成)

- 定义共享执行态、关注态、live turn 和 session snapshot schema。
- 增加 SQLite session runtime/attention 仓储接口和破坏式 schema 更新。
- 使用 materialized projection；本轮不引入独立 event journal 或 eventId 去重表。
- 启动时将遗留 `running` turn 转为 `unknown`，但保留已落盘的 live projection。

### Phase 2: Pi and server lifecycle authority (已完成)

- 将 Pi 事件归一化、落盘、状态转移和广播收敛到 Node Core。
- 将 abort 从 per-session prompt tail 中分离出来。
- `agent_settled` 作为成功/最终错误边界；显式 abort 使用 `interrupted`。
- 修正 `openSession/getSessionSnapshot` 的非阻塞读取路径。
- 让 session summary、snapshot 和 runtime events 使用真实状态。

### Phase 3: Client synchronization and lossless switching (已完成)

- `NetworkAgentClient` 增加完整 server event listener，消费 `session.updated`/`runtime.updated`。
- 建立 App 级 session status subscription，缓存侧栏所需的所有会话执行态/关注态；正文由快照 hydrate。
- 修复 snapshot/replay 的 sequence 合并顺序和重连同步。
- 页面切换只改变选中 session，不取消全局事件接收，也不调用 runtime close。

### Phase 4: Conversation hydration and read semantics (已完成)

- 让 `ConversationView` 从 store 快照恢复正式历史和 live turn。
- 恢复文本、思考、工具步骤和部分输出，不再用空白初始对话覆盖已有活动投影。
- 实现完成/错误/中断/未知的 3 秒当前会话反馈和 `session.mark-read` 版本保护。

### Phase 5: Sidebar indicator and desktop lifecycle (部分完成)

- Sidebar 按 session store 状态渲染五种指示器及无障碍标签。
- 托盘隐藏保持 Node/runtime；明确退出先执行有界 shutdown；异常退出后的下次启动显示未知状态。
- 不实现网络断开指示器。

## Verification Strategy

- 单元：状态机转移、attention 已读 turn 条件、Pi settled/abort/error 分类、SQLite live projection 持久化。
- 服务端：两个 session 并行运行；同一 session prompt 串行；abort 不等待 prompt 完成；open/snapshot 不被活动 prompt 阻塞；启动恢复 unknown。
- 协议/API：快照、summary、event、mark-read schema 和错误语义一致。
- Web：切换期间继续接收服务端状态；回到会话显示已有部分文本/工具进度；snapshot/replay 不丢缓冲事件；当前会话 3 秒清除，非当前会话持久化。
- E2E：A/B 两个会话并行；A 输出期间切到 B 再回来；隐藏到托盘再恢复；模拟 Node 异常退出后重新启动；显式停止显示中断。
- 工程检查：`task test`、`task build`、lint、涉及文件的 format check、Web/Server 单元测试和 Qt 宿主测试均已通过。根目录 format check 仅剩仓库原有 `AGENTS.md` 告警；现有浏览器 e2e 脚本还有一个与本改动无关的旧断言，见后文。

## Risks and Mitigations

| Risk                               | Impact | Mitigation                                                                                                       |
| ---------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| 每个 token 都写 SQLite 导致写放大  | Medium | 当前使用 WAL 和有界 JSON projection；后续可按实测引入小批次，但不能牺牲已确认的恢复边界。                        |
| Pi history 与 live overlay 重复    | High   | hydrate 时按最后一个同 prompt 用户消息合并 live assistant；settled overlay 暂不自动清理，避免 history 写入竞态。 |
| abort 与 prompt 并发产生迟到事件   | High   | 保留 turn identity；abort 设置 `abortRequested`，迟到正常收尾不得把 interrupted 恢复成 completed。               |
| 当前页 timer 清除新一轮 attention  | Medium | timer 比较 attention 状态和 turn；`mark-read` 也按 turn 条件更新。                                               |
| Node 崩溃时最后一个 token 尚未落盘 | Medium | 广播前持久化；明确恢复语义为“恢复最后成功落盘状态”，不能承诺进程崩溃瞬间尚未提交的字节。                         |
| 旧 C++/JSONL 路径与新链路混淆      | Low    | 继续遵守 ADR-006，以当前 Node Core 代码为唯一业务路径；实现阶段不在旧路径补功能。                                |

## Remaining Verification

- 托盘隐藏时当前会话仍是逻辑当前会话，因此完成事件仍显示 3 秒后清除。
- 真实 Pi/桌面双会话、托盘隐藏/恢复和 Node 异常重启仍需手工 E2E 验证。
- 现有 browser e2e 脚本在 `web/scripts/test-e2e.mjs:497` 查找已移除的 `.conversation-view__header`，这是既有测试与当前 UI 的不一致，不是本次状态链路失败。
