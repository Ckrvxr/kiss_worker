# ADR-009：MCP 配置隔离与应用内管理

## Status

Accepted; current implementation

## Date

2026-09-01

## Context

Kiss Worker 需要让用户管理 MCP Server、工具暴露、授权和审批，但不能因为接入 MCP 而读取或修改系统 Pi、Codex 或项目目录中的外部配置，也不能把 bearer token、OAuth secret 或请求头凭据写入应用数据库和 Web 状态。

## Decision

1. MCP 配置只写入应用专属 Pi 配置根目录的 `mcp.json`，元数据缓存写入同目录的 `mcp-cache.json`。
2. MCP 凭据使用系统 keyring 管理；snapshot、事件、日志、SQLite、Web Storage 和 Session 文本只允许出现脱敏状态和数量信息。
3. Node Core 负责配置 schema 校验、启用状态、工具 exposure、授权命令和 approval 决策；Pi MCP adapter 负责实际连接、发现和工具调用。
4. 支持 stdio 和 Streamable HTTP。HTTP Server URL 只允许 HTTPS 或 loopback HTTP，URL 不得携带用户信息。
5. Web UI 在 Capabilities → Tools 下区分 Internal tools 和 MCP；MCP Server 和工具的状态以 Node snapshot/event 为准。
6. MCP extension 通过每个 Pi 会话的事件总线向 Node 报告状态和 approval。Kiss Worker 默认自动放行 MCP 工具调用；设置 `KISS_WORKER_MCP_APPROVAL_MODE=prompt` 后才进入应用内审批队列，队列超时拒绝。
7. MCP 新增和编辑使用单服务 JSON 文档；Node 在 `mcp.server.replace-json` 边界校验单个服务，保存时自动合并进 `mcpServers`，并将请求头、环境变量、OAuth secret 和 Bearer token 脱敏后保存。快照为每个服务返回可复制的脱敏 JSON。

## Alternatives Considered

### 复用系统 Pi 或项目 MCP 配置

- 拒绝：会破坏 Kiss Worker 的应用数据隔离，并可能读取用户未授权的 Server 或凭据。

### 将 MCP 凭据写入 SQLite 或 Web Storage

- 拒绝：这些位置不适合作为敏感凭据存储，且会扩大备份、日志和跨客户端泄露面。

### 在 Kiss Worker 内重新实现 MCP 协议

- 拒绝：连接、OAuth 和工具生命周期应由固定版本的 Pi MCP adapter 负责，应用只维护自己的管理边界。

## Consequences

- MCP 的配置和运行状态属于 Node Core；Qt 不增加 MCP 业务 bridge。
- 需要持续验证 Pi MCP adapter 升级后的事件、授权和工具结果映射。
- 用户删除 MCP Server 时必须同时清理应用配置和 keyring 中对应凭据。
- 远程 MCP、非 loopback 明文 HTTP 和跨项目共享配置不属于当前能力。
