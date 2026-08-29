# ADR-006：以 Node Core Service 取代 Qt/JSONL 业务链路

## Status

Accepted

## Date

2026-08-29

## Context

ADR-002 将 Pi SDK 放入 Node.js sidecar，避免 Qt 直接复制 Pi 命令行逻辑。随着会话、设置、模型和认证能力增长，业务请求实际需要经过 `Web → QWebChannel → C++ AgentBridge → JSONL → Node → Pi SDK`，响应再原路返回。

这使同一业务契约分散在 TypeScript、C++ 和 JSONL 三种表示中。Qt `AgentBridge` 同时负责应用存储、会话生命周期、输入校验、请求关联和 Pi 事件转换，已经超出桌面宿主边界。Web 又必须使用 QWebChannel adapter 重建 Promise 和事件语义，因而普通浏览器无法直接运行真实客户端。

Kiss Worker 还需要为未来基于 ZeroTier、Tailscale 或 EasyTier 的远程连接保留统一入口。本地 Qt WebView 与远程浏览器若使用不同业务协议，会继续制造功能分叉。

## Decision

将现有 Node sidecar 提升为可独立运行的 Node Core Service，并使其成为 Kiss Worker 的唯一业务权威。详细契约见 [SPEC-node-core-architecture.md](../../SPEC-node-core-architecture.md)。

1. Node Core 使用 TypeScript 模块化单体，在同一进程直接加载 Pi SDK。不保留 Pi worker、JSONL RPC 或 C++ Pi 转发。
2. Node 拥有会话、任务、设置、模型操作、状态快照和事件序列。Kiss Worker 元数据使用 SQLite；Pi Session、模型配置和凭据继续使用 Pi SDK 原生存储。
3. 官方客户端只使用一套私有 HTTP JSON + WebSocket 协议。HTTP 承载查询和幂等命令，WebSocket 承载服务器事件；契约由共享 TypeScript 运行时 schema 定义。
4. Web 从服务器快照初始化，再应用有序事件。发生断线、序列缺口或 Node 重启时重新拉取快照，不实现离线写入或 CRDT。
5. Node 在生产模式提供 Web 静态资源，本地 Qt WebView 和未来远程浏览器使用同一 Web 客户端和业务协议。
6. Qt 只保留窗口、托盘、Node 进程生命周期和少量原生能力。关闭窗口后 Qt/Node 继续在托盘运行；用户明确退出时 Qt 停止 Node。
7. Node 必须支持没有 Qt 的 headless 运行。默认只绑定 loopback；VPN 网卡绑定、本机确认的设备配对和撤销由下游 `remote-access` 模块单独规定。
8. 当前版本未稳定，完成功能对等后一次性移除旧 QWebChannel/JSONL 业务路径，不保留兼容层或 UI JSONC 数据迁移。

ADR-006 取代 ADR-002。ADR-001 的“UI 与 Pi 存储根隔离”继续有效，但 UI JSONC 由 Qt 读写的细节改为 Node/SQLite。ADR-004 的供应商激活语义和 ADR-005 的流式事件身份仍然有效，其中对 sidecar/Qt 传输的描述由本决策替换。

## Alternatives Considered

### 保留现有 Qt AgentBridge + JSONL sidecar

- 优点：无需重构已完成的本地流程。
- 缺点：同一契约继续在 TypeScript、C++ 和 JSONL 之间复制；远程 Web 还需要第二个后端 adapter。
- 拒绝：当前复杂度来自责任分散，继续增长 bridge 会放大该问题。

### 本地继续 QWebChannel，远程另加 HTTP/WebSocket

- 优点：本地代码改动较小。
- 缺点：官方客户端需要维护两套运行时协议、错误和测试 fixture，本地/远程行为必然分叉。
- 拒绝：违反单一业务路径和 One-Version Rule。

### Node Core 作为调度器，Pi 仍在 worker 子进程

- 优点：Pi 崩溃、泄漏或不可信插件可与 HTTP 服务隔离。
- 缺点：必须保留进程间协议、请求关联、恢复和双重状态机。
- 拒绝：尚无证据表明 Pi SDK 需要该级别的隔离；如未来有测量数据支持，可以再写新 ADR 拆分。

### 将核心业务放在 Web 或 Qt

- 优点：可减少一部分服务端类型和调用。
- 缺点：会产生多个权威状态，无法在多窗口、headless 和未来远程客户端之间保证一致。
- 拒绝：Node 是唯一权威边界已被确认。

## Consequences

- 业务与 Pi 实现集中在 TypeScript/JavaScript 生态，减少跨语言 DTO、回调适配和重复校验。
- 普通浏览器成为真实一等客户端；未来 VPN 远程访问不需要重写业务 adapter。
- Qt 代码和 Qt 专用测试大幅缩减，桌面壳可更容易适配其他平台或未来替换。
- Node 成为本地网络服务，即使只绑定 loopback 也必须实现启动凭据、Host/Origin 校验、边界 schema 和明确故障显示。
- SQLite 引入事务和幂等性唯一约束，同时增加一个需要打包、备份和测试的本地数据库。
- 当前未稳定版本将执行破坏式切换；旧 JSONC 数据保留在磁盘上但不再读取，旧业务协议不保留兼容代码。
- 只有当普通浏览器、Qt WebView、真实 Pi 和重连一致性测试全部通过后，才能删除旧链路。切换完成后不允许生产双路径。
