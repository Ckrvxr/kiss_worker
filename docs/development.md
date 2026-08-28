## 快速开始

### 环境要求

- macOS
- Node.js。通过官方 npm 包安装 Pi 时，需要 Node.js `>=22.19.0`
- npm、CMake 和 Qt 6
- Go Task
- 一个可执行的真实 Pi 程序（可通过 PATH、仓库内 `pi/pi` 或环境变量提供）

Pi 不随仓库提交，也不会由 Task 自动安装。

### 安装依赖

```sh
brew install go-task
npm install --prefix web
```

推荐通过 npm 安装 Pi：

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
export KISS_WORKER_PI_PROGRAM="$(command -v pi)"
test -x "$KISS_WORKER_PI_PROGRAM"
```

也可以使用自行下载或构建的真实 Pi。`KISS_WORKER_PI_PROGRAM` 可以指向可执行文件的绝对路径。若将文件放在工作区根目录的 `pi/`，该目录已被 `.gitignore` 忽略，不应提交。

### 启动开发环境

```sh
task dev
```

`task dev` 会启动前端和桌面宿主，并连接真实 Pi。Qt 会优先查找仓库内的 `pi/pi`，再查找 PATH 中的 `pi`；如果都不存在，命令会直接失败。`KISS_WORKER_PI_PROGRAM` 可用于明确指定某个真实 Pi 版本。

开发过程中可以刷新桌面窗口而不重启 Vite：

```sh
task refresh
```

## Pi 配置

开发期可以通过环境变量选择 provider、model、服务地址和思考强度：

| 环境变量                        | 默认值                     | 作用                             |
| ------------------------------- | -------------------------- | -------------------------------- |
| `KISS_WORKER_PI_PROGRAM`        | 自动发现                   | 覆盖自动发现的真实 Pi 可执行文件 |
| `KISS_WORKER_UI_URL`            | `http://127.0.0.1:4173`    | 桌面宿主要加载的本地 UI 地址     |
| `KISS_WORKER_PI_PROVIDER`       | `openai-compatible`        | 模型 provider                    |
| `KISS_WORKER_PI_MODEL`          | `gpt-5.6-luna`             | 使用的模型                       |
| `KISS_WORKER_PI_BASE_URL`       | `http://127.0.0.1:8317/v1` | OpenAI-compatible 服务地址       |
| `KISS_WORKER_PI_THINKING_LEVEL` | `low`                      | 思考强度                         |
| `KISS_WORKER_PI_API_KEY`        | 空                         | 当前开发运行使用的 API Key       |

API Key 依次回退到 `OPENAI_API_KEY` 和 `OPENROUTER_API_KEY`。思考强度支持 `off`、`minimal`、`low`、`medium`、`high`、`xhigh` 和 `max`。

例如，使用 OpenRouter：

```sh
KISS_WORKER_PI_PROVIDER=openrouter \
KISS_WORKER_PI_MODEL=poolside/laguna-s-2.1:free \
OPENROUTER_API_KEY=<your-openrouter-key> \
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

使用本地 OpenAI-compatible 服务：

```sh
KISS_WORKER_PI_PROVIDER=openai-compatible \
KISS_WORKER_PI_BASE_URL=http://127.0.0.1:8317/v1 \
KISS_WORKER_PI_MODEL=gpt-5.6-luna \
KISS_WORKER_PI_THINKING_LEVEL=low \
KISS_WORKER_PI_API_KEY=<your-local-provider-key> \
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

更完整的开发运行说明见[Pi RPC 开发运行](docs/pi-rpc-dev.md)。

## 常用命令

仓库根目录的 `Taskfile.yml` 提供统一入口：

| 命令                            | 作用                                     |
| ------------------------------- | ---------------------------------------- |
| `task`                          | 显示可用命令                             |
| `task dev`                      | 启动 Vite 和桌面宿主                     |
| `task refresh`                  | 增量构建并刷新运行中的桌面宿主           |
| `task test`                     | 运行前端测试和 Qt 测试                   |
| `task build`                    | 构建前端和 Qt 宿主                       |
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

前端使用 Vitest、jsdom 和 Solid testing library。Qt 部分使用 CTest 和 fake Pi。浏览器 E2E 使用 `agent-browser`，覆盖选择目录、创建会话、进入对话、发送后续消息和返回 Home 等流程。

运行完整的前端与 Qt 测试：

```sh
task test
```

## 项目结构

```text
.
├── web/       # Solid.js 界面、前端测试和开发脚本
├── qt/        # macOS 桌面宿主和 Qt 测试
├── docs/      # 开发运行和数据管理说明
├── SPEC-*.md  # 界面与运行能力的规格文件
├── tasks/     # 实施计划、roadmap 和待办
└── pi/        # 本地 Pi runtime，不提交到仓库
```

前端主要页面位于 `web/src/ui/features/`，通用输入区域位于 `web/src/ui/components/`。桌面宿主的构建定义在 `qt/CMakeLists.txt`。

## 暂未提供

- Scheduled、Combos 和 Settings 页面。
- 模型列表发现和模型选择界面。
- OAuth、Keychain 和完整的设置持久化。
- 上下文文件和能力选择的实际执行。
- 远程仓库、云同步、账号、团队协作和权限系统。
- macOS bundle、签名、App Sandbox、安装和发布流程。

规格文件中有些内容描述的是早期原型或后续计划。当前行为以代码和测试为准；设置页相关内容目前仍是 mock 规划，详见[SPEC-settings-ui.md](SPEC-settings-ui.md)。

## 项目资料

- [Pi RPC 开发运行](docs/pi-rpc-dev.md)
- [数据与配置文件管理规范](docs/data-and-config-management.md)
- [Home UI 规格](SPEC-home-ui.md)
- [Conversation UI 规格](SPEC-conversation-ui.md)
- [Pi RPC 集成规格](SPEC-pi-rpc-integration.md)
- [Settings UI 规格](SPEC-settings-ui.md)
