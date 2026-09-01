# Capability Map: Kiss Worker Complete Workbench

状态：代码实现完成；自动化验证通过，真实 EasyTier 跨公网拓扑与正式 macOS 发布验收待完成

## Outcome

将 Kiss Worker 完成为可长期使用的通用型个人 AI 工作台，优先服务 macOS 上的个人 AI 爱好者、知识工作者和学生；核心体验是低 API/token 消耗、高同轮 Prompt Cache 命中率、美观简洁，并可在本机或跨公网持续工作。

## Modules

| Module id              | Responsibility                                                                                                       | Depends on                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `workspace-foundation` | 补齐 Node Core、共享协议、SQLite、Pi 会话和现有基础能力，保持 Node Core 为唯一业务权威                               | —                                                               |
| `settings-completion`  | 完成设置页全部入口、子栏、控件、真实持久化和运行时生效，包括应用更新、托盘、反向代理、存储、迁移修复、调试和反馈入口 | `workspace-foundation`                                          |
| `os-manager`           | 提供接近个人系统管理员能力的文件、命令、应用、进程和系统交互                                                         | `workspace-foundation`                                          |
| `scheduled-automation` | 保存并执行定时自然语言指令，软件关闭后由后台服务保持可用，错过计划默认跳过                                           | `workspace-foundation`                                          |
| `model-gateway`        | 完成设置页中的 OpenAI-compatible 反向代理能力，并与 Pi 的单模型会话配置衔接                                          | `workspace-foundation`                                          |
| `internal-mcp`         | 在 Node Core 上提供额外 MCP 服务端口，仅供 Pi Agent 使用，统一暴露工作台、自动化和系统能力                           | `workspace-foundation`, `os-manager`, `scheduled-automation`    |
| `remote-control`       | 集成 `easytier-core`，通过免账号扫码配对支持跨公网、多对多设备和电脑端全部操作                                       | `workspace-foundation`, `os-manager`                            |
| `macos-host`           | 提供 macOS 开机自启、后台运行、托盘、窗口和 Node Core 生命周期管理                                                   | `workspace-foundation`, `remote-control`, `settings-completion` |
| `official-client`      | 完成 Scheduled、设置和远程控制界面，统一桌面 Web 与移动 Web/PWA，保持现有简洁视觉体系                                | `settings-completion`, `scheduled-automation`, `remote-control` |

## Build order

`workspace-foundation` → (`settings-completion`, `os-manager`, `scheduled-automation`) → `model-gateway` → (`internal-mcp`, `remote-control`) → (`macos-host`, `official-client`) → 全量验证与文档更新。

## Shared boundary rules

- Node Core 是会话、设置、模型、自动化、MCP、远程状态和事件的唯一业务权威。
- Pi Agent 是唯一执行后端；单个项目/会话可手动选择模型，但会话内不做模型路由或子智能体。
- 内置 MCP 只服务内部 Pi Agent；远程 Web/PWA 使用官方 HTTP JSON + WebSocket 协议，不通过外部 MCP 暴露业务。
- 不实现应用内权限系统；用户明确接受 AI 无人值守使用本机可访问文件、命令、网络和凭据。
- 远程控制仍必须有设备配对和连接认证，免账号不等于免认证；配对关系支持多对多。
- API key、OAuth token、MCP secret 和设备配对秘密不得进入 SQLite、Web Storage、日志、快照或会话文本。
- 当前版本号不变，允许内部破坏式变更；不新增兼容迁移层，数据迁移需求按现有项目规则处理。
- macOS 是本轮首要平台；Windows/Linux 不作为本轮验收目标。

## Settings inventory

设置页当前已发现的完整范围（12 个入口）：

- 用户界面：常规、行为、外观（主页/侧栏/对话页）、托盘。
- 模型：模型接入、反向代理。
- 环境：存储、环境完整性、迁移与修复、远程控制、调试、反馈。
- 所有当前显示为开发中、预览、演示或仅反馈的入口，都必须在 `settings-completion` 中转为真实可用行为，或明确收敛为已实现的只读状态页。

## Review gate

能力地图已由用户确认。每个模块的规格、实施任务和验收标准必须追溯到这里；未纳入本地图的新增能力需先更新地图和规格。
