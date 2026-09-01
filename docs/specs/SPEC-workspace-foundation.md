# Spec: workspace-foundation

状态：已确认；协议、存储、Node Core 边界与现有功能回归已通过
模块 ID：`workspace-foundation`

## Objective

核对并补齐现有 Node Core、共享协议、SQLite、Pi 会话和已有界面能力，为新模块提供稳定的命令、快照、事件和存储边界；不改变 Node Core 唯一业务权威和 Pi 唯一执行后端。

## Scope

- 盘点现有“开发中/预览/mock”入口和缺失的 protocol、service、client adapter。
- 统一新增能力的 command envelope、错误语义、snapshot/event sequence 和幂等回执。
- 扩展 SQLite 权威存储，按当前版本直接创建新结构，不添加旧数据迁移层。
- 保持会话、队列、模型、技能、MCP 和上下文的现有行为不回归。

## Testing and Success Criteria

- [x] 新命令和事件都有 TypeBox schema、输入/输出类型和边界测试。
- [x] 重复命令 ID 与相同 payload 幂等，payload 冲突拒绝。
- [x] 现有 `npm test --workspaces`、`npm run lint` 和 `npm run build` 通过。
- [x] 旧功能测试保持通过，新增能力可在没有 Qt 的 headless Node Core 中验证。

## Boundaries

- Always：复用现有 service、storage port 和 event broadcaster；不复制 Pi 历史到 SQLite。
- Ask first：改变现有命令语义、数据库版本或删除旧协议路径。
- Never：让 UI 成为权威状态；新增第二套业务传输协议；写入凭据。

## Open Questions

无产品未决项；具体缺口以代码、测试和本活动规格核对后拆成任务。
