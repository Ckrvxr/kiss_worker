# Spec: prompt-queue-orchestration

## Objective

把持久化队列接入现有 `SessionService`、`SessionRegistry` 和 `SessionStateService`，形成服务端唯一的会话 Worker。空闲消息直发，运行中消息按用户选择排队或打断；只有正常完成才会继续消费服务端队列。

## Tech Stack

- Node.js/TypeScript application service
- 现有 `SessionRegistry.execute()` 的同会话串行语义
- 现有 `SessionRegistry.interrupt()` 的即时 abort 语义
- `SessionStateService` 的 running/aborting/attention/liveTurn 状态
- `EventBroadcaster` 的有序事件流

## Lifecycle

### Direct prompt

1. 服务端校验会话和消息；会话空闲时不写 SQLite 队列表。
2. 服务端通过 `SessionRegistry.execute()` 直接调用 `runtime.session.prompt(message, turnId)`。
3. 正常结束后，如果存在旧的 `queued` 项，再启动 FIFO drain；停止或错误不启动 drain。

### Normal queue

1. 运行中的 `session.prompt.enqueue(mode=queue)` 先写入 SQLite `queued` 项，再广播完整 `session.queue.updated`。
2. 当前 Agent 正常结束后，Worker 按服务端接受顺序领取一项并改为 `running`。
3. Worker 通过 `SessionRegistry.execute()` 调用 `runtime.session.prompt(message, turnId)`。
4. 正常结束标记 `completed` 并继续下一项；失败或中断标记对应终态并停止 drain，剩余项保持 `queued`。

### Interrupt queue

1. 运行中的 `session.prompt.enqueue(mode=interrupt)` 不写入 SQLite。
2. 服务端先进入 `aborting` 并调用 Pi abort，当前项保留已生成的 live output 并标记 `interrupted`。
3. 新消息随后作为直发项执行；打断请求不等待新 Agent 完成。
4. 已有普通 `queued` 项不删除、不自动插队；打断项正常完成后才会继续普通队列。

手动 `session.abort` 只中断当前项，保留后续 queued 项；不会自动继续队列。

## Failure and Recovery

- Agent 抛错只影响当前项：runtime attention 为 error，队列项为 failed；Worker 停止，后续 queued 项保持不变。
- 队列 Worker 必须释放 session drain lock；只有后续新的直发项正常完成时才重新调度旧队列。
- 服务启动时先把数据库中遗留 running 项改为 unknown，保留 queued 项但不自动执行。
- 恢复时可打开会话使用任务记录中的 Pi session file/cwd；不会因为打开页面或服务启动而自动执行队列。
- 正在执行项崩溃后不自动重放，避免文件修改、命令执行等副作用重复。
- `session.open` 返回快照前确保该会话的恢复调度已启动/已注册；页面切换不会停止服务端 Worker。

## Concurrency Invariants

- 每个 session 最多一个 drain Worker 和一个 running queue item。
- 运行中排队/打断是非阻塞命令；Agent 运行不占用命令 receipt 的等待时间。
- 队列状态以 SQLite 为准，内存中的 drain set 只是防止重复 Worker，不保存业务队列。
- `updateRuntime`、`prompt`、`abort` 必须与当前 `SessionRegistry` 并发规则兼容；不能绕过已有 registry 边界直接操作 runtime。
- 当旧 turn 的迟到事件到达时，`turnId` 检查不能覆盖新 turn 的状态。

## Commands

- Build: `npm run build --workspace @kiss-worker/server`
- Test: `npm run test --workspace @kiss-worker/server -- session-service session-registry command-service`
- Lint: `npm run lint --workspace @kiss-worker/server`
- Format check: `npm run format:check --workspace @kiss-worker/server`
- Full verification: `task test`

## Project Structure

- `server/src/application/session-service.ts` → 入队/删除/启动恢复的应用入口
- `server/src/application/session-queue-service.ts` → Worker、优先级和状态推进（若实现抽出独立服务）
- `server/src/application/session-state-service.ts` → Agent runtime 状态和 live turn
- `server/src/application/session-command-handler.ts`、`session-ports.ts` → 命令边界
- `server/src/main.ts` → 启动恢复顺序和 shutdown
- `server/tests/session-service.test.ts`、`session-queue-service.test.ts` → 行为测试

## Code Style

后台 drain 必须吞掉单项业务错误但留下状态，不吞掉恢复调度错误：

```ts
async function runOne(item: SessionPromptQueueItem): Promise<void> {
  try {
    await registry.execute(item.sessionId, (runtime) =>
      runtime.session.prompt?.(item.message, item.turnId),
    );
    queue.markCompleted(item.sessionId, item.turnId);
  } catch (error) {
    if (
      stateService.getState(item.sessionId).attentionState === "interrupted"
    ) {
      queue.markInterrupted(item.sessionId, item.turnId);
    } else {
      queue.markFailed(item.sessionId, item.turnId, toErrorMessage(error));
    }
  } finally {
    publishQueue(item.sessionId);
  }
}
```

实际实现应使用现有领域类型和广播方法，避免在 Worker 中复制 SessionStateService 的状态规则。

## Testing Strategy

- Fake registry + real in-memory queue store 做服务层测试，断言最终状态和执行顺序而非内部方法调用。
- 测试命令立即返回且当前 Agent 尚未完成时仍能入队第二项。
- 测试普通 FIFO、失败/中断后保留队列、interrupt 直发、删除竞争。
- 测试切换页面/没有 Web 客户端连接时 Worker 仍继续。
- 测试服务启动恢复 queued、running→unknown 和恢复后的继续执行。
- 测试旧 Agent 事件不会污染新 turn。

## Boundaries

- Always：先落库再广播；每个会话只有一个 Worker；每项结束后明确写终态。
- Ask first：改变 Pi abort 语义、增加并行执行、自动重试或让 crash running 项自动重放。
- Never：在前端执行队列；把命令处理线程阻塞到 Agent 完成；因一项失败而丢弃后续请求。

## Success Criteria

- [ ] Agent 运行期间普通模式第二条消息可以被服务端接受并在 SQLite 中保持 queued；空闲消息不写队列。
- [ ] 普通模式严格 FIFO；仅正常完成后才自动执行下一项。
- [ ] interrupt 模式保留当前 partial output，当前项标记 interrupted，新项直接执行且不写队列，原队列保留。
- [ ] 删除只删除 queued 项，删除其他项不改变剩余执行顺序。
- [ ] 页面关闭、切换会话、断线、停止和服务端重启不停止/不丢失服务端队列；停止和重启不自动执行。
- [ ] 命令确认不会等待 Agent 运行完成。

## Open Questions

无。恢复 queued 只恢复数据，何时继续执行由后续正常直发完成触发；running→unknown 且不重放已确定。
