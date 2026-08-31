# Spec: prompt-queue-contract

## Objective

为 Node 服务端与 Solid Web 客户端定义同一份“会话提示队列”契约。契约必须表达队列模式、队列项生命周期、会话快照恢复和实时队列变更；前端不能通过本地数组推断队列真相。

本模块只负责共享 TypeScript/TypeBox 类型和边界 schema，不负责 SQLite、Agent 调度或 UI。

## Tech Stack

- TypeScript，ES modules
- `@sinclair/typebox`（仓库当前通过 `typebox` 使用）
- `packages/protocol/src/index.ts` 作为协议单一来源
- Node/浏览器消费者通过 workspace 包 `@kiss-worker/protocol` 使用

## Contract

### Prompt mode

```ts
type SessionPromptMode = "queue" | "interrupt";
```

- `queue`：仅在当前会话运行时追加到服务端队列尾部；空闲时服务端直接执行，不产生队列项。
- `interrupt`：仅在当前会话运行时中断当前 Agent，并直接执行新消息；新消息不产生队列项，原有待执行项保持不变。
- 未提供 mode 时表示普通直发。服务端仍会根据收到请求时的真实运行状态决定直发还是入队，不能由客户端猜测。

### Queue item

```ts
type SessionPromptQueueStatus =
  "queued" | "running" | "completed" | "failed" | "interrupted" | "unknown";

type SessionPromptQueueItem = {
  sessionId: SessionId;
  turnId: TurnId;
  message: string;
  mode: SessionPromptMode;
  status: SessionPromptQueueStatus;
  createdAt: string;
  updatedAt: string;
  errorMessage?: string;
};
```

队列列表由服务端返回完整记录：当前 `running` 项在前，待执行项按服务端接受顺序 FIFO，终态项随后按更新时间排序。实际用户排队项的 `mode` 为 `queue`；`turnId` 是队列项的稳定 ID，也是 Agent 事件关联 ID。

### Commands

- `session.prompt.enqueue`: `sessionId`、`turnId`、`message` 和可选 `mode`。运行中普通模式写入 SQLite 并快速返回；运行中打断模式先接受中断并直接执行新消息；空闲请求直接执行。任何模式都不等待 Agent 完成。
- 命令成功结果包含 `{ ok: true, dispatch: "direct" | "queued" }`；客户端必须以 `dispatch` 决定是否把消息加入聊天记录，不能只使用本地运行状态推断。
- `session.prompt.delete`: `sessionId` 和 `turnId`。只允许删除 `queued` 项；运行项、终态项和不存在的项返回结构化命令错误。
- 现有 `session.abort` 保留，用于不带新操作的手动停止；它不会删除待执行项，也不会自动启动待执行项。

### Snapshot and event

- `SessionSnapshot.queue` 必须包含该会话的完整服务端队列列表。
- 新增 `session.queue.updated` 服务端事件，payload 为 `{ sessionId, items }`，每次变更发送完整列表而不是增量操作。
- Web 客户端新增可选 `subscribeSessionQueueUpdates` 订阅；重连或打开会话时以 `SessionSnapshot.queue` 重建，事件只负责实时更新。
- 队列事件丢失时沿用现有快照重同步机制，不在前端补写队列。

## Commands

- Build: `npm run build --workspace @kiss-worker/protocol`
- Test: `npm run test --workspace @kiss-worker/server -- protocol`
- Lint: `npm run lint --workspace @kiss-worker/server`
- Format check: `npm run format:check --workspace @kiss-worker/server`

## Project Structure

- `packages/protocol/src/index.ts` → schema、共享类型和官方命令/事件联合类型
- `server/src/application/*` → 服务端命令目标使用的类型
- `web/src/client/agent-contract.ts` → Web 侧映射类型和客户端方法
- `server/tests/*`、`web/tests/*` → schema、命令和客户端契约测试

## Code Style

使用判别联合和完整字段校验，服务端边界只接收通过 schema 的数据：

```ts
export type SessionPromptMode = "queue" | "interrupt";

export const SessionPromptQueueItemSchema = strictObject({
  sessionId: SessionIdSchema,
  turnId: TurnIdSchema,
  message: Type.String({ minLength: 1, maxLength: 1_000_000 }),
  mode: Type.Union([Type.Literal("queue"), Type.Literal("interrupt")]),
  status: SessionPromptQueueStatusSchema,
  createdAt: Type.String({ minLength: 1, maxLength: 64 }),
  updatedAt: Type.String({ minLength: 1, maxLength: 64 }),
  errorMessage: Type.Optional(Type.String({ maxLength: 4096 })),
});
```

字段使用 camelCase；schema 使用仓库现有的 `strictObject`；不把数据库字段名泄漏到协议。

## Testing Strategy

- schema 测试覆盖合法项、非法 ID、空消息、超长消息、非法 mode/status。
- command union 测试覆盖 enqueue 的默认 mode 和 delete 命令。
- server event 测试覆盖完整队列快照和严格字段。
- NetworkAgentClient 测试覆盖快照映射、队列事件订阅、重连后重新得到队列。

## Boundaries

- Always：协议字段先定义再实现；输入在命令/网络边界校验；队列更新发送完整快照。
- Ask first：引入新的传输协议、改变现有命令语义、提交或推送代码。
- Never：把前端本地数组作为权威；通过队列事件执行消息内容；在协议层直接依赖 SQLite 或 Pi runtime。

## Success Criteria

- [ ] 服务端和 Web 编译时共享同一套队列类型。
- [ ] enqueue/delete 命令能被 schema 严格区分和校验。
- [ ] 快照和实时事件都能表达 queued/running/completed/failed/interrupted/unknown。
- [ ] 网络客户端断线重连后不依赖旧的前端队列状态。

## Open Questions

无产品层未决问题。服务端崩溃时正在执行项标记为 `unknown`，不自动重放；这是为避免 Agent 副作用重复执行的已确认实现假设。
