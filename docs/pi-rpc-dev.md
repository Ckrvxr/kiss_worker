# Pi RPC 开发运行

当前宿主只支持 macOS，尚未进入 bundle、签名和 App Sandbox 阶段。Qt 宿主通过环境变量接收开发期的 Pi 可执行文件、Vite 地址和模型配置；存储根目录固定，详见[数据与配置文件管理规范](data-and-config-management.md)。

项目使用 [Go Task](https://taskfile.dev/) 统一开发、构建和测试入口。先安装 Task 并安装前端依赖：

```sh
brew install go-task
npm install --prefix web
```

设置 Pi 可执行文件的绝对路径后，开发者只需运行：

```sh
export KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi
task dev
```

`task dev` 会在需要时配置并增量编译 Qt 宿主，然后同时启动 Vite 和 Qt；停止 Task 会一起停止两个进程。`KISS_WORKER_PI_PROGRAM` 未设置或不是可执行文件时，命令会直接失败。Task 不会从系统 `PATH` 猜测 Pi，也不会自动安装 Pi。

三个公开入口如下：

```sh
task dev    # 启动 Vite + Qt 开发环境
task test   # 前端单元测试 + Qt CTest
task build  # 前端构建 + Qt 构建
```

`task test` 和 `task build` 会自动执行 Qt 的 CMake 配置。浏览器 E2E 仍可通过现有的 `npm --prefix web run test:e2e` 单独运行，并需要本机已安装 `agent-browser`。完整 Task 定义见仓库根目录的 `Taskfile.yml`。Web 源码、依赖和前端工具配置统一位于 `web/`。

```sh
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

`KISS_WORKER_PI_PROGRAM` 必须是绝对路径。Qt 会将 Pi 的 `HOME` 和 `PI_CODING_AGENT_DIR` 指向 `~/.config/kiss_worker_beta`，将 `PI_CODING_AGENT_SESSION_DIR` 和 `--session-dir` 指向 `~/.local/share/kiss_worker_beta`；项目目录只作为 Pi 的工作目录。Pi 原生 Session 不会写入系统 Pi 目录。

开发期可通过以下变量选择 provider/model。Key 只进入当前 Pi 子进程，不会写入仓库、Session 或系统 Pi 目录。设置 `KISS_WORKER_PI_BASE_URL` 时，Qt 会在 Pi 私有目录中按 Pi 原生格式写入/更新 `models.json`，使用 `openai-responses`；配置中的 Key 仅保存为环境变量引用：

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
KISS_WORKER_PI_THINKING_LEVEL=minimal \
KISS_WORKER_PI_API_KEY=<your-local-provider-key> \
KISS_WORKER_PI_PROGRAM=/absolute/path/to/pi/pi \
KISS_WORKER_UI_URL=http://127.0.0.1:4173 \
qt/build/kiss_worker_qt
```

`KISS_WORKER_PI_API_KEY`（如果设置）优先于 `OPENROUTER_API_KEY`。思考强度支持 Pi 的 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`；本地兼容接口示例使用最低的 `minimal`。

Qt 宿主中的项目目录通过原生 `QFileDialog` 选择并返回绝对路径；直接打开浏览器不会启动应用 UI，真实运行必须由 Qt 宿主提供 `QWebChannel` bridge。前端测试通过显式注入的 fake bridge 运行。

任务列表和最近任务通过 Qt bridge 读写数据根目录下的 `tasks.json`；创建任务时先保存索引，再打开对应的 Pi Session。

首版保留 Pi 原生 Session 格式，项目 Session ID 由规范化项目路径稳定生成，因此关闭宿主后再次打开同一项目会复用同一个 `--session-id`。已有 Session 可能保存旧模型，Qt 会在读取历史前通过 Pi RPC 的 `set_model`/`set_thinking_level` 应用当前宿主配置，再调用 `get_messages`；Web UI 只接收 `AgentBridge` 数据，不接触 Pi 原始 JSONL，也不会重复发送已有 Session 的首条 prompt。

验证：

```sh
task test
task build
```
