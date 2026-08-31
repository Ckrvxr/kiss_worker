# Implementation Plan: Session Prompt Queue

## Overview

实现服务端权威的会话提示队列：用户在 Agent 运行时继续编辑和提交操作；普通模式按会话 FIFO 执行，打断模式中断当前操作并直接执行新操作；空闲消息直发不入队。队列项持久化到 SQLite，支持删除 queued 项，并在切页、重连、停止和服务端重启后保留。

规格来源：

- `CAPABILITY-MAP-prompt-queue.md`
- `SPEC-prompt-queue-contract.md`
- `SPEC-prompt-queue-storage.md`
- `SPEC-prompt-queue-orchestration.md`
- `SPEC-prompt-queue-ui.md`

## Architecture Decisions

1. SQLite 是队列唯一权威；内存只保存防重复 drain 的运行锁，不保存业务队列。
2. 每个队列项复用客户端生成的 `turnId`，并以 sessionId + turnId 做唯一约束。
3. 运行中 `queue` 项按服务端 sequence FIFO；`interrupt` 项不持久化，先中断当前项再直发。
4. 空闲消息直发不写队列；运行中 queue 命令入库后快速返回；实际 Agent 调用由服务端 Worker 后台执行。
5. 单项失败或中断写入终态并停止 drain，保留 queued 项；正常完成才继续后续项。
6. 启动恢复时遗留 running 标为 unknown，不自动重放；queued 项保留但不自动执行。
7. 队列状态变更广播完整 `session.queue.updated` 快照，客户端不应用本地增量猜测。
8. 终态队列项本期保留；UI 活动队列只显示 queued 未发送项。

## Dependency Graph

```text
protocol contract
      ↓
SQLite queue store
      ↓
server queue worker ──→ session state / event broadcaster
      ↓
network client mapping
      ↓
composer mode + queue panel
```

## Task List

### Phase 1: Contract and persistence

- Task 1: Add queue protocol types, commands, snapshot and event schemas
- Task 2: Add SQLite queue table and atomic store operations

### Checkpoint: Foundation

- Protocol package builds.
- Database tests cover FIFO ordering, priority, deletion, terminal states and restart recovery.
- Existing server tests remain green.

### Phase 2: Server orchestration

- Task 3: Add non-blocking enqueue and FIFO drain worker
- Task 4: Add interrupt priority, abort integration, deletion and startup recovery

### Checkpoint: Server behavior

- Server service tests prove idle direct dispatch, running-time enqueue, FIFO, stop/error retention and interrupt preservation.
- Command tests prove enqueue acknowledgement does not wait for Agent completion.

### Phase 3: Client contract and UI

- Task 5: Map queue snapshots/events in the network client
- Task 6: Allow running-time input and add queue/interrupt mode control
- Task 7: Render authoritative queue items and delete pending items

### Checkpoint: User flow

- Component tests prove mode switching, running-time submission, server-driven queue updates and pending deletion.
- Reopening a session restores queue from the server snapshot.

### Phase 4: Integration verification

- Task 8: Add regression/E2E coverage and run full quality gates

## Risks and Mitigations

| Risk                                                    | Impact | Mitigation                                                                                                       |
| ------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| Queue worker and SessionRegistry tail race              | High   | Keep Agent calls inside `registry.execute`; use `registry.interrupt` only for abort                              |
| Abort emits late error after interruption               | High   | Classify by current turn/state and retain existing interruption guard                                            |
| Process crash after claiming a row                      | High   | Mark running as unknown at startup; never silently replay side effects                                           |
| Queue events race with open snapshot                    | Medium | Install queue listener before open; snapshot is the initial authoritative state and later full events replace it |
| Multiple WebSocket clients delete/enqueue concurrently  | Medium | SQLite conditional writes decide the winner; broadcast resulting full snapshot                                   |
| Existing tests/fake clients lack optional queue support | Medium | Keep new client subscriptions optional and normalize missing queue to `[]`                                       |
| Long-lived terminal rows grow database                  | Low    | Retain this iteration for observability; add cleanup only as a separate scoped change                            |

## Verification Commands

- Focused server tests: `npm run test --workspace @kiss-worker/server -- session-queue session-service command-service`
- Focused web tests: `npm run test --workspace @kiss-worker/web -- conversation-live task-composer network-agent-client`
- Build: `npm run build`
- Lint: `npm run lint`
- Format: `npm run format:check`
- Full tests: `task test`
- Browser flow: `npm run test:e2e --workspace @kiss-worker/web`

## Open Questions

无。实现前提已由用户确认；commit/push 仍需用户单独明确授权。

## Follow-up: Conversation Experience Hardening

### Scope

对已经实现的对话主流程做一次状态一致性和真实交互整治，覆盖快速切换会话、会话级模型/思考强度、滑块即时反馈、流式输出跟随、运行中排队/打断以及队列删除反馈。旧会话自己的运行时设置是权威值；仅新会话继承首页当前选择。

### Acceptance Criteria

1. 快速切换会话时，迟到的 openSession、队列快照和 Agent 事件不能污染当前会话；切回后恢复正确历史、运行态与会话级模型/思考强度。
2. 思考强度拖动时即时停在目标档位；连续快速切换不被较早的异步响应拉回；失败只回滚仍为最新的选择。
3. 流式输出按动画帧合并滚动更新；位于底部时持续跟随，用户上滚后不抢夺阅读位置，再次回到底部后恢复跟随。
4. 运行中提交 queue/interrupt 有明确即时反馈；队列删除只能提交一次并显示处理中；失败可见且不丢失已有权威队列。
5. 关键流程由组件/集成回归测试和真实浏览器 E2E 覆盖；控制台无错误，构建、全量测试和格式检查通过。

### Implementation Order

1. 先固定会话切换与会话级运行时契约。
2. 再修复模型/思考强度的乐观 UI 与异步竞态。
3. 再修复流式滚动调度和队列操作反馈。
4. 最后扩展真实浏览器 E2E 并做完整质量检查。
