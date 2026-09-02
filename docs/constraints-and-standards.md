# Kiss Worker 约束与标准

状态：当前规范（2026-09-01 按工作区代码和测试核对）

本文集中记录不应被普通功能变更悄悄改变的门限、限制和安全边界。当前行为细节见 [架构](architecture.md)；存储细节见 [数据与配置管理](data-and-config-management.md)。

## 平台和版本

- 当前开发和支持平台为 macOS；Qt 架构目标可跨平台，但 Windows/Linux 尚未作为发布平台验证。
- Node.js 主版本必须 `>=24`；Qt 需要 `>=6.9`，构建依赖 CMake、npm 和 Go Task。
- 环境完整性检查固定验证 `node`、`pi`、`rg` 和 `fd`；Node 主版本低于 24 失败，其余命令必须可执行。
- 当前没有正式 bundle、签名、App Sandbox、安装或发布流程。

## 窗口和响应式门限

- Qt 窗口最小尺寸为 `400 × 400px`，默认尺寸为 `1280 × 860px`。
- 宽度 `>=600px` 使用完整侧栏；`500–599px` 强制图标侧栏；`400–499px` 使用固定顶栏。
- `400px` 是 UI 根容器的最小宽度；不得用整体缩放替代响应式布局，也不得隐藏发送、会话切换或 Settings 等核心入口。
- 窄屏下正文、composer、设置详情和工具结果必须保持可读，不能产生横向溢出或不可达的核心操作。

## 网络和协议

- Node Core 本地入口默认只监听 `127.0.0.1`；远程入口只在 EasyTier 虚拟 IP 上监听，并要求已配对设备认证，不开放公网裸端口。
- 业务请求只走 HTTP JSON + WebSocket；QWebChannel 只保留 `nativeShell` 原生能力。
- 官方 `/api/*` HTTP 成功响应统一为 `{ data, meta.requestId }`，错误统一为 `{ error: { code, message, requestId } }`；OpenAI Gateway、MCP 和 WebSocket 保持各自标准协议。
- 所有外部输入在 protocol 或应用边界校验；API 不返回 Pi SDK 对象、SQLite 行、本地密钥或内部堆栈。
- snapshot 是初始化权威，事件按 sequence 处理；断线、缺口和重启必须重新同步。
- 远程设备使用 5 分钟一次性 pairing token 和 30 天 session token；撤销后立即拒绝业务 API 和 WebSocket。

## 凭据和文件安全

- API key、OAuth token 和 MCP secret 不得写入 SQLite、Web Storage、普通日志、事件、快照或 Session 文本。
- Pi 配置、模型和认证保持 Pi 原生格式；Kiss Worker 应用状态使用 SQLite，不重新读取系统 Pi/Codex 配置。
- MCP 配置只使用应用专属目录；stdio 的命令和参数必须经过边界校验，Streamable HTTP 只允许 HTTPS 或 loopback HTTP，URL 不得包含凭据。
- 删除会话时，应用会话目录内的 `.jsonl` 必须先移动到系统回收站；不直接永久删除用户文件，也不处理会话根目录外的路径。

## 状态和并发

- SQLite 是会话索引、设置、运行态投影、队列和命令回执的权威存储。
- 每个 session 同时最多一个 Agent prompt；普通队列严格 FIFO，只有正常完成才继续下一项。
- interrupt 不把新 prompt 写入普通队列；手动停止、错误和服务重启不自动执行剩余 queued 项。
- 启动时遗留 `running` 队列项转为 `unknown`，不自动重放可能产生副作用的操作。
- 相同 `clientCommandId` 和相同 payload 必须幂等；相同 ID 搭配不同 payload 必须拒绝。
- 计划时间支持 once、interval、daily、weekly；命名 trigger 精确匹配并由 SQLite 原子占用，同一任务不能被并发重复执行。

## 数据版本和兼容

- `app_schema` 版本不匹配时拒绝启动，旧文件保留，不自动迁移或覆盖；已知当前版本的新增功能表缺失时，只补齐空表和索引，不改写既有会话、设置或历史数据。
- 当前版本不读取或迁移旧 JSON/JSONC UI 数据。
- 在版本号不变期间允许直接进行破坏式内部变更；新增迁移或兼容层必须先形成独立决策和回滚测试。

## 已知限制

当前不承诺远程仓库、云同步、账号、团队权限、应用内细粒度权限、离线业务写入、自动重试、跨会话队列、EasyTier 二进制自动下载或正式发布流程。计划任务、能力页 combo/analysis、统计页本地套餐、完整设置持久化、反向代理状态、系统操作和远程设备管理均已有对应 Node/Web/Qt 实现；未安装 EasyTier 时远程功能保持明确不可用。

## 文档和变更标准

- 活动规范必须包含状态、核对日期、适用范围和可验证的源码/测试入口。
- 重要架构、协议、数据安全和依赖选择写入 ADR；旧 ADR 只能标记 superseded/deprecated，不直接删除。
- 已完成计划进入 `docs/archive/tasks/`；同一主题只保留一份活动计划。
- 代码变更、测试命令和文档状态必须在同一变更中保持一致；未验证的内容不得标记为已实现。

## 验证入口

- 运行时和启动边界：[server/src/main.ts](../server/src/main.ts)、[server/src/transport/http-server.ts](../server/src/transport/http-server.ts)、[server/src/transport/http/routes.ts](../server/src/transport/http/routes.ts)。
- 协议和命令边界：[packages/protocol/src/index.ts](../packages/protocol/src/index.ts)。
- 窗口和响应式：[qt/src/main.cpp](../qt/src/main.cpp)、[web/src/ui/styles/global.css](../web/src/ui/styles/global.css)。
- 队列、计划和 MCP：`server/tests/session-queue-service.test.ts`、`server/tests/scheduled-task-service.test.ts`、`server/tests/internal-mcp-server.test.ts`、`server/tests/mcp-service.test.ts`、`web/tests/capabilities-view.test.tsx`。
- 完整检查：`task test`、`npm run lint`、`npm run format:check`。
