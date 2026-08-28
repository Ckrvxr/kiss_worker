# Kiss Worker

Kiss Worker 是一个面向本地项目的 macOS 桌面 AI 工作台。用户选择一个项目目录，提交任务，在同一个会话里查看 AI 的回复和执行过程，并继续追问。Pi coding agent 在后台运行，用户只需要使用 Kiss Worker 的界面。

核心路径是：

```text
选择项目目录 → 创建或恢复会话 → 发送任务 → 查看回复 → 继续对话
```

## 当前状态

项目目前处于开发期首版，已经可以完成一条真实的本地对话流程：

- Home 页面可以选择本地项目并创建会话。
- 对话页可以显示流式回复、思考过程、工具步骤和错误状态。
- 会话会保存在本机，重新打开后可以继续查看对应历史。
- 侧栏可以搜索、切换和管理最近会话。
- 前端、桌面宿主和浏览器流程都有测试入口。

当前只支持 macOS。项目还没有提供正式安装包、签名、App Sandbox 或发布流程。

## 设计方向

Kiss Worker 希望让本地项目工作少一点准备，多一点直接操作。打开软件后，用户从一个目录和一句话开始，不需要先学习 agent 的命令行界面。

界面采用温暖的奶油色、鲜明的绿色、大圆角和宽松留白。侧栏负责整理会话，主区域负责工作。AI 的执行过程默认收起，必要时再展开查看。整体保持轻松、清楚、可操作，不用装饰替代功能。

软件只围绕本地项目展开，当前不提供远程仓库、云同步、团队协作或账号系统。

## 现在可以做什么

### 从本地项目开始

在 Home 选择一个本地文件夹，输入任务后提交。没有选择文件夹或任务内容为空时，不能提交。新会话的标题来自首条任务的第一行。

### 在同一个会话里继续工作

对话页会显示用户消息和 AI 回复。执行中的思考和工具步骤放在回复里的过程区域，完成后自动收起，用户仍然可以手动展开。底部输入框可以继续发送下一条消息，也可以停止当前执行。

### 管理最近会话

侧栏提供 New chat、Search 和最近会话列表。会话可以切换，列表可以折叠、展开和加载更多内容。侧栏也支持收起和调整宽度。

### 使用 composer

Home 和对话页共用同一个输入区域。当前 composer 包含项目目录、添加上下文和选择能力等入口。其中，上下文文件和能力选择目前只影响页面状态，还没有接入实际执行。

Scheduled、Combos 和 Settings 目前只显示在侧栏中，对应页面尚未提供。Pin 和 Projects 也还没有接入当前版本。

## 本地数据和隐私

Kiss Worker 会把自己的配置、会话索引和 Pi 会话保存在应用专用目录中，与系统中已有的 Pi、Codex 或 CLIProxyAPI 数据分开。项目本身仍在用户选择的原目录中工作。

会话历史保存在本机，不上传到 Kiss Worker 的服务。当前开发版本通过环境变量接收 API Key，不把 Key 放进网页存储、网址、普通日志或会话内容中。正式的 Keychain 支持还没有完成。

旧版本使用过的应用数据目录不会自动迁移。目录职责和具体位置见[数据与配置文件管理规范](docs/data-and-config-management.md)。

## 快速开始

### 环境要求

- macOS
- Node.js。通过官方 npm 包安装 Pi 时，需要 Node.js `>=22.19.0`
- npm、CMake 和 Qt 6
- Go Task
- 一个可执行的 Pi 程序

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

也可以使用自行下载或构建的 Pi。`KISS_WORKER_PI_PROGRAM` 必须指向可执行文件的绝对路径。若将文件放在工作区根目录的 `pi/`，该目录已被 `.gitignore` 忽略，不应提交。

### 启动开发环境

```sh
export KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi
task dev
```

`task dev` 会启动前端和桌面宿主。Vite 默认使用 `http://127.0.0.1:4173`。如果没有设置 Pi 路径，命令会直接失败。

开发过程中可以刷新桌面窗口而不重启 Vite：

```sh
task refresh
```

## Pi 配置

开发期可以通过环境变量选择 provider、model、服务地址和思考强度：

| 环境变量                        | 默认值                     | 作用                         |
| ------------------------------- | -------------------------- | ---------------------------- |
| `KISS_WORKER_PI_PROGRAM`        | 无，必填                   | Pi 可执行文件的绝对路径      |
| `KISS_WORKER_UI_URL`            | `http://127.0.0.1:4173`    | 桌面宿主要加载的本地 UI 地址 |
| `KISS_WORKER_PI_PROVIDER`       | `openai-compatible`        | 模型 provider                |
| `KISS_WORKER_PI_MODEL`          | `gpt-5.6-luna`             | 使用的模型                   |
| `KISS_WORKER_PI_BASE_URL`       | `http://127.0.0.1:8317/v1` | OpenAI-compatible 服务地址   |
| `KISS_WORKER_PI_THINKING_LEVEL` | `low`                      | 思考强度                     |
| `KISS_WORKER_PI_API_KEY`        | 空                         | 当前开发运行使用的 API Key   |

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
