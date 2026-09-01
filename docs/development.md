# Kiss Worker 开发与验证

状态：当前开发规范（2026-09-01 按工作区配置和脚本核对）

## 快速开始

### 环境要求

- macOS
- Node.js `>=24`
- npm、CMake 和 Qt 6.9+
- Go Task

### 安装依赖

```sh
brew install go-task
npm install
```

### 启动开发环境

```sh
task dev
```

`task dev` 会启动 Vite、Node Core 和桌面宿主。Node Core 在同一进程直接加载 Pi SDK，不再启动额外的 Pi 转发进程。

## Pi 配置

开发期通过设置页选择 provider、model 和思考强度；API Key/OAuth 也只在设置页完成。Node Core 的目录可以按需覆盖：

| 环境变量                              | 默认值                                           | 作用                            |
| ------------------------------------- | ------------------------------------------------ | ------------------------------- |
| `KISS_WORKER_DATABASE_PATH`           | `~/.local/share/kiss_worker_beta/ui/app.sqlite3` | SQLite 应用数据路径             |
| `KISS_WORKER_PI_AGENT_DIR`            | `~/.config/kiss_worker_beta/pi`                  | Pi 配置、模型和凭据根目录       |
| `KISS_WORKER_PI_SESSION_DIR`          | `~/.local/share/kiss_worker_beta/pi/sessions`    | Pi 原生会话目录                 |
| `KISS_WORKER_CONTEXT_DIR`             | `~/.config/kiss_worker`                          | 全局 `AGENTS.md` 所在目录       |
| `KISS_WORKER_WEB_ROOT`                | 构建后的 `web/dist`                              | Node 提供的 Web 静态资源目录    |
| `KISS_WORKER_EASYTIER_BIN`            | `easytier-core`                                  | EasyTier Core 可执行文件路径    |
| `KISS_WORKER_EASYTIER_NETWORK_SECRET` | 无默认值                                         | EasyTier 网络密钥（仅进程环境） |
| `KISS_WORKER_EASYTIER_PEERS`          | 设置页的引导节点                                 | EasyTier 引导节点覆盖值         |

开发脚本另使用 `KISS_WORKER_UI_URL` 指定桌面宿主要加载的本地 URL；它不改变 Node Core 的业务协议。MCP 配置使用 Pi 应用目录下的 `mcp.json`，MCP 凭据使用系统 keyring，不进入 SQLite 或 Web 存储。

思考强度支持 `off`、`minimal`、`low`、`medium`、`high`、`xhigh` 和 `max`。模型、认证和会话均由 Node Core 进程中的 Pi SDK 处理。

设置页通过 Pi SDK 动态显示已添加的 OAuth/API provider；未添加的内置 provider 只作为可选预设返回。API Key 由 Pi 写入应用私有 `auth.json`，OAuth 复用 Pi provider 的原生流程；Web UI 不持久化密钥。模型选择器位于文件夹选择右侧，reasoning 模型会显示思考强度按钮。

Web 界面支持简体中文和 English。默认跟随系统语言，也可以在设置 · 常规 · 语言中显式选择；选择会立即生效，并保存到 Node Core 的 SQLite 设置表，重启后恢复。Web-only 启动时还使用 `localStorage` 作为语言偏好的浏览器侧 fallback；Node/Qt 模式的跨重启权威值是 SQLite。动态供应商名、模型 ID、别称和用户输入保持原文。未来 macOS 菜单和托盘应复用 `web/src/i18n/locales/` 中的 key，不要另建一套文案。

“模型接入”页面打开时只读取已添加供应商的目录，切换供应商时只刷新当前供应商；添加预设后才会首次加载该供应商。内置供应商的目录刷新由 Pi SDK 负责；自定义供应商使用基础地址对应的 `/models`（也可单独填写模型列表地址），并通过 Pi SDK 的 provider 处理实际模型请求。自定义 API 格式使用 Anthropic Messages (`/v1/messages`)、Chat Completions (`/chat/completions`) 或 Responses (`/responses`)；模型也可以手动添加或编辑。关闭的供应商/模型只隐藏，不删除；显式删除已添加供应商会移除其本地接入状态；远端消失的模型会保留并标记为不可用。

Node Core 默认只监听 loopback。需要单独启动服务时可直接运行：

```sh
npm run dev --workspace @kiss-worker/server
```

启动后在设置页完成 provider 的 API Key 或 OAuth 接入，再选择文件夹和模型。

## 常用命令

仓库根目录的 `Taskfile.yml` 提供统一入口：

| 命令                            | 作用                                     |
| ------------------------------- | ---------------------------------------- |
| `task`                          | 显示可用命令                             |
| `task build`                    | 构建工作区包和 Qt 宿主                   |
| `task run`                      | 构建工作区并启动桌面应用                 |
| `task test`                     | 构建工作区并运行单元测试                 |
| `npm --prefix web run test:e2e` | 单独运行浏览器 E2E，需要 `agent-browser` |

也可以分别运行前端和 Qt 命令：

```sh
npm --prefix web test
npm --prefix web run build
npm --prefix web run lint
npm --prefix web run format:check
npm --prefix web run test:e2e

cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug
cmake --build qt/build
ctest --test-dir qt/build --output-on-failure
```

## 测试

前端使用 Vitest、jsdom 和 Solid testing library；Node Core 使用应用服务、SQLite、HTTP/WebSocket 和 Pi adapter 测试；Qt 部分使用 CTest。浏览器 E2E 使用 `agent-browser`，覆盖选择目录、创建会话、进入对话、发送后续消息和返回 Home 等流程。

运行完整的前端与 Qt 测试：

```sh
task test
```

## 项目结构

```text
.
├── web/       # Solid.js 界面、前端测试和开发脚本
├── server/    # Node Core、应用服务、Pi adapter、SQLite 和 HTTP/WS transport
├── qt/        # Qt 桌面宿主和 Qt 测试
├── docs/      # 活动文档、ADR 和归档记录
└── packages/  # 共享协议和运行时 schema
```

前端主要页面位于 `web/src/ui/features/`，通用输入区域位于 `web/src/ui/components/`。桌面宿主的构建定义在 `qt/CMakeLists.txt`。

## 当前实现边界

- 计划任务支持一次性、间隔、每日、每周和命名触发；Node Core 在 headless 模式继续运行，执行记录关联 Pi session。错过计划默认跳过，不自动补偿或重试。
- 能力页 combo 会真实更新 Pi 内置工具开关；analysis 显示当前工具、上下文和缓存策略；上下文管理支持编辑全局 `~/.config/kiss_worker/AGENTS.md`、查看 Pi 内置 system prompt 和管理应用级覆盖。
- 内置 MCP 是额外 loopback Streamable HTTP 端口，只给当前 Kiss Worker 的 Pi extension 使用，提供系统操作和计划任务工具。
- 远程控制需要先安装/提供 `easytier-core`，配置虚拟 IP、网络名称、引导节点和进程环境中的网络密钥；二维码配对后复用官方 Web/PWA 协议，支持多设备。
- 用户已选择暂不实现应用内权限系统；本地 Pi 可在当前用户权限下无人值守执行系统操作。服务端仍限制参数、超时、输出大小、路径和远程认证。
- 远程仓库、云同步、账号、团队协作、离线业务写入、EasyTier 自动下载、macOS bundle/签名/App Sandbox/正式发布流程仍不在当前范围。

早期 UI 规格已经移入 [docs/archive/](archive/README.md)，不再作为当前契约；当前实施状态见 [tasks/plan.md](../tasks/plan.md) 和 [tasks/todo.md](../tasks/todo.md)。当前行为以代码和测试为准；不可随意改变的门限与安全边界见 [约束与标准](constraints-and-standards.md)。

## 当前文档

- [文档索引](README.md)
- [架构](architecture.md)
- [约束与标准](constraints-and-standards.md)
- [数据与配置文件管理规范](data-and-config-management.md)
- [ADR 索引](decisions/README.md)
- [归档说明](archive/README.md)

根目录的 `npm run format:check` 检查源码包以及根目录和 `docs/` 下的 Markdown（包括归档内容）；`tasks/` 是当前实施状态清单，不属于格式检查目录。
