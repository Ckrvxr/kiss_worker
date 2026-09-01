# Spec: internal-mcp

状态：已确认；loopback MCP、鉴权和 typed tools 已实现
模块 ID：`internal-mcp`

## Objective

在 Node Core 上增加额外的 loopback MCP 服务端口，并将它作为 Pi Agent 的内部 MCP 加载项。它是 Pi 调用 Kiss Worker 能力的统一工具入口，不对其他 MCP 客户端公开。

## User-visible Contract

- Node 启动时创建内部 MCP server，端口和一次性连接凭据由 Node 管理；Pi session 初始化时使用同一配置接入。
- 暴露工作台状态、项目/文件、系统交互、定时任务和远程设备管理所需的 typed tools。
- 工具列表和参数 schema 稳定；工具结果有限长、可序列化并保留失败状态。
- 现有外部 MCP 管理能力仍保持独立，不把外部 MCP server 混入内部 server。

## Testing and Success Criteria

- [x] Node 启停、stateful Streamable HTTP、工具发现和工具调用已有集成测试；端口占用与真实 Pi session 连接待宿主环境验收。
- [x] 非内部来源无法通过缺少/错误 bearer 凭据调用；Pi extension 已注册 `kiss_worker_internal`。
- [x] 工具参数经过 typed application/platform port，结果限长并保留错误状态。

## Boundaries

- Always：仅 loopback；凭据不落盘；所有工具调用进入 application/platform port。
- Ask first：将 MCP 端口绑定到非 loopback 或向第三方公开。
- Never：让 MCP 绕过 Node Core 直接访问 SQLite、系统凭据或 Pi 私有对象。

## Remaining Environment Verification

Pi extension 与 MCP adapter 的接入代码已依据当前安装版本完成；真实 Pi session 启动后发现并调用工具仍需在完整桌面运行环境验收。
