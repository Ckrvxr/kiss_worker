## 快速开始

### 环境要求

- macOS
- Node.js。通过官方 npm 包安装 Pi 时，需要 Node.js `>=22.19.0`
- npm、CMake 和 Qt 6
- Go Task
- 系统中可执行的真实 Pi 程序（用于定位对应的 Pi SDK，PATH 提供或由环境变量指定）

Pi 不随仓库提交，也不会由 Task 自动安装。

### 安装依赖

```sh
brew install go-task
npm install --prefix web
```

推荐通过 npm 安装系统 Pi：

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
export KISS_WORKER_PI_PROGRAM="$(command -v pi)"
test -x "$KISS_WORKER_PI_PROGRAM"
```

也可以使用自行下载或构建的真实 Pi，但必须通过 `KISS_WORKER_PI_PROGRAM` 指向可执行文件的绝对路径。项目不再携带或自动发现工作区内的 `pi/`。

### 启动开发环境

```sh
task dev
```

`task dev` 会启动前端和桌面宿主，并连接 PATH 中的系统 Pi。若需要使用其他版本，`KISS_WORKER_PI_PROGRAM` 可指定某个真实 Pi 的绝对路径；如果系统 Pi 不存在，命令会直接失败。

开发过程中可以刷新桌面窗口而不重启 Vite：

```sh
task refresh
```

## Pi 配置

开发期可以通过环境变量选择 provider、model 和思考强度；API Key/OAuth 请在设置页完成。模型接入首次为空，打开“添加供应商”后从 Pi 预设中一次选择一个并确认添加；自定义供应商仍通过同一对话框进入：

| 环境变量                        | 默认值                     | 作用                             |
| ------------------------------- | -------------------------- | -------------------------------- |
| `KISS_WORKER_PI_PROGRAM`        | 自动发现                   | 覆盖自动发现的真实 Pi 可执行文件 |
| `KISS_WORKER_UI_URL`            | `http://127.0.0.1:4173`    | 桌面宿主要加载的本地 UI 地址     |
| `KISS_WORKER_PI_PROVIDER`       | 空；由设置页选择             | 模型 provider                    |
| `KISS_WORKER_PI_MODEL`          | 空；由设置页选择             | 使用的模型                       |
| `KISS_WORKER_PI_THINKING_LEVEL` | 空；由设置页选择             | 思考强度                         |

思考强度支持 `off`、`minimal`、`low`、`medium`、`high`、`xhigh` 和 `max`。模型、认证和会话均由系统 Node.js 启动的 Pi SDK sidecar 处理。

设置页通过 Pi SDK 动态显示已添加的 OAuth/API provider；未添加的内置 provider 只作为可选预设返回。API Key 由 Pi 写入应用私有 `auth.json`，OAuth 复用 Pi provider 的原生流程；Web UI 不持久化密钥。模型选择器位于文件夹选择右侧，reasoning 模型会显示思考强度按钮。

Web 界面支持简体中文和 English。默认跟随系统语言，也可以在设置 · 常规 · 语言中显式选择；选择会立即生效，并由 Qt 宿主保存到应用专用 UI 配置，重启后恢复。Web 的 `localStorage` 仍作为无原生桥接时的回退存储。动态供应商名、模型 ID、别称和用户输入保持原文。未来 macOS 菜单和托盘应复用 `web/src/i18n/locales/` 中的 key，不要另建一套文案。

“模型接入”页面打开时只读取已添加供应商的目录，切换供应商时只刷新当前供应商；添加预设后才会首次加载该供应商。内置供应商的目录刷新由 Pi SDK 负责；自定义供应商使用基础地址对应的 `/models`（也可单独填写模型列表地址），并通过 Pi SDK 的 provider 处理实际模型请求。自定义 API 格式使用 Anthropic Messages (`/v1/messages`)、Chat Completions (`/chat/completions`) 或 Responses (`/responses`)；模型也可以手动添加或编辑。关闭的供应商/模型只隐藏，不删除；显式删除已添加供应商会移除其本地接入状态；远端消失的模型会保留并标记为不可用。

例如，使用 OpenRouter：

```sh
KISS_WORKER_PI_PROVIDER=openrouter \
KISS_WORKER_PI_MODEL=poolside/laguna-s-2.1:free \
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

启动后在设置页完成 provider 的 API Key 或 OAuth 接入，再在文件夹选择右侧选择模型。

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

前端使用 Vitest、jsdom 和 Solid testing library。Qt 部分使用 CTest，sidecar 边界测试使用 fake Node sidecar，另有真实 Pi SDK 临时目录测试。浏览器 E2E 使用 `agent-browser`，覆盖选择目录、创建会话、进入对话、发送后续消息和返回 Home 等流程。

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
└── tasks/     # 实施计划、roadmap 和待办
```

前端主要页面位于 `web/src/ui/features/`，通用输入区域位于 `web/src/ui/components/`。桌面宿主的构建定义在 `qt/CMakeLists.txt`。

## 暂未提供

- Scheduled 和 Combos 页面。
- Keychain 和完整的设置持久化。
- 上下文文件和能力选择的实际执行。
- 远程仓库、云同步、账号、团队协作和权限系统。
- macOS bundle、签名、App Sandbox、安装和发布流程。

规格文件中有些内容描述的是早期原型或后续计划。当前行为以代码和测试为准；设置页规格仍包含部分后续计划，详见[SPEC-settings-ui.md](../SPEC-settings-ui.md)。

## 项目资料

- [数据与配置文件管理规范](data-and-config-management.md)
- [Home UI 规格](../SPEC-home-ui.md)
- [Conversation UI 规格](../SPEC-conversation-ui.md)
- [Settings UI 规格](../SPEC-settings-ui.md)
