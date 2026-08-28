# Pi RPC 开发运行

当前宿主只支持 macOS，尚未进入 bundle、签名和 App Sandbox 阶段。Qt 宿主通过环境变量接收开发期的 Pi 可执行文件、Vite 地址和模型配置；存储根目录固定，详见[数据与配置文件管理规范](data-and-config-management.md)。

项目使用 [Go Task](https://taskfile.dev/) 统一开发、构建和测试入口。先安装 Task 并安装前端依赖：

```sh
brew install go-task
npm install --prefix web
```

Pi 是独立的运行时依赖，不随本仓库提交，也不会由 Task 自动安装。推荐通过官方 npm 包获取（需要 Node.js `>=22.19.0`）：

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
export KISS_WORKER_PI_PROGRAM="$(command -v pi)"
test -x "$KISS_WORKER_PI_PROGRAM"
```

也可以使用自行下载或构建的 Pi 可执行文件。若将资源放在工作区根目录的 `pi/`，请将 `KISS_WORKER_PI_PROGRAM` 指向其中的可执行文件；该目录已被 `.gitignore` 忽略，不应提交到版本库。

设置 Pi 可执行文件的绝对路径后，开发者只需运行：

```sh
export KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi
task dev
```

`task dev` 会在需要时配置并增量编译 Qt 宿主，然后同时启动 Vite 和 Qt；停止 Task 会一起停止两个进程。`KISS_WORKER_PI_PROGRAM` 未设置或不是可执行文件时，命令会直接失败。Task 不会从系统 `PATH` 猜测 Pi，也不会自动安装 Pi。

三个公开入口如下：

```sh
task dev    # 启动 Vite + Qt 开发环境
task refresh # 增量构建并刷新正在运行的 Qt 宿主
task test   # 前端单元测试 + Qt CTest
task build  # 前端构建 + Qt 构建
```

`task test` 和 `task build` 会自动执行 Qt 的 CMake 配置。浏览器 E2E 仍可通过现有的 `npm --prefix web run test:e2e` 单独运行，并需要本机已安装 `agent-browser`。完整 Task 定义见仓库根目录的 `Taskfile.yml`。Web 源码、依赖和前端工具配置统一位于 `web/`。

开发过程中保持 `task dev` 运行时，执行 `task refresh` 会先复用现有 CMake 增量构建，再重启 Qt 宿主并重新加载当前本地 Vite 页面；Vite 服务本身不会重启。若没有运行中的 `task dev`，refresh 会直接提示错误。

```sh
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

`KISS_WORKER_PI_PROGRAM` 必须是绝对路径。Qt 会将 Pi 的 `HOME` 和 `PI_CODING_AGENT_DIR` 指向 `~/.config/kiss_worker_beta`，将 `PI_CODING_AGENT_SESSION_DIR` 和 `--session-dir` 指向 `~/.local/share/kiss_worker_beta`；项目目录只作为 Pi 的工作目录。Pi 原生 Session 不会写入系统 Pi 目录。

开发期可通过以下变量选择 provider/model。设置 `KISS_WORKER_PI_BASE_URL` 时，Qt 会在应用私有目录中按 Pi 原生格式写入/更新 `models.json`，使用 `openai-responses`。通过环境变量传入的 Key 仅注入当前 Pi 子进程，并在配置中保存为环境变量引用；若未设置环境变量，则保留已有私有 `models.json` 中的 `apiKey` 并注入当前 Pi 子进程。Key 不会进入 Web 存储、普通日志、Session、仓库或系统 Pi 目录：

```sh
KISS_WORKER_PI_PROVIDER=openrouter \
KISS_WORKER_PI_MODEL=poolside/laguna-s-2.1:free \
OPENROUTER_API_KEY=<your-openrouter-key> \
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

OpenAI-compatible 示例：

```sh
KISS_WORKER_PI_PROVIDER=openai-compatible \
KISS_WORKER_PI_BASE_URL=http://127.0.0.1:8317/v1 \
KISS_WORKER_PI_MODEL=gpt-5.6-luna \
KISS_WORKER_PI_THINKING_LEVEL=low \
KISS_WORKER_PI_API_KEY=<your-local-provider-key> \
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

`KISS_WORKER_PI_API_KEY`（如果设置）优先于 `OPENROUTER_API_KEY`。思考强度支持 Pi 的 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`；本地兼容接口示例使用服务端支持的 `low`。

Qt 宿主中的项目目录通过原生 `QFileDialog` 选择并返回绝对路径；直接打开浏览器不会启动应用 UI，真实运行必须由 Qt 宿主提供 `QWebChannel` bridge。前端测试通过显式注入的 fake bridge 运行。

会话列表通过 Qt bridge 读写数据根目录下的 `tasks.json`；创建会话时先保存索引，再按会话自己的 ID 打开对应的 Pi Session。多个会话即使使用同一个项目目录，也会使用不同的 Pi 原生 `--session-id`，因此历史和事件不会串台。点击 New chat 只回到新会话页面，不会复用当前会话。

首版保留 Pi 原生 Session 格式，应用会将会话记录 ID 作为 `--session-id`。已有 Session 可能保存旧模型，Qt 会在读取历史前通过 Pi RPC 的 `set_model`/`set_thinking_level` 应用当前宿主配置，再调用 `get_messages`；Web UI 只接收 `AgentBridge` 数据，不接触 Pi 原始 JSONL，也不会重复发送已有 Session 的首条 prompt。切换会话时，Qt 会关闭旧 Pi 进程并启动目标会话；前端视图按会话 ID 重建，并丢弃旧会话的迟到事件。

验证：

```sh
task test
task build
```
