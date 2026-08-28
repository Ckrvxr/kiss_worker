# Spec: Kiss Worker Pi RPC Integration

状态：已确认，首版实现中
模块 ID：`pi-rpc-integration`

## Objective

在 macOS 的 Qt 宿主中运行本地 Pi coding agent，通过 `QProcess` 使用 Pi RPC，并让 Kiss Worker 自己的 Solid.js Web UI 完成 Agent 操作。

用户只接触 Kiss Worker 的界面。Pi 是内部能力引擎，不直接展示 Pi TUI，也不把 Kiss Worker 做成 Pi 客户端。

首版完成以下闭环：

`选择项目目录 → 创建/恢复项目级 Pi Session → 发送 prompt → 接收流式事件 → 取消或完成 → 继续对话`

Session 使用 Pi 原生格式，但所有 Pi 数据、凭证、配置和缓存都位于 Kiss Worker 私有目录；不读取、不修改系统已有 Pi 数据。

## Tech Stack

- Solid.js + TypeScript + Vite：现有 Web UI。
- Qt/C++：macOS 桌面宿主、`QWebEngineView`、`QWebChannel`、`QProcess`。
- Pi coding agent：本地 RPC 模式，stdin/stdout 使用 JSONL。
- macOS Keychain：BYOK 凭证的宿主侧安全存储；具体 provider 适配以 Pi 官方能力为准。
- 首版不引入 Node sidecar，不修改 Pi 核心，不做最终 macOS bundle、签名和沙箱发布。

## Runtime and Data Boundary

### Process topology

```text
Solid.js Web UI
      ↕ QWebChannel
Qt/C++ Host
      ↕ QProcess stdin/stdout JSONL
Pi RPC process
```

Qt 必须负责：

- 从应用管理的 runtime 位置启动 Pi，不默认从系统 `PATH` 随机寻找 Pi。
- 为 Pi 设置应用私有的 agent/config/data 根目录。
- 将 Pi 进程的工作目录设置为用户明确选择的项目目录。
- 管理 Pi 进程的启动、退出、异常、取消和单项目并发锁。
- 不把 Pi 原始 JSON、API Key 或内部路径直接暴露给 Web UI。

### Private storage

固定目录结构如下，路径以当前用户的 home 目录为基准，由 Qt 使用 `QDir::homePath()` 解析：

```text
~/.config/kiss_worker_beta/ui/          # Kiss Worker UI 配置，JSONC
~/.config/kiss_worker_beta/pi/          # Pi 配置
~/.local/share/kiss_worker_beta/ui/     # Kiss Worker UI 数据，JSONC
~/.local/share/kiss_worker_beta/pi/     # Pi 原生 Session 和运行数据
```

`PI_CODING_AGENT_DIR` 和子进程 `HOME` 指向 Pi 配置目录；`PI_CODING_AGENT_SESSION_DIR` 与 `--session-dir` 指向 Pi 数据目录。Kiss Worker 使用 Qt 原子写入的 `~/.local/share/kiss_worker_beta/ui/tasks.jsonc` 保存任务索引；UI 配置与 UI 数据统一采用 JSONC，Pi 文件继续使用 Pi 原生格式。新建会话默认目录由 Qt 按索引当前顺序遍历，跳过不存在的 `folderPath`，无有效历史时回退到 `~/Documents/KissWorker`；UI 仍显示“选择文件夹”。Pi 原生 Session 文件可以被 Pi 解析，但 Kiss Worker 不向系统 Pi 注册这些目录，也不从系统 Pi 目录发现 Session。

首次启动会将旧版配置、Pi Session 和 `tasks.json` 复制到新目录；源文件保留，并在转换会话索引前生成 `tasks.json.bak`。详细约定见[数据与配置文件管理规范](docs/data-and-config-management.md)。

BYOK 不得进入 `localStorage`、URL、普通 UI 日志或 Session 文本。优先存放在应用专属 macOS Keychain 项下，由 Qt 在启动 Pi 时按需提供。

### Isolation guarantee

首版开发运行必须保证“数据/config 隔离”：Pi 不使用系统 Pi 的 agent 目录、Session、缓存和凭证。

真正的“只能访问应用私有目录 + 用户选择的项目目录”属于 macOS App Sandbox、Entitlements、签名和最终 bundle 阶段；在未打包、未启用 OS sandbox 的开发运行中，Qt/QProcess 本身不能提供完整的操作系统级文件访问隔离。规格不能把设置 cwd 误称为安全沙箱。

## QWebChannel Contract

Web UI 只依赖以下稳定接口，不依赖 Pi RPC 原始协议：

```ts
export type AgentSession = {
  sessionId: string;
  projectPath: string;
  state: "ready" | "running" | "stopped" | "error";
  history?: AgentSessionHistory;
};

export type AgentSessionHistory = {
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    tools: Array<{
      id: string;
      name: string;
      output: string;
      isError: boolean;
    }>;
    status: "completed" | "error";
    error?: string;
  }>;
};

export type AgentTask = {
  id: string;
  title: string;
  prompt: string;
  folderPath: string;
  status: "recent";
};

export type AgentEvent =
  | { type: "session_ready"; sessionId: string }
  | { type: "agent_start"; sessionId: string }
  | { type: "text_delta"; sessionId: string; delta: string }
  | {
      type: "tool_start";
      sessionId: string;
      toolCallId: string;
      toolName: string;
    }
  | {
      type: "tool_update";
      sessionId: string;
      toolCallId: string;
      toolName: string;
      output: string;
    }
  | {
      type: "tool_end";
      sessionId: string;
      toolCallId: string;
      toolName: string;
      output: string;
      isError: boolean;
    }
  | { type: "agent_end"; sessionId: string }
  | { type: "agent_error"; sessionId: string; code: string; message: string };

export interface AgentBridge {
  listTasks(): Promise<AgentTask[]>;
  saveTask(task: AgentTask): Promise<void>;
  openProjectSession(input: { projectPath: string }): Promise<AgentSession>;
  prompt(input: { sessionId: string; message: string }): Promise<void>;
  abort(input: { sessionId: string }): Promise<void>;
  close(input: { sessionId: string }): Promise<void>;
  subscribe(listener: (event: AgentEvent) => void): () => void;
}
```

Qt 还向宿主提供 `pickProjectDirectory(callback)`，由原生 `QFileDialog` 返回规范化前的绝对目录；它属于目录选择能力，不进入 `AgentBridge` 的 Pi 会话契约。

约束：

- 所有跨边界输入在 Qt 入口校验；项目路径必须是已选目录的规范化绝对路径。
- Pi RPC 的未知事件不能直接透传，必须记录为诊断事件或映射为通用错误。
- Promise 只表示命令已接受或失败；真实执行结果通过事件流返回。
- 同一个项目同一时间最多一个活动 Session/ Pi 进程；重复打开必须恢复已有实例或返回明确冲突。
- Web UI 不提供执行任意 shell、修改 Pi 配置或读取任意应用文件的接口。

## Pi RPC Lifecycle

1. Qt 接收已选项目的规范化路径。
2. Qt 根据规范化项目路径的 SHA-256 前缀生成稳定的项目 Session ID。
3. Qt 在该项目目录启动 Pi RPC，设置私有 agent/data 根目录；首版不使用 `--no-session`。
4. Qt 解析 stdout JSONL，转换为 `AgentEvent`，通过 `QWebChannel` 推送给 Solid.js。
5. `prompt` 写入一行 JSONL；执行中的增量文本、工具状态和结束事件按顺序推送。
6. `abort` 发送 Pi RPC abort 命令；若 Pi 无响应，Qt 按进程生命周期策略终止子进程。
7. Session 初始化后，若宿主配置了 provider/model/thinking level，Qt 先通过 Pi RPC 的 `set_model` 和 `set_thinking_level` 覆盖原生 Session 中可能保存的旧模型配置。
8. Qt 通过 Pi 原生 `get_messages` 读取当前分支消息，并只映射为业务级历史字段；配置响应和历史响应全部成功后才标记 Session ready。
9. 下次打开同一项目时复用同一 `--session-id` 和应用私有 `--session-dir`，由 Pi 恢复原生 Session；有历史时 Web UI 不重复发送首条 prompt。

不得通过 shell 拼接命令启动 Pi；使用 `QProcess::setProgram`、参数列表、环境对象和 working directory。

## Project Structure

```text
web/
  src/
    bridge/
      agent-contract.ts     # Web UI/Qt 共用的类型契约
      agent-bridge.ts       # QWebChannel 适配器
    ui/features/conversation/
      ConversationView.tsx  # 现有演示页替换为真实事件消费
      conversation-state.ts # UI 消息和执行状态
  tests/                    # 契约、JSONL 映射、显式 fake bridge
  scripts/                  # Web 开发和浏览器测试脚本
  package.json              # Web 依赖和开发命令
  vite.config.ts            # Web 开发/构建配置
  vitest.config.ts          # Web 测试配置
  tsconfig.json             # Web TypeScript 配置
qt/
  src/
    PiProcess.*              # QProcess 生命周期和 JSONL 解析
    AgentBridge.*            # QWebChannel 对外接口
    main.cpp                 # QWebEngineView/QWebChannel 宿主入口
pi/                          # Pi coding agent runtime
```

现有 `FolderPicker` 必须在 Qt 实现中返回绝对路径；无 Qt host 时生产 UI 不启动，测试通过显式注入 fake bridge。

## Code Style

- TypeScript 使用严格模式、判别联合和明确的输入/输出类型。
- Qt bridge 对外暴露业务语义，不暴露 Pi 原始 JSON 字段。
- C++ 文件系统、进程和 Keychain 错误统一转换为稳定的错误码和用户可读消息。
- 所有外部数据（Web UI 输入、Pi stdout、LLM 输出）在边界解析和校验。
- 日志不得包含 API Key、完整 prompt、Session 内容或未脱敏的敏感路径。

## Testing Strategy

### TypeScript

- `AgentEvent` 映射和未知事件处理的单元测试。
- 显式 fake/QWebChannel `AgentBridge` 驱动 Conversation UI 的组件测试。
- 验证发送、流式文本、工具状态、取消、错误和 Session 恢复状态。

### Qt/C++

- 使用 fake Pi executable/fixture 输出 JSONL，测试启动参数、working directory、私有环境和事件顺序。
- 测试 Pi 不可执行、启动失败、输出非法 JSON、异常退出、取消超时和重复项目 Session。
- 测试系统 Pi 目录存在时仍不会被读取或写入。
- 测试项目路径规范化、目录不存在和权限不足。

### Commands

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

## Boundaries

- Always：Pi 由 Qt 直接管理；使用 Pi 原生 Session；数据/config 使用应用私有根目录；任务索引通过 Qt 持久化；通过 `QWebChannel` 类型化通信；失败时 fail closed；测试如需替身必须显式注入。
- Ask first：新增生产依赖；修改 Pi RPC 协议；修改 Qt/Web bridge 公共契约；增加后台常驻服务；启用 macOS Keychain、App Sandbox 或签名发布配置；实现 Kiss Worker 专属 Pi 扩展。
- Never：读取或覆盖系统 Pi/CLIProxyAPI/Codex 配置；把 API Key 放入 Web 存储或日志；通过 shell 拼接用户路径或 prompt；修改 Pi 核心源码；把 Pi 原始 TUI 嵌入软件；未经明确授权 commit 或 push。

## Success Criteria

1. macOS Qt 宿主可启动受控的 Pi RPC 子进程，且 Web UI 无需 Node sidecar。
2. Web UI 可通过 `QWebChannel` 打开项目级 Session、发送 prompt、接收流式文本和工具状态、取消执行并继续对话。
3. 项目关闭后重新打开，可以恢复同一 Pi 原生 Session。
4. Pi 使用 Kiss Worker 私有的数据/config 根目录，不读取或修改系统 Pi 数据。
5. BYOK 不经过 Web 可持久化存储、不出现在日志或 Session 文本中。
6. Pi RPC 原始协议被 Qt 隔离，Solid.js 只依赖稳定的 `AgentBridge`/`AgentEvent` 契约。
7. Pi 进程启动失败、非法输出、异常退出和取消超时均有可观察且不泄露内部信息的错误状态。
8. 现有 Conversation UI 可用显式 fake bridge 测试，真实 Pi 集成测试不依赖模型响应的确定文本。
9. 在未完成 macOS bundle/sandbox 前，文档明确区分“应用数据隔离”和“OS 文件访问隔离”。
10. 任务索引在关闭并重新启动 Qt 宿主后仍可恢复，且对应 Pi 原生 Session 历史可继续读取。

## Open Questions

- 首版开发运行优先使用源码目录中的真实 `pi/pi`，其次查找 PATH 中的 `pi`；也可通过 `KISS_WORKER_PI_PROGRAM` 指定可执行文件，并通过 `KISS_WORKER_UI_URL` 注入宿主开发配置。存储分为 UI/Pi 四个目录，最终 bundle 再补充安装与沙箱策略。
- 当前实现基于 Pi `0.84.3` 的 `PI_CODING_AGENT_DIR`、`PI_CODING_AGENT_SESSION_DIR`、`--session-dir` 和 `--session-id`；升级 Pi 时需重新验证 RPC 事件字段。
- BYOK 首版支持哪些 provider，以及 Pi 期望从 Keychain、环境变量还是私有 auth 文件读取凭证？
- “项目级 Session”是否允许同一项目多分支/多会话；首版默认一个项目一个活动 Session。
- macOS App Sandbox 和最终 bundle 阶段是否由本项目负责；当前首版只实现可迁移的目录/进程边界。

## References

- [Pi programmatic usage](https://pi.dev/docs/latest)
- [Pi RPC mode](https://pi.dev/docs/latest/rpc)
- [Pi SDK and Session management](https://pi.dev/docs/latest/sdk)
- Existing UI baseline: `SPEC-conversation-ui.md`
