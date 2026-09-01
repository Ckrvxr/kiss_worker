# Kiss Worker 架构

状态：当前实现（2026-09-01 按工作区代码核对）

本文是当前运行时架构的唯一活动说明。界面原型、模块拆分和实施过程记录见 [归档](archive/README.md)；架构取舍见 [ADR 索引](decisions/README.md)。

## 运行时拓扑

```text
Qt Desktop Host
  ├─ 启动/停止 Node Core
  ├─ WebEngine 窗口、托盘和原生能力
  └─ QWebChannel: 仅 nativeShell
          │ 承载
          ▼
Official Web UI ── HTTP JSON + WebSocket ── Node Core
                                                ├─ application services
                                                ├─ command/query/event boundaries
                                                ├─ SQLite application state
                                                ├─ Pi SDK adapter ── Pi SDK
                                                └─ MCP adapter extension
```

Node Core 是会话、设置、模型、技能、上下文、队列、MCP 和事件状态的唯一业务权威。Web UI 负责展示和短期交互状态；Qt 不转发业务请求，也不读写 SQLite、项目文件、Pi 文件或 MCP 配置。

## 模块职责

| 模块             | 当前职责                                                        | 不负责                             |
| ---------------- | --------------------------------------------------------------- | ---------------------------------- |
| Qt host          | Node 生命周期、窗口、托盘、文件夹选择和启动参数                 | 会话、模型、设置、Pi、SQLite 业务  |
| Web UI           | Home、Conversation、Settings、Capabilities，以及 HTTP/WS 客户端 | 直接访问文件系统、数据库或系统凭据 |
| Shared protocol  | TypeBox schema、命令、快照、事件和错误边界                      | 业务状态存储                       |
| Node application | 会话、模型、设置、技能、上下文、提示队列和 MCP 编排             | 界面渲染                           |
| SQLite           | 会话索引、设置、运行态投影、队列和命令回执                      | Pi 历史、API key、OAuth token      |
| Pi adapter       | Pi SDK 会话、模型、内置工具、技能和事件映射                     | Kiss Worker 应用元数据             |
| MCP service      | 应用专属 MCP 配置、状态、工具暴露、授权和审批                   | 读取系统或项目外部 MCP 配置        |

## 上下文边界

Capabilities → Context 通过 Node Core 查询和修改 `~/.config/kiss_worker/AGENTS.md` 这一全局文件，并管理 Pi 提示词的模块级覆盖。全局 `AGENTS.md` 保留在 Kiss Worker 配置目录；覆盖内容使用 SQLite 专用设置项，不进入通用设置 snapshot。Node 通过 Pi SDK 动态构建并返回按 Pi 固定顺序划分的模块预览：`identity → tools → guidelines → documentation → append → project context → skills → cwd`；工具、Guidelines、项目上下文、Skills 和 cwd 仍由 Pi 运行时生成，只读展示。保存或还原后 Node 重载打开的 Pi session，Pi 的 `DefaultResourceLoader` 继续负责原生资源发现和组装，应用只在模块边界注入受控覆盖，不保存完整拼装后的 system prompt。

主要实现入口：[server/src/main.ts](../server/src/main.ts)、[server/src/application/](../server/src/application/)、[server/src/transport/http-server.ts](../server/src/transport/http-server.ts)、[server/src/pi/pi-sdk-adapter.ts](../server/src/pi/pi-sdk-adapter.ts)、[web/src/client/](../web/src/client/)、[web/src/ui/](../web/src/ui/) 和 [qt/src/main.cpp](../qt/src/main.cpp)。

## 状态和事件

客户端先通过 snapshot 初始化，再按 WebSocket `sequence` 应用服务端事件。检测到断线、序列缺口或 Node 重启时重新获取 snapshot；客户端不把本地猜测当作权威状态。

命令通过共享 protocol 校验，并由 Node 保存幂等回执。命令确认只表示意图已接受，不代表 Agent 已完成；Agent 的流式事件、工具结构化结果和最终 settlement 由 Node 统一投影。

每个 session 同时最多执行一个 Agent prompt。普通运行中提交进入 SQLite 队列并按 FIFO 消费；interrupt 直接中断当前操作后执行新 prompt。停止、错误和启动恢复不会自动消费剩余队列；崩溃遗留的 running 项标记为 `unknown`，不自动重放。

## MCP 边界

MCP 配置写入应用专属 Pi 配置根目录的 `mcp.json`，运行时元数据缓存为 `mcp-cache.json`；凭据由系统 keyring 管理，不进入 SQLite、Web 存储、日志、快照或事件。MCP 支持 stdio 和 Streamable HTTP，网络地址只允许 HTTPS 或 loopback HTTP。

MCP 通过 Pi extension 接入现有会话。Capabilities → Tools 下分为 Internal tools 和 MCP；服务端负责配置校验、Server 开关、工具 exposure、授权和 approval，适配器负责实际连接与工具调用。

## 运行模式

- Qt 模式：Qt 启动 Node Core，再加载同一份官方 Web UI。
- headless 模式：Node Core 可脱离 Qt 运行，默认只监听 loopback。
- 浏览器开发模式：Web UI 通过 Node Core 的 HTTP/WS 连接；测试可注入 E2E client。

当前架构不包含远程访问、云同步、账号、团队权限、离线写入或 CRDT。新增跨层能力必须先更新共享 protocol 和对应 ADR。
