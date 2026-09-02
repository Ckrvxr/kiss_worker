# ADR-013：统一官方 HTTP 响应契约

## Status

Accepted; incremental rollout

## Date

2026-09-01

## Context

Node Core 的官方查询接口此前直接返回各自的 payload，客户端因此需要为每个请求猜测响应形状；错误处理和 command receipt 查询也缺少统一边界。WebSocket 事件、OpenAI-compatible Gateway 和 MCP 使用各自的标准协议，不能被官方 HTTP envelope 强行覆盖。

## Decision

1. 官方 HTTP 成功响应统一为 `{ data, meta: { requestId } }`；请求体不增加额外的 `data` 包装。
2. 官方 HTTP 错误统一为 `{ error: { code, message, requestId } }`。未知异常只返回公共 `INTERNAL_ERROR`，不返回内部异常消息、堆栈或凭据。
3. `packages/protocol` 中的 TypeBox schema 是 envelope 和业务 payload 的唯一契约；Web client 只在网络边界解包，并继续对业务 payload 做 schema 校验。
4. Command 继续使用 CQRS-lite 的 receipt 语义，receipt 统一使用 `status` 和 `stateRevision` 字段；新增受认证保护的 `GET /api/commands/:clientCommandId` 状态查询；`accepted` 使用 HTTP 202，并通过 `Location` header 指向该状态查询，幂等 payload 冲突使用 HTTP 409。
5. WebSocket 事件、OpenAI Gateway 的 `/v1/*`、以及 MCP Streamable HTTP/JSON-RPC 不使用 Kiss Worker HTTP envelope。
6. 本轮保留现有 `/api/*` 路径作为实施中的路径；是否切换到 `/api/v1/*` 及是否提供兼容别名，作为下一步发布边界单独确认，不在未确认时偷偷引入第二套路由。

## Alternatives Considered

### 每个 endpoint 保留独立成功 payload

- 拒绝：客户端需要维护大量重复 DTO 和特殊分支，request correlation 也无法形成统一约定。

### 将请求体也包装成 `{ data: ... }`

- 拒绝：增加无业务价值的嵌套，并扩大现有 command、查询和客户端的破坏范围。

### 在 WebSocket、Gateway 或 MCP 中复用同一 envelope

- 拒绝：这些协议由各自标准定义，强行包装会破坏第三方客户端和协议语义。

## Consequences

- 现有官方 HTTP body 是破坏式变化；同版本内部调用方必须同时迁移，当前规则不增加兼容迁移层。
- 所有新的官方 HTTP route 必须声明 envelope response schema，并通过 request ID 返回可关联的成功/错误结果。
- command receipt 的存储仍不会保存 volatile API key；状态查询只返回已持久化的安全结果。202 响应可由标准 `Location` header 继续查询，不再额外复制一份 status URL 到业务 payload。
- `/api/v1` 的路径版本化仍需要在对外发布前明确选择，避免同时维护两套业务传输协议。
