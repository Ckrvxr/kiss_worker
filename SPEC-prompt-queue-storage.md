# Spec: prompt-queue-storage

## Objective

为每个会话提供 SQLite 持久化的提示队列。入队、删除、领取下一项和状态迁移必须是服务端可恢复的原子操作；页面切换、重连、停止或错误不能丢失尚未执行的操作。

本模块不负责启动 Pi、不负责网络事件、不负责渲染。

## Tech Stack

- Node.js `node:sqlite` 的 `DatabaseSync`
- 现有 `AppDatabase` 和同步事务 `transaction()`
- SQLite WAL、外键约束和严格表
- 当前应用版本保持 `0.1.0`；按项目规则不做兼容迁移层，启动时确保新表存在

## Data Model

新增 `session_prompt_queue` 表：

| Column                      | Rule                                                   |
| --------------------------- | ------------------------------------------------------ |
| `session_id`                | 会话 ID，关联 `tasks.id`，级联删除                     |
| `turn_id`                   | 主键，关联 Agent turn                                  |
| `message`                   | 非空，最大 1,000,000 字符                              |
| `mode`                      | 持久化用户队列项为 `queue`；保留协议枚举以兼容底层记录 |
| `priority`                  | 生产队列统一为 `0`；内部字段，不出现在协议             |
| `sequence`                  | 每会话单调递增的入队序号                               |
| `status`                    | `queued/running/completed/failed/interrupted/unknown`  |
| `error_message`             | 可空，最大 4,096 字符                                  |
| `created_at` / `updated_at` | ISO 时间字符串                                         |

建立 `(session_id, status, priority, sequence)` 索引。队列读取顺序为 `running`、`queued sequence ASC`，终态项放在后面按 `updated_at DESC, sequence DESC`。`sequence` 是服务端接受顺序，不能由客户端提供或重排。

## Store Contract

存储端口提供以下行为：

- `enqueue(item)`：在唯一事务内分配 sequence 并插入 `queued` 项；重复 `turnId` 拒绝，不覆盖原请求。
- `list(sessionId)`：返回完整列表，顺序固定且不暴露 priority/sequence。
- `claimNext(sessionId)`：在事务内只领取一个最先的 `queued` 项并改为 `running`；没有待执行项返回 `undefined`。
- `markCompleted/markFailed/markInterrupted/markUnknown`：只允许从 `running` 迁移，使用 turnId 条件防止旧 Worker 覆盖新状态。
- `deleteQueued(sessionId, turnId)`：只删除 `queued` 项；返回 false 代表不存在或已不是待执行项。
- `recoverRunning()`：进程启动时将遗留 `running` 项改为 `unknown`，并返回仍有 `queued` 项的会话 ID；恢复只保留数据，不自动执行。
- `deleteSession(sessionId)`：删除会话时级联删除所有队列项。

终态项本期保留用于审计和同步，但活动队列卡片只显示 `queued`；自动清理不属于本期范围。

## Atomicity and Failure Rules

- 入队成功事件只能在 SQLite 写入成功后广播。
- `claimNext` 和状态迁移不能由“先查询再更新”的两步非事务逻辑代替。
- Worker 在调用外部 Agent 前先把项置为 `running`；如果进程在调用期间退出，下次启动显示 `unknown`，不自动重放，其他 `queued` 项也只保留不自动启动。
- 删除与领取竞争时，只有拿到 `queued` 条件更新/删除的一方成功；前端以服务器事件为准。

## Commands

- Build: `npm run build --workspace @kiss-worker/server`
- Test: `npm run test --workspace @kiss-worker/server -- database session-queue`
- Lint: `npm run lint --workspace @kiss-worker/server`
- Format check: `npm run format:check --workspace @kiss-worker/server`

## Project Structure

- `server/src/storage/database.ts` → 表初始化、行映射、原子存储方法
- `server/src/application/storage-ports.ts` → `SessionPromptQueueStore` 和领域记录
- `server/tests/database.test.ts` → SQLite 集成测试
- `server/tests/session-queue-store.test.ts` → 队列状态迁移和并发条件测试

## Code Style

数据库方法保持同步、短小，并把状态条件写进 SQL：

```ts
deleteQueued(sessionId: string, turnId: string): boolean {
  const result = this.#database
    .prepare(
      `DELETE FROM session_prompt_queue
       WHERE session_id = ? AND turn_id = ? AND status = 'queued'`,
    )
    .run(sessionId, turnId);
  return result.changes === 1 || result.changes === 1n;
}
```

所有数据库行先通过明确的 `requiredString`/状态转换映射，不把 `unknown` 直接传给业务或 UI。

## Testing Strategy

- 使用 `:memory:` SQLite 做小型集成测试，不 mock SQL。
- 测试 FIFO、同会话 sequence、重复 turnId、删除 queued、禁止删除 running/终态。
- 测试失败/中断/unknown 状态迁移和错误信息保存。
- 测试重新打开同一数据库可读到 queued 项，删除会话级联清理。

## Boundaries

- Always：数据库事务负责原子性；状态迁移使用旧状态条件；消息长度和状态值受约束。
- Ask first：改变 SQLite 表结构、改变 schema version、增加外部数据库依赖。
- Never：删除用户 Pi 文件；把 API key 或凭据写入队列表；让前端直接访问数据库。

## Success Criteria

- [ ] 新数据库和现有数据库启动后都能创建/读取队列表。
- [ ] 服务端重启后 queued 项仍按原顺序存在。
- [ ] 同一会话同时入队不会产生重复 sequence 或覆盖消息。
- [ ] 删除只影响目标 queued 项，其他项顺序不变。
- [ ] running 项在崩溃恢复后变成 unknown，不会被自动重复执行。

## Open Questions

无。终态保留和 unknown 不重放是本期固定决策。
