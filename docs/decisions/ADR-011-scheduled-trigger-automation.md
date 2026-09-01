# ADR-011：Node Core 负责计划与命名触发自动化

## Status

Accepted; current implementation

## Date

2026-09-01

## Context

用户需要把一段自然语言指令保存为可长期运行的自动化。自动化既要支持时间计划，也要支持外部事件或 Pi 通过一个稳定名称触发；页面关闭时仍应继续工作，且不能因为轮询或重复请求而重复执行同一时间点。

## Decision

1. 计划任务和执行记录由 Node Core 的 SQLite 存储负责，Web 只通过 protocol 命令和 snapshot/event 管理。
2. 时间计划只提供 once、interval、daily、weekly；runner 每 15 秒轮询到期任务，使用条件更新原子占用，错过的时间不补执行。
3. 命名触发使用 `scheduled-task.trigger` 命令和 `trigger` 计划类型。触发名称按 trim 后的完整字符串精确匹配；一个名称可以绑定多个任务。
4. 命名触发使用独立的 SQLite 条件占用，并把 `lastExecutionStatus` 置为 `running`，因此并发触发不会重复占用同一任务；成功后触发任务保持 active。
5. 每次执行都创建独立记录，并通过现有 session service 创建 Pi session；不引入自动重试、模型路由、子智能体或多步骤 workflow。

## Alternatives Considered

### 只支持 cron/时间表达式

- 拒绝：无法表达资料更新、外部 webhook 或 Pi 事件等非时间触发；命名触发更适合当前最小依赖目标。

### 由浏览器定时执行

- 拒绝：关闭页面、休眠或移动端断线会让自动化失效，且无法形成单一权威状态。

### 用进程内 Set 去重

- 拒绝：重启或并发请求会丢失去重边界；SQLite 条件更新能同时完成持久化和原子占用。

## Consequences

- Pi 可以通过内置 MCP 发送命名触发，官方 Web 也提供触发型任务的直接测试入口。
- 触发名称不是任意代码，不会被当作 shell 或表达式执行；具体事件源只需在 Node command 边界调用同一 trigger 入口。
- 启动恢复会把遗留执行标成 `unknown`；一次性任务进入 `error`，周期与命名触发任务保留后续执行能力。恢复不会重放遗留执行，避免重复副作用。
