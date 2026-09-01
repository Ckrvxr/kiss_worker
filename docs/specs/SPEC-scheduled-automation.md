# Spec: scheduled-automation

状态：已确认；代码实现（2026-09-01）
模块 ID：`scheduled-automation`

## Objective

让用户保存一段自然语言指令并按时间计划执行。计划由 Node Core 在后台负责，不依赖 Web 页面或当前会话是否打开。

## User-visible Contract

- 支持一次性、间隔、每日、每周计划和命名触发，时间按本机时区解释；界面可创建、编辑、暂停、恢复、删除、立即运行和发送触发。
- 每次触发创建可追踪的执行记录，并使用用户选择的项目目录和模型配置启动 Pi prompt。
- 软件关闭或休眠错过计划时默认跳过；恢复后仍保留计划和执行历史。
- 不做复杂多步骤 workflow、不做模型路由、不做自动补偿重试。

## Testing and Success Criteria

- [x] 计划解析、下一次运行时间、暂停/恢复、错过处理和命名触发有确定性单元测试。
- [x] SQLite 持久化、后台 runner、原子占用和 Pi session 执行有集成测试。
- [x] Scheduled 页面可完成完整 CRUD、显示下一次运行和最近结果，且与服务端 snapshot/event 一致。

## Boundaries

- Always：计划和执行记录由 SQLite 权威保存；触发命令幂等；同一会话沿用现有串行执行语义。
- Ask first：改变默认错过策略、引入自动重试或让计划并行执行同一会话。
- Never：把计划只存浏览器；页面关闭就停止 runner；把失败显示为成功。

## Open Questions

无产品未决项；触发名通过 HTTP command 或内置 MCP 精确匹配，具体周期表达式选择以最少依赖、可读 UI 和当前本地时区为准。
