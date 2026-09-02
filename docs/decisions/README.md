# 架构决策记录

ADR 是不可替代的历史记录，不等同于当前使用说明。当前实现和约束见 [架构](../architecture.md) 与 [约束和标准](../constraints-and-standards.md)。

| ADR                                                        | 主题                                    | 状态                            |
| ---------------------------------------------------------- | --------------------------------------- | ------------------------------- |
| [001](ADR-001-separated-storage-roots.md)                  | UI 与 Pi 存储根隔离                     | 部分被 006 取代                 |
| [002](ADR-002-node-sidecar-pi-sdk.md)                      | Node sidecar 使用系统 Pi SDK            | 被 006 取代                     |
| [003](ADR-003-web-i18n.md)                                 | Web 与原生文案的轻量 i18n               | 已接受                          |
| [004](ADR-004-model-provider-activation.md)                | 模型供应商按需激活                      | 已接受                          |
| [005](ADR-005-conversation-stream-identity.md)             | 对话流稳定身份与 reducer                | 已接受，传输细节由 006/008 补充 |
| [006](ADR-006-node-core-service.md)                        | Node Core 作为唯一业务权威              | 已接受，当前实现                |
| [007](ADR-007-pi-built-in-tool-settings.md)                | Pi 内置工具管理                         | 已接受                          |
| [008](ADR-008-conversation-tool-payload-and-settlement.md) | 工具数据保真和回合收敛                  | 已接受                          |
| [009](ADR-009-mcp-isolation-and-management.md)             | MCP 配置、凭据和审批边界                | 已接受，当前实现                |
| [010](ADR-010-context-management.md)                       | Node Core 统一管理全局上下文            | 已接受，当前实现                |
| [011](ADR-011-scheduled-trigger-automation.md)             | Node Core 负责计划与命名触发自动化      | 已接受，当前实现                |
| [012](ADR-012-internal-mcp-and-easytier-remote.md)         | 内部 MCP 与 EasyTier 远程复用 Node Core | 已接受，当前实现                |
| [013](ADR-013-official-http-contract.md)                   | 统一官方 HTTP 响应契约                  | 已接受，增量实施                |
| [014](ADR-014-kiss-identity-and-storage-roots.md)          | Kiss 产品标识与 beta 存储根             | 已接受，当前实现                |
