# Implementation Plan: MCP Integration

## Overview

在 Kiss Worker 中接入 MCP，并在“能力 / 工具”下提供“MCP”和“内部工具”两个子栏。MCP 运行时复用固定版本的 `pi-mcp-adapter`，Node Core 负责应用专属配置、凭据引用、状态桥接和审批，Web UI 负责 Server、工具暴露和授权管理。

## Architecture Decisions

1. MCP Server 配置只使用应用专属 Pi 配置根目录，不读取系统 Pi、Codex 或项目外部 MCP 配置。
2. `pi-mcp-adapter` 作为 Pi extension 加载，避免在 Kiss Worker 内重复实现 MCP 协议、stdio、Streamable HTTP 和 OAuth。
3. Server 配置与运行状态分离：配置持久化，连接状态由活动 Session 通过事件广播；“已配置”不等于“已连接”。
4. 凭据不进入 SQLite、Web snapshot 或日志；Web 只接收脱敏状态和凭据是否存在。
5. MCP 工具默认使用 proxy 暴露；工具级 direct/include/exclude 和审批由服务端校验并透传到适配器。
6. 无法获得 Web 审批时 fail closed，不能因为当前服务端没有 TUI 而放行高风险工具。

## Task List

### Phase 1: Contract and safe configuration

- [x] Define MCP protocol types, configuration schema, snapshots, events and commands.
- [x] Implement app-owned MCP config store with atomic writes, strict validation and secret redaction.
- [x] Add adapter bootstrap and a Pi extension bridge for status and approval events.

### Checkpoint: Runtime foundation

- [x] Config store tests cover stdio/HTTP validation, path limits, redaction and atomic persistence.
- [x] Adapter can be loaded by an app-owned Pi Session without reading system config.
- [x] Runtime status and approval events have typed server contracts.

### Phase 2: Server integration

- [x] Add MCP snapshot, mutation and reconnect commands to Node Core.
- [x] Reload active Pi Sessions after configuration changes with serialized per-session refresh.
- [x] Add OAuth/credential lifecycle and safe error mapping.

### Checkpoint: Server behavior

- [x] Server tests cover CRUD, enable/disable, tool exposure, authorization state, reload and approval denial.
- [x] No secret value appears in snapshots, errors, logs or events.

### Phase 3: Web management UI

- [x] Split the existing tools panel into MCP and internal-tools subtabs.
- [x] Add responsive MCP Server list, add/edit dialog, status, auth, reconnect and delete flows.
- [x] Add tool catalog and per-tool exposure controls with accessible confirmations.

### Phase 4: Verification and documentation

- [x] Run focused tests, full tests, build, lint and format checks.
- [x] Verify the page in a real browser at desktop and narrow widths.
- [x] Update MCP ADR and user-facing configuration documentation.

## Risks and Mitigations

| Risk                                                     | Impact | Mitigation                                                                                            |
| -------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------- |
| stdio config can execute local commands                  | High   | Explicit warning, strict command/argument limits, disabled-by-default new servers, audit-safe errors  |
| HTTP URL can target local/private services               | High   | Validate scheme and host policy before connection; no blind server-side fetch from arbitrary UI input |
| Adapter approval TUI is unavailable in headless SDK mode | High   | Bridge approval requests to Web and deny when no decision arrives                                     |
| Tool catalog changes while a Session reloads             | Medium | Treat adapter snapshots as untrusted, serialize reloads, refresh catalog after status changes         |
| Adapter package/API changes                              | Medium | Pin exact version and keep all adapter access behind one bridge module                                |

## Verification Commands

- Focused server tests: `npm run test --workspace @kiss-worker/server -- mcp`
- Focused web tests: `npm run test --workspace @kiss-worker/web -- mcp`
- Build: `npm run build`
- Lint: `npm run lint`
- Format: `npm run format:check`
- Full tests: `task test`
- Browser flow: `npm run test:e2e --workspace @kiss-worker/web`

## Open Questions

无。实现按用户已确认的完整版范围推进；commit、push 仍需用户单独授权。
