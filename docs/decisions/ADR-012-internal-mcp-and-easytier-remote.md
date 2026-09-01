# ADR-012：内部 MCP 与 EasyTier 远程复用 Node Core

## Status

Accepted; current implementation

## Date

2026-09-01

## Context

Pi Agent 需要调用 Kiss Worker 的系统操作和自动化能力；手机又需要在没有云账号的情况下跨公网访问同一套官方工作台。两条链路都必须经过 Node Core，不能让 Qt 或 Web 直接访问 SQLite、Pi 文件、系统凭据或操作系统。

## Decision

1. Node Core 启动随机 loopback 端口的 Streamable HTTP MCP，并生成高熵 bearer token。启动信息只通过当前进程环境交给 Kiss Worker 的 Pi extension，外部 MCP 客户端没有该凭据。
2. 内部 MCP 暴露系统状态、目录/文件、无 shell 命令、打开目标、计划列表、创建计划、立即运行和命名触发；所有实现复用 application port。
3. 远程链路由 `easytier-core` 子进程提供虚拟网络，Node 仅在虚拟 IP 上监听官方 HTTP/WS。远程设备先消费 5 分钟一次性 pairing token，再得到 30 天 session token；SQLite 只保存哈希和设备状态。
4. 远程 PWA 通过 `/pair#token=...` 完成配对后，复用同一个 `NetworkAgentClient`、snapshot/event 和 command 协议；令牌放在 URL fragment 中，避免进入 HTTP 访问日志；不复制远程业务状态，不引入云中继或账号系统。
5. EasyTier 网络密钥不放入 SQLite、Web Storage、日志或二维码，当前从 `KISS_WORKER_EASYTIER_NETWORK_SECRET` 进程环境读取；未配置/不可用时远程服务不启动。

## Alternatives Considered

### 让 Qt 转发远程业务请求

- 拒绝：会复制协议和状态边界，使桌面与移动端行为分叉；Qt 只负责宿主生命周期。

### 直接把 Node 监听到公网

- 拒绝：扩大攻击面且无法形成设备撤销边界；EasyTier 虚拟网络和设备认证是本项目的远程入口。

### 复用外部 MCP 配置

- 拒绝：内部工具必须属于当前 Kiss Worker，并且不能读取系统 Pi、Codex 或项目外部的 MCP 配置。

## Consequences

- 本地系统操作按用户决定在当前用户权限下无人值守执行，但仍有参数、路径、超时和输出大小边界。
- 远程功能需要用户自行提供 EasyTier Core 二进制和网络密钥；本轮不自动下载或打包二进制，也不做跨公网真实拓扑的 CI 测试。
- 设备撤销后业务 HTTP 和 WebSocket 都会被拒绝；PWA 重载依靠 HttpOnly session cookie，不把 session token 写入 Web Storage。
