# Spec: Complete Personal AI Workbench

状态：已确认；代码实现（2026-09-01）；自动化验证通过，真实 EasyTier 拓扑与正式 macOS 发布验收待完成
能力地图：[CAPABILITY-MAP-workbench.md](../capability-maps/CAPABILITY-MAP-workbench.md)

## Objective

把 Kiss Worker 完成​​为一个可长期使用的通用型个人 AI 工作台，面向个人 AI 爱好者、知识工作者和学生。用户从一个项目目录和一句自然语言指令开始工作；Pi Agent 负责执行，Node Core 负责权威状态，Qt 负责 macOS 宿主，官方 Web UI 同时服务桌面和移动 PWA。

本轮成功不以“页面存在”为标准，而以每个可见入口都能执行真实行为、状态可恢复、端到端路径可验证为标准。

## Assumptions

1. 首要平台是 macOS；Node.js `>=24`、Qt `>=6.9` 和当前 npm workspace 版本保持不变。
2. Pi Agent 继续是唯一 Agent 执行后端；项目/会话可手动选择模型，会话内固定一个模型，不做路由和子智能体。
3. Node Core 继续是唯一业务权威；Web/PWA 和 Qt 不直接访问 SQLite、Pi 数据或系统凭据。
4. 用户接受 AI 无人值守使用当前用户可访问的文件、命令、网络和本机凭据；本轮不实现应用内权限系统。
5. 远程控制不引入云账号，但仍使用设备配对凭据保护跨公网连接。
6. 当前版本号不变，按项目规则允许内部破坏式变更，不做旧 UI JSON/JSONC 数据迁移。

## Tech Stack

- Node.js/TypeScript ESM，Pi SDK `0.84.3`，Fastify `5.12.1`，TypeBox `1.3.7`。
- Solid.js `1.9.15`、Vite `8.2.2`、TypeScript `7.0.2`。
- C++20、Qt 6.9+、CMake、Go Task。
- SQLite 应用数据库、Pi 原生配置/Session、系统 Keychain/keyring。
- HTTP JSON + WebSocket 官方业务协议；Node Core 额外提供内部 MCP 端口。

## Commands

```sh
npm install
npm run build
npm test
npm run lint
npm run format:check
task test
cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug
cmake --build qt/build
ctest --test-dir qt/build --output-on-failure
```

## Project Structure

```text
packages/protocol/       # 共享 TypeBox schema、命令、快照和事件
server/src/application/  # 业务服务、调度、设置和权威状态
server/src/pi/           # Pi SDK 与内部 MCP 适配
server/src/storage/      # SQLite、Pi 路径和可恢复删除
server/src/platform/     # 系统、远程和更新等平台端口
server/src/transport/    # HTTP、WebSocket、MCP 和远程连接
web/src/client/          # HTTP/WS/PWA 客户端与协议校验
web/src/ui/              # 桌面与移动共用 Solid UI
qt/src/                  # macOS 窗口、托盘、后台和 Node 生命周期
docs/specs/              # 活动规格
docs/decisions/          # 架构决策记录
```

## Code Style

共享协议使用可穷举的 discriminated union；边界先校验，应用层只接收已校验类型：

```ts
type OfficialCommand =
  | { type: "scheduled-task.create"; schedule: ScheduleInput }
  | { type: "scheduled-task.set-status"; status: "active" | "paused" }
  | { type: "remote.device.revoke"; deviceId: RemoteDeviceId };
```

服务端用小型领域服务和明确 port，不把 Fastify、Qt 或 Solid 类型倒灌到 application 层。前端组件保持单一职责，使用项目现有奶油色、绿色、圆角和间距 token；不引入新的 UI 框架。

## Testing Strategy

- 纯调度、解析、状态迁移、协议映射使用 Vitest 单元测试。
- SQLite、HTTP、WebSocket、MCP、Pi adapter 和后台生命周期使用服务/集成测试。
- Qt 使用 CTest 验证 Node 生命周期、托盘、开机自启和退出。
- 桌面与移动 Web 的关键路径使用现有浏览器 E2E；当前环境使用 `agent-browser` 完成 DOM/控制台/设置入口巡检，Chrome DevTools 拓扑验收仍待具备对应 MCP 的环境。
- 每个增量先 RED → GREEN → REFACTOR，再运行对应 workspace 的 build、lint 和 focused test；完成前运行 `task test`、格式检查和依赖审计。

## Boundaries

- Always：所有外部输入和 LLM 输出在边界校验；secret 不进入 SQLite、Web Storage、日志、快照或 Session；Node Core 保持唯一权威；远程连接记录可审计状态；命令和调度操作可恢复且幂等。
- Ask first：新增外部依赖、改变 SQLite schema/version、改变 CORS/网络监听、引入新的第三方更新或反馈服务、修改现有协议语义。
- Never：提交 secret；让 LLM 输出直接进入 shell/eval/HTML；让未配对设备访问远程 API；保留 MCP 外部公开入口；无验证把占位反馈伪装成成功。

## Success Criteria

- [x] 设置页所有可见入口和子栏已转为真实行为或诚实的只读状态。
- [x] 定时自然语言任务已支持创建、编辑、暂停/恢复、删除、立即运行和命名触发；计划与执行记录由 Node Core 持久化。
- [x] Node Core 内置 loopback MCP、typed 系统工具和计划工具已实现，并由 Pi extension 注册。
- [x] macOS 后台/托盘/登录项与移动 PWA/配对协议已实现；真实 EasyTier 跨公网拓扑和正式 bundle 验收待完成。
- [x] 单个项目/会话可手动选择模型；会话内不路由、不拆分子智能体，稳定 prompt 组装由 Pi 负责。
- [x] 当前自动化测试、构建、lint、格式检查和依赖审计通过；跨公网与正式 macOS 发布仍需环境验收。

## Remaining Environment Verification

- 当前开发机没有 `easytier-core` 可执行文件；运行时已支持显式 unavailable 状态和环境变量/配置注入，正式分发方式、版本和许可证仍需发布环境确认。
- 应用更新检查源和反馈提交目标尚无项目级发布约定；本轮先实现可替换的本地/远端 provider，并保持失败状态诚实可见。
