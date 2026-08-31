# Capability Map: Session Prompt Queue

## Outcome

让同一个会话在 Agent 运行期间仍可继续输入操作，并由服务端统一维护待执行队列：空闲消息直发，运行中支持 FIFO 排队或打断直发；支持删除待执行项，以及页面切换、重连、停止和服务端重启后的保留与恢复。

## Modules

| Module id                    | Responsibility                                                                    | Depends on                                            |
| ---------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `prompt-queue-contract`      | 定义队列项、模式、状态、快照、实时事件和命令的共享协议                            | —                                                     |
| `prompt-queue-storage`       | 在 SQLite 中保存会话队列项，提供原子入队、删除、状态迁移和恢复查询                | `prompt-queue-contract`                               |
| `prompt-queue-orchestration` | 服务端按会话串行执行队列，处理 FIFO、直发/打断、停止后的保留和 Agent 生命周期     | `prompt-queue-contract`, `prompt-queue-storage`       |
| `prompt-queue-ui`            | 发送框模式切换、运行中继续输入、队列状态展示、删除待执行项和断线/切页后的状态恢复 | `prompt-queue-contract`, `prompt-queue-orchestration` |

## Build order

`prompt-queue-contract` → `prompt-queue-storage` → `prompt-queue-orchestration` → `prompt-queue-ui`

## Shared boundary rules

- 服务端 SQLite 是队列的唯一权威；前端只提交命令并渲染服务端快照/事件。
- 一个会话同一时刻最多执行一个 Agent 操作；不同会话的现有并发语义保持不变。
- 只有运行中的普通提交会产生服务端 queued 项；打断提交直接执行且不落队列，停止或错误不会自动消费剩余项。
- 队列项使用已有 `turnId` 作为跨客户端稳定标识，避免再引入无法关联 Agent 事件的第二个 ID。
- 本次不引入拖拽排序、并行执行、跨会话队列或自动重试；执行失败只标记失败并继续后续项。

## Review gate

此文件需要先确认模块边界和构建顺序；确认后再分别写各模块规格、实施计划和任务清单。
