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
                                                ├─ loopback internal MCP ── Pi extension
                                                └─ EasyTier runtime ── remote HTTP/WS
```

Node Core 是会话、设置、模型、技能、上下文、队列、MCP 和事件状态的唯一业务权威。Web UI 负责展示和短期交互状态；Qt 不转发业务请求，也不读写 SQLite、项目文件、Pi 文件或 MCP 配置。

## 模块职责

| 模块             | 当前职责                                                        | 不负责                             |
| ---------------- | --------------------------------------------------------------- | ---------------------------------- |
| Qt host          | Node 生命周期、窗口、托盘、文件夹选择和启动参数                 | 会话、模型、设置、Pi、SQLite 业务  |
| Web UI           | Home、Conversation、Settings、Capabilities，以及 HTTP/WS 客户端 | 直接访问文件系统、数据库或系统凭据 |
| Shared protocol  | TypeBox schema、命令、快照、事件和错误边界                      | 业务状态存储                       |
| Node application | 会话、模型、设置、技能、上下文、提示队列、计划、系统和远程编排  | 界面渲染                           |
| SQLite           | 会话索引、设置、运行态投影、队列、计划、设备和命令回执          | Pi 历史、API key、OAuth token      |
| Pi adapter       | Pi SDK 会话、模型、内置工具、技能和事件映射                     | Kiss Worker 应用元数据             |
| MCP service      | 外部 MCP 配置、状态、工具暴露、授权和审批；内置 MCP 系统工具    | 读取外部系统配置                   |
| System platform  | macOS 文件、目录、命令、打开目标和主机状态                      | Web 直接访问系统                   |
| Remote platform  | EasyTier 子进程、虚拟地址、配对设备和远程 HTTP/WS               | 云账号、中继和公网裸监听           |

## 上下文边界

Capabilities → Context 通过 Node Core 查询和修改 `~/.config/kiss_worker/AGENTS.md` 这一全局文件，并管理 Pi 提示词的模块级覆盖。全局 `AGENTS.md` 保留在 Kiss Worker 配置目录；覆盖内容使用 SQLite 专用设置项，不进入通用设置 snapshot。Node 通过 Pi SDK 动态构建并返回按 Pi 固定顺序划分的模块预览：`identity → tools → guidelines → documentation → append → project context → skills → cwd`；工具、Guidelines、项目上下文、Skills 和 cwd 仍由 Pi 运行时生成，只读展示。保存或还原后 Node 重载打开的 Pi session，Pi 的 `DefaultResourceLoader` 继续负责原生资源发现和组装，应用只在模块边界注入受控覆盖，不保存完整拼装后的 system prompt。

主要实现入口：[server/src/main.ts](../server/src/main.ts)、[server/src/application/](../server/src/application/)、[server/src/transport/http-server.ts](../server/src/transport/http-server.ts)、[server/src/transport/http/routes.ts](../server/src/transport/http/routes.ts)、[server/src/transport/openai-gateway-server.ts](../server/src/transport/openai-gateway-server.ts)、[server/src/pi/pi-sdk-adapter.ts](../server/src/pi/pi-sdk-adapter.ts)、[web/src/client/](../web/src/client/)、[web/src/ui/](../web/src/ui/) 和 [qt/src/main.cpp](../qt/src/main.cpp)。

## 状态和事件

客户端先通过 snapshot 初始化，再按 WebSocket `sequence` 应用服务端事件。检测到断线、序列缺口或 Node 重启时重新获取 snapshot；客户端不把本地猜测当作权威状态。

官方 HTTP 成功响应统一为 `{ data, meta: { requestId } }`，错误统一为 `{ error: { code, message, requestId } }`；WebSocket 事件保持独立的事件 envelope。命令通过共享 protocol 校验，并由 Node 保存幂等回执；`GET /api/commands/:clientCommandId` 提供回执查询，`accepted` 使用 202 并通过 `Location` header 指向查询地址，payload 冲突使用 409。命令确认只表示意图已接受，不代表 Agent 已完成；Agent 的流式事件、工具结构化结果和最终 settlement 由 Node 统一投影。

每个 session 同时最多执行一个 Agent prompt。普通运行中提交进入 SQLite 队列并按 FIFO 消费；interrupt 直接中断当前操作后执行新 prompt。停止、错误和启动恢复不会自动消费剩余队列；崩溃遗留的 running 项标记为 `unknown`，不自动重放。

## MCP 边界

MCP 配置写入应用专属 Pi 配置根目录的 `mcp.json`，运行时元数据缓存为 `mcp-cache.json`；凭据由系统 keyring 管理，不进入 SQLite、Web 存储、日志、快照或事件。MCP 支持 stdio 和 Streamable HTTP，网络地址只允许 HTTPS 或 loopback HTTP。

MCP 通过 Pi extension 接入现有会话。Capabilities → Tools 下分为 Internal tools 和 MCP；服务端负责配置校验、Server 开关、工具 exposure、授权和 approval，适配器负责实际连接与工具调用。

Node Core 还在随机 loopback 端口启动 Kiss Worker 专属 Streamable HTTP MCP。端口和高熵 bearer token 只通过当前 Node 进程环境传给 Pi extension；工具包含系统状态、目录/文件、无 shell 命令、打开目标、计划列表、创建计划和发送命名触发。该端口不监听局域网或公网。

## 自动化和远程边界

计划任务由 SQLite 保存，支持一次性、间隔、每日、每周和命名触发。时间任务由 Node Core runner 轮询并原子占用；命名触发由 HTTP command 或内置 MCP 精确匹配，多个任务可以绑定同一名称。每次执行创建记录并交给正常 Pi session；错过的时间默认跳过，不自动补偿或重试。

远程链路是 `easytier-core → Node Core remote HTTP/WS → 官方 Web/PWA`。Node 只绑定 EasyTier 虚拟 IP；设备先使用 5 分钟一次性二维码 token 配对，再使用 30 天 session token。设备关系、撤销和最后在线时间由 SQLite 保存；手机端不复制一套业务状态。EasyTier 不可用、未配置或监听失败时，状态明确显示为不可用/离线/错误，不回退到公网监听。

## 运行模式

- Qt 模式：Qt 启动 Node Core，再加载同一份官方 Web UI。
- headless 模式：Node Core 可脱离 Qt 运行，默认只监听 loopback。
- 浏览器开发模式：Web UI 通过 Node Core 的 HTTP/WS 连接；测试可注入 E2E client。

当前架构不包含云同步、账号、团队权限、应用内细粒度权限、离线业务写入或 CRDT。用户已明确允许本地 Pi 在当前用户权限下无人值守执行系统操作；远程入口仍必须通过 EasyTier 和已配对设备认证。新增跨层能力必须先更新共享 protocol 和对应 ADR。
