# Pi RPC 交互与 API 全景

本文以当前工作区源码和测试为准，整理 Kiss Worker 与 Pi 之间、Qt 宿主与 Web UI 之间的全部实际通信方式。重点是“本项目发出什么、接收什么、如何转译”，不是 Pi 官方 RPC 的完整命令目录。Pi 官方协议的完整定义请参阅 [Pi RPC 文档](https://pi.dev/docs/latest/rpc)；当前仓库的协议基线在规格中记为 Pi `0.84.3`，但 Pi 是仓库外部运行时，升级时必须重新验证字段和事件。

## 1. 先看结论：三层边界

```text
┌────────────────────────────────────────────────────────────┐
│ Solid.js / TypeScript Web UI                               │
│ AgentBridge：Promise 方法 + subscribe 事件                 │
└───────────────────────────┬────────────────────────────────┘
                            │ QWebChannel
                            │ Qt signals / slots + callbacks
┌───────────────────────────▼────────────────────────────────┐
│ Qt/C++ AgentBridge                                         │
│ 业务 API、输入校验、会话索引、Pi 原始事件归一化              │
└───────────────────────────┬────────────────────────────────┘
                            │ QProcess stdin/stdout
                            │ 每行一个 JSON object（JSONL）
┌───────────────────────────▼────────────────────────────────┐
│ Pi coding agent：pi --mode rpc                            │
│ stdin：命令；stdout：response + 异步事件                    │
└────────────────────────────────────────────────────────────┘
```

核心原则如下：

1. Web UI 不读写 Pi 的 stdin/stdout，也不解析 Pi 原始事件；生产运行时由 `AgentBridge` 在 Qt 侧处理。
2. Pi RPC 是本地子进程管道协议，不是 HTTP、WebSocket 或 JSON-RPC 2.0。当前代码按 LF 分隔 JSON 对象；每个输入命令是一行，每个 Pi 输出对象也是一行。
3. Qt 对外暴露业务语义，不透传 Pi 的原始字段。Promise/回调只表示命令已被桥接层接受或拒绝；真正的模型输出、工具状态和执行结束通过事件异步到达。
4. 一个 `AgentBridge` 实例只有一个活动 `PiProcess`。切换会话会先关闭旧进程，再启动新进程；存储中可以有多个会话，但不会并发运行多个 Pi 进程。
5. 会话、Pi 配置和 UI 索引是本地文件侧通道，不属于 Pi RPC 消息，但决定了启动参数、历史恢复和删除行为。

源码入口：[Qt 宿主](../qt/src/main.cpp#L49-L135)、[PiProcess](../qt/src/PiProcess.cpp#L174-L321)、[AgentBridge](../qt/src/AgentBridge.cpp#L248-L765)、[TypeScript 契约](../web/src/bridge/agent-contract.ts#L1-L85)、[QWebChannel 适配器](../web/src/bridge/agent-bridge.ts#L65-L281)。

## 2. Web UI ↔ Qt：QWebChannel 通信原理

### 2.1 建立通道

Qt 启动时将 Qt 自带的 `qwebchannel.js` 作为 `QWebEngineScript::DocumentCreation` 脚本注入页面，然后创建 `QWebChannel`，以 `agentBridge` 为名称注册 `AgentBridge` 对象，并把 channel 绑定到页面。Web 端从 `window.qt.webChannelTransport` 和 `window.QWebChannel` 获取传输对象，默认查找 `channel.objects.agentBridge`。

这意味着：

- `agentBridge` 是 Qt 注册的 QObject，不是前端自行创建的 HTTP client。
- C++ 的 `public slots` 成为 Web 可调用方法；C++ 的 `signals` 成为 Web 可订阅事件。
- 返回 `bool` 的 slot 由 QWebChannel 以 callback 传回；TypeScript 适配器再把 `true/false` 包装成 resolve/reject 的 Promise。
- `void` 方法没有接受回调；异步完成必须依赖 signal。
- `QJsonObject` 在边界上表现为 JavaScript object。

真实运行只在 Qt 宿主内启用。`createRuntimeAgentBridge()` 找不到 Qt transport 时直接失败，不会自动切到 mock；只有开发环境访问 `/e2e.html` 时，`main.tsx` 才显式注入 `createE2EAgentBridge()`。

### 2.2 Qt 对 Web 暴露的原生 API

以下是 `AgentBridge` 当前实际公开的全部 public slots。它们不是 Pi 原始 RPC API；其中只有 `openSession`、`prompt` 和 `abort` 最终会触发 Pi RPC，其他方法主要处理 UI 状态或文件系统。

| 原生 slot | Web 端调用形态 | 返回/完成方式 | 作用与关键行为 |
|---|---|---|---|
| `listSessions() -> QJsonObject` | `listSessions(callback)` | `{ok:true,sessions:[...]}`；失败为 `{ok:false,error}` | 读取 `ui/tasks.jsonc`；TypeScript 会再次校验每条记录。 |
| `suggestNewSessionFolder() -> QString` | `suggestNewSessionFolder(callback)` | 绝对路径字符串 | 按会话索引顺序返回第一个仍存在的目录；没有则返回 `~/Documents/KissWorker`。只读，不改变最近顺序。 |
| `saveSession(id,title,prompt,folderPath) -> bool` | 同名方法加 callback | `true` 接受，`false` 拒绝 | 校验并原子写入 UI 会话索引；不启动 Pi。成功后把记录置于列表首位。 |
| `deleteSession(sessionId) -> bool` | 同名方法加 callback | `true` 接受，`false` 拒绝 | 从索引移除，再按 session header 精确定位 Pi `.jsonl` 并移入系统废纸篓；目标是当前活动会话时还会关闭进程。 |
| `openSession(projectPath,sessionId) -> void` | `openSession(projectPath, sessionId)` | 不返回 Promise 结果；等待 `sessionReady` 或 `agentError` | 校验项目和会话，启动/切换 Pi，完成配置和历史握手。 |
| `prompt(sessionId,message) -> bool` | 同名方法加 callback | 只表示 JSONL 命令写入是否被接受 | 校验活动会话和 prompt 后向 Pi 写入 `prompt` 命令；输出通过事件流返回。 |
| `abort(sessionId) -> bool` | 同名方法加 callback | 只表示 `abort` 命令写入是否被接受 | 向 Pi 发送取消命令；当前没有单独的“已取消”稳定事件。 |
| `close(sessionId) -> void` | `close(sessionId)` | 调用即返回 | 只有 session ID 等于当前活动 ID 才关闭；空 ID 或迟到的旧视图 close 会被忽略。 |
| `pickProjectDirectory() -> QString` | 可选的 `pickProjectDirectory(callback)` | 用户取消时为空字符串 | 打开 Qt 原生 `QFileDialog`；路径选择能力，不是 Pi RPC。 |

TypeScript 稳定契约为 `AgentBridge`：[agent-contract.ts](../web/src/bridge/agent-contract.ts#L72-L85)。QWebChannel 原生形状和 Promise 包装见：[agent-bridge.ts](../web/src/bridge/agent-bridge.ts#L17-L49)、[agent-bridge.ts](../web/src/bridge/agent-bridge.ts#L102-L227)。

### 2.3 Qt 发给 Web 的全部 signal

| Signal | 参数 | 发送时机 |
|---|---|---|
| `sessionReady` | `(sessionId, projectPath, history)` | Pi 配置响应全部成功且 `get_messages` 历史响应成功后；重复打开同一已 ready 会话时也会再次发送。 |
| `agentEvent` | `(event: QJsonObject)` | Pi 事件被识别并成功归一化后，发送稳定的 `AgentEvent`。 |
| `agentError` | `(sessionId, code, message)` | 输入、存储、进程、协议解析或 Pi 执行错误。 |
| `sessionClosed` | `(sessionId)` | Qt 实际关闭活动会话，或删除活动会话时。 |

TypeScript 适配器目前连接 `sessionReady`、`agentEvent`、`agentError`，并将事件交给 `subscribe()`；它没有把 `sessionClosed` 转成 UI `AgentEvent`，调用方主要通过组件 cleanup 自己调用 `close()`。[连接逻辑](../web/src/bridge/agent-bridge.ts#L75-L100)

`openSession()` 在 TypeScript 侧只有一个 pending 请求槽位：快速切换会话时，第二次 open 会让第一次 Promise reject 为 `Session open superseded`；后续只有 session ID 匹配的 `sessionReady` 才能 resolve。[open 状态机](../web/src/bridge/agent-bridge.ts#L67-L125)

## 3. Qt ↔ Pi：QProcess + JSONL

### 3.1 Pi 进程如何启动

Pi 可执行文件的解析顺序是：

1. `KISS_WORKER_PI_PROGRAM`；
2. 当前源码构建布局中的 `pi/pi`；
3. `PATH` 中的 `pi`。

`PiProcess::start()` 仍要求最终路径是绝对路径、普通文件且可执行。启动使用 `QProcess::setProgram()`、`setArguments()`、`setWorkingDirectory()` 和 `setProcessEnvironment()`，没有 shell 拼接，因此项目路径、会话 ID、prompt 不会经过 shell 解释。

生产宿主默认从环境读取以下配置（默认值来自 [main.cpp](../qt/src/main.cpp#L89-L104)）：

| 环境变量 | 默认值/来源 | 用途 |
|---|---|---|
| `KISS_WORKER_PI_PROGRAM` | 无默认；随后自动发现 | Pi 可执行文件。 |
| `KISS_WORKER_PI_PROVIDER` | `openai-compatible` | 启动参数和 session 配置。 |
| `KISS_WORKER_PI_MODEL` | `gpt-5.6-luna` | 启动参数和 session 配置。 |
| `KISS_WORKER_PI_BASE_URL` | `http://127.0.0.1:8317/v1` | 非空时写入私有 `models.json`。 |
| `KISS_WORKER_PI_THINKING_LEVEL` | `low` | 启动参数和 session 配置。 |
| `KISS_WORKER_PI_API_KEY` | 优先；否则读取 `OPENAI_API_KEY`，再否则 `OPENROUTER_API_KEY` | 仅注入 Pi 子进程环境，不进入命令参数。 |

启动参数的精确顺序和条件是：

```text
pi --mode rpc --session-dir <canonical private pi data dir>
   [--session-id <sessionId>]
   [--provider <provider>]
   [--model <model>]
   [--thinking <thinkingLevel>]
```

其中 `--session-id`、`--provider`、`--model`、`--thinking` 只有对应字符串非空时才追加。当前宿主没有传 `--no-session`，所以 Pi 原生会话保持持久化。

Pi 的工作目录是用户选择项目目录的 canonical path；Pi 的配置和会话根目录是另外两棵应用私有目录：

```text
子进程 HOME                         = ~/.config/kiss_worker_beta/pi
PI_CODING_AGENT_DIR                 = ~/.config/kiss_worker_beta/pi
PI_CODING_AGENT_SESSION_DIR         = ~/.local/share/kiss_worker_beta/pi
--session-dir                       = ~/.local/share/kiss_worker_beta/pi
QProcess working directory          = 用户选择的项目目录
```

环境对象只继承 `PATH`、`LANG`、`LC_ALL`、`LC_CTYPE`、`TMPDIR`、`TERM`；再覆盖上述 Pi 目录变量。若存在 key，Qt 设置 `KISS_WORKER_PI_API_KEY`；provider 为 `openrouter` 时额外设置 `OPENROUTER_API_KEY`。API key 不作为 CLI 参数传递。[环境构造](../qt/src/PiProcess.cpp#L16-L44)、[启动参数](../qt/src/PiProcess.cpp#L185-L257)

### 3.2 自定义 provider 的配置写入

当 `baseUrl` 非空时，启动前会在私有 Pi 配置根目录写入 `models.json`，而不是写入系统 Pi 目录。该写入是 `QSaveFile` 原子提交，文件权限收紧为 owner read/write。行为是：

- 要求 `provider` 和 `model` 都非空；
- provider 的 `baseUrl` 设置为给定 URL，`api` 设置为 `openai-responses`；
- model 设置/更新 `id`、`name`、`api`、`reasoning` 和 `thinkingLevelMap`；
- 若本次有 key，配置内只写 `$KISS_WORKER_PI_API_KEY`，明文 key 通过当前子进程环境提供；
- 若本次没有 key，会尝试保留私有 `models.json` 中已有的字面量 key，并把它注入当前子进程；已有的 `$ENV_NAME` 引用不会被当作字面量 key 使用；
- 配置文件写入内容不会包含本次传入的明文 key。

`provider`/`model` 最长 256 字符且不能包含空白、NUL 或控制字符；thinking level 只接受 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`；base URL 只能是带 host 且没有 user-info 的 `http`/`https` URL。[校验与配置](../qt/src/PiProcess.cpp#L46-L169)

### 3.3 JSONL 分帧原理

Pi 的 stdout 通过 `readyReadStandardOutput` 读取，`JsonLineParser` 将任意大小的 Qt byte chunk 追加到 buffer，再查找 `\n`。因此一次 read 不等于一条消息，一条消息也可能跨多个 read。解析规则是：

- 只以 LF `\n` 作为帧结束；CRLF 的 `\r` 会从行尾去掉；
- 空白行忽略；
- 每行上限 1 MiB；无换行的 buffer 超限时清空并报错；
- 进程结束时 `finish()` 会尝试处理最后一条没有 LF 的残留行；
- JSON 必须解析为 object，数组、标量、非法 JSON 都报 parser error；
- 每一行解析成功后才发出 `jsonObjectReceived`；
- `QProcess` 使用 `SeparateChannels`，当前只消费 stdout，不把 stderr 转成 Pi 事件。

Qt 向 Pi 写入时则把 `QJsonObject` compact-serialize，追加一个 LF，调用 `QProcess::write()`，并等待最多 1 秒写入完成；写入不完整或超时会返回 `false`。[JSONL parser](../qt/src/JsonLineParser.cpp#L12-L61)、[写命令](../qt/src/PiProcess.cpp#L302-L320)

## 4. Pi RPC 命令 API：项目实际使用的子集

### 4.1 命令总表

Pi 原生命令行支持更多 RPC 能力；当前 Kiss Worker 只从 C++ `PiProcess` 发出下表五类命令。项目不设置请求 `id`，因此不依赖 response ID 做关联，而是依靠单一子进程、命令顺序和 `command` 字段处理响应。

| 命令 | 实际 JSONL 请求 | 何时发送 | 响应处理 |
|---|---|---|---|
| `set_model` | `{"type":"set_model","provider":"<provider>","modelId":"<model>"}` | 打开 session 时 provider/model 都非空 | 必须 `success:true`；失败关闭 session。 |
| `set_thinking_level` | `{"type":"set_thinking_level","level":"<level>"}` | 打开 session 时 level 非空 | 必须 `success:true`；失败关闭 session。 |
| `get_messages` | `{"type":"get_messages"}` | 启动和配置命令写入后 | 必须返回 `data.messages` 数组；成功后参与 ready 握手。 |
| `prompt` | `{"type":"prompt","message":"<message>"}` | 初始 prompt 或 follow-up | 只等待写入接受；Pi 的 command response 被忽略，执行事件异步返回。 |
| `abort` | `{"type":"abort"}` | 用户点击“停止执行” | 只等待写入接受；当前不把响应转发到 Web。 |

Pi 官方 RPC 的 `id`、prompt 图片、`streamingBehavior` 等能力不在当前 `PiProcess` API 中；Kiss Worker 也没有发送 `get_state`、队列控制、压缩控制或其他未列出的命令。不要把官方完整 RPC 文档中的字段误认为当前 bridge 已支持。

### 4.2 response 格式和处理规则

项目识别的 response 基本形状是：

```json
{"type":"response","command":"<command>","success":true}
```

失败通常可带 `error`：

```json
{"type":"response","command":"get_messages","success":false,"error":"..."}
```

`get_messages` 成功时必须包含：

```json
{
  "type": "response",
  "command": "get_messages",
  "success": true,
  "data": {"messages": []}
}
```

处理细节：

- `set_model` 和 `set_thinking_level` 的失败响应会发 `PI_SESSION_CONFIG_FAILED`，停止并清理当前 session。
- `get_messages` 的失败响应、缺少 `data.messages` 或 `messages` 不是数组，会发 `PI_SESSION_HISTORY_FAILED`，停止并清理当前 session。
- `prompt` 和 `abort` 的 response 在 C++ 中不产生 Web 事件；成功/失败的即时结果只体现在命令写入返回值。Pi 继续通过 `agent_start`、流式更新和 `agent_end` 反馈执行结果。
- 未知 `command` 的 response 被忽略。
- response 没有在项目中通过 request ID 关联；不要在同一 `PiProcess` 中自行并发发送依赖顺序之外的命令。

## 5. Pi stdout 事件 API 与 Qt 归一化

### 5.1 事件生命周期

一个正常新 session 的实际顺序是：

```text
Qt 启动 Pi
  ├─ Pi 可能输出 {type:"session", id:...}       （只做 ID 校验）
  ├─ Qt -> {type:"set_model", ...}               （可选）
  ├─ Qt -> {type:"set_thinking_level", ...}      （可选）
  ├─ Qt -> {type:"get_messages"}
  ├─ Pi -> response(set_model / thinking / get_messages)
  ├─ Qt 发 sessionReady + AgentEvent(session_ready)
  └─ Web UI 若历史为空，再发送 {type:"prompt", ...}
```

一次 prompt 的典型顺序：

```text
Web -> Qt prompt() -> Qt -> Pi {type:"prompt",message:...}
                              ├─ response(prompt)       （Qt 忽略）
                              ├─ agent_start
                              ├─ message_update(text_delta / thinking_delta)
                              ├─ tool_execution_start
                              ├─ tool_execution_update
                              ├─ tool_execution_end
                              ├─ message_end / turn_end  （错误时才映射）
                              └─ agent_end
```

Pi 不一定输出启动 `session` 事件；当前实现把 `get_messages` 的成功响应作为“进程已准备好、可以 prompt”的证据。因此 `session` 事件不是 ready 信号，缺少它仍可成功打开。[握手状态](../qt/src/AgentBridge.cpp#L378-L476)、[ready 判断](../qt/src/AgentBridge.cpp#L755-L765)

### 5.2 原始事件到稳定 AgentEvent 的映射

以下是 C++ 生产路径实际处理的完整事件范围。除明确列出的字段外，Pi 原始字段会被丢弃，不会透传到 Web。

| Pi stdout `type` | 读取的原始字段 | Qt 发给 Web 的事件 | 处理规则 |
|---|---|---|---|
| `session` | `id` | 不直接发；最终由握手发 `session_ready` | `id` 必须非空且等于当前活动 session ID；不匹配发 `SESSION_MISMATCH` 并清理。 |
| `agent_start` | 无 | `{type:"agent_start",sessionId}` | 重置本轮错误去重状态。 |
| `message_update` | `assistantMessageEvent.type`, `.delta` | `text_delta` 或 `thinking_delta` | 只支持两种子事件；`delta` 必须是 string，空字符串也有效。缺少/不支持的子事件被忽略；非法 delta 发 `PI_RPC_INVALID_OUTPUT`。 |
| `tool_execution_start` | `toolCallId`, `toolName` | `tool_start` | 两个字段都必须非空；`args` 被丢弃。 |
| `tool_execution_update` | `toolCallId`, `toolName`, `partialResult` | `tool_update` | 输出由 Qt 转成 string；不带 `isError`。 |
| `tool_execution_end` | `toolCallId`, `toolName`, `result`, `isError` | `tool_end` | 输出由 Qt 转成 string；`isError` 由 JSON bool 读取，缺失时 Qt 默认成 false。 |
| `message_end` | `message.stopReason`, `message.errorMessage` | 仅错误时发 `agent_error` | `stopReason` 为 `error`/`aborted` 才发；正常结束被忽略。 |
| `turn_end` | `message.stopReason`, `message.errorMessage` | 仅错误时发 `agent_error` | 与 `message_end` 使用同一去重标记，保证一轮只发一次错误。 |
| `agent_end` | 无 | `{type:"agent_end",sessionId}` | `messages` 等原始字段被丢弃。 |
| `response` | `command`, `success`, `data`, `error` | 不直接发 | 只处理配置和历史握手；prompt/abort 等响应忽略。 |
| 其他 type | — | 无 | 当前 C++ 静默丢弃，未生成诊断事件。 |

稳定事件的 TypeScript 联合类型见 [agent-contract.ts](../web/src/bridge/agent-contract.ts#L38-L70)。C++ 映射代码见 [AgentBridge::handlePiObject](../qt/src/AgentBridge.cpp#L534-L669)。

### 5.3 工具输出的字符串化

`tool_update` 使用 `partialResult`，`tool_end` 使用 `result`。Qt 的 `jsonValueText()` 规则为：

1. string 原样返回；
2. object 且 `content` 是数组时，提取其中 `type == "text"` 的 block，按换行拼接；
3. 其他类型 compact-serialize 成 JSON 字符串；
4. null/undefined 走 compact JSON 转换结果。

因此 UI 收到的 `output` 永远是 string，Pi 的结构化工具结果不会以原始 JSON 形状出现在稳定契约中。

### 5.4 `message_end` / `turn_end` 错误去重

Pi 可能对同一次失败分别发送 `message_end` 和 `turn_end`。Qt 在 `agent_start` 时将 `currentTurnErrorReported_` 清零；第一次看到 `stopReason == "error"` 或 `"aborted"` 时发送：

```json
{
  "type": "agent_error",
  "sessionId": "<active-session-id>",
  "code": "PI_AGENT_ERROR",
  "message": "<errorMessage 或通用错误文本>"
}
```

第二个错误结束事件只被消费，不再重复发错。随后正常的 `agent_end` 仍会发送；Web UI 根据本轮已发生过错误将最终状态保留为 error。

`abort` 当前没有专门的 `aborted` UI 事件；如果 Pi 仅返回 `agent_end` 而未通过 `message_end`/`turn_end` 报错，前端会把这次运行视为完成。这是当前实现行为，不是额外的取消语义。

## 6. AgentEvent 稳定契约

| `type` | 字段 | 前端用途 |
|---|---|---|
| `session_ready` | `sessionId` | 标记桥接层握手完成；`openSession()` Promise 实际由 `sessionReady` signal resolve。 |
| `agent_start` | `sessionId` | 新一轮开始，清除上轮错误并显示运行中。 |
| `thinking_delta` | `sessionId`, `delta` | 追加到一个“Pi 思考”执行步骤。 |
| `text_delta` | `sessionId`, `delta` | 追加助手文本；不提供累计全文快照。 |
| `tool_start` | `sessionId`, `toolCallId`, `toolName` | 建立工具执行步骤。 |
| `tool_update` | `sessionId`, `toolCallId`, `toolName`, `output` | 更新工具步骤的 detail。 |
| `tool_end` | `sessionId`, `toolCallId`, `toolName`, `output`, `isError` | 完成工具步骤，并在错误时显示失败文本。 |
| `agent_end` | `sessionId` | 结束当前运行；若本轮无错误则 UI 状态为 completed。 |
| `agent_error` | `sessionId`, `code`, `message` | 显示错误并将当前执行标记为 error。 |

前端还会按 session ID 过滤迟到事件：会话组件收到非当前 `props.session.id` 的事件会直接丢弃。Qt 切换会话时先停止旧进程并发 `sessionClosed`，因此旧 Pi 输出不会继续被新会话消费。[事件消费](../web/src/ui/features/conversation/ConversationView.tsx#L109-L260)

## 7. 会话 API、持久化和历史恢复

### 7.1 会话 ID 的实际来源

当前实现的会话 ID 由 Home 页 `createSessionRecord()` 使用 `crypto.randomUUID()` 生成；Qt 不重新计算 ID，只校验并原样传给 Pi 的 `--session-id`。因此：

- 同一项目目录可以有多个不同的 Pi 原生 session；
- 重新打开已保存会话时，使用记录中同一个 ID；
- 当前源码没有实现规格文本曾描述的“由项目路径 SHA-256 前缀生成稳定 ID”；
- “稳定”来自持久化会话记录，而不是从项目路径重新派生。

这一区分很重要：不要根据旧规格自行在 Web 或 Qt 中重算 session ID。[ID 生成](../web/src/ui/features/home/task-state.ts#L23-L35)、[Qt 接收 ID](../qt/src/AgentBridge.cpp#L378-L445)

### 7.2 新建、打开、继续对话的真实时序

**新建会话**：

1. Home 页取得目录（Qt `pickProjectDirectory` 或已有默认建议）和首条 prompt。
2. 前端生成 `{id,title,prompt,folderPath,status:"recent"}`。
3. `App.openSession()` 先调用 Qt `saveSession()`；成功后才切换到 `/conversation/<id>`。
4. `ConversationView` mount 后订阅事件并调用 `openSession(folderPath,id)`。
5. Qt 启动 Pi、发配置命令和 `get_messages`；历史为空时 `sessionReady` resolve 后，前端再调用 `prompt()` 发送首条 prompt。

**打开已有会话**：

1. App 启动时调用 `listSessions()` 读取 `tasks.jsonc`。
2. 用户从侧栏选择记录，只改变路由，不重复 `saveSession()`。
3. ConversationView 调用 `openSession()`，Qt 使用同一 `--session-id` 和私有 `--session-dir`。
4. `get_messages` 返回非空历史时，前端直接渲染历史，不重复发送记录中的首条 prompt。

**继续对话**：

1. 当前会话 ready 且前一轮结束后，前端追加一对本地 live message。
2. `prompt(sessionId,message)` 只向同一个 Pi 进程写入新 prompt。
3. 增量事件更新当前 assistant message；`agent_end` 后允许再次发送。

当前 `TaskComposer` 的提交对象只有 `folderPath` 和 `prompt`；界面中的上下文文件名、能力选择和 `/` 菜单状态没有进入 `AgentBridge` 或 Pi RPC payload。因此这些控件目前是 UI 状态，不应被描述为已经传给 Pi 的上下文/工具配置。[提交类型与 payload](../web/src/ui/components/use-task-composer.ts#L8-L22)、[实际提交](../web/src/ui/components/use-task-composer.ts#L209-L222)

相关调用入口：[App.tsx](../web/src/ui/app/App.tsx#L35-L79)、[ConversationView.tsx](../web/src/ui/features/conversation/ConversationView.tsx#L263-L364)。

### 7.3 `get_messages` 到 AgentSessionHistory 的映射

Qt 只接受 `response.data.messages` 数组，然后把 Pi 原生消息转换成 UI 稳定历史：

| Pi message `role` | 稳定历史映射 |
|---|---|
| `user` | `id = history-<原数组索引>`；content 经 `historyText()` 提取；tools 为空；status `completed`。 |
| `assistant` | 提取 string content 或 text blocks；`toolCall` blocks 先生成工具占位；`stopReason` 为 `error`/`aborted` 时 status `error`，并保留 string `errorMessage`。 |
| `toolResult` | 找到最近 assistant message；按 `toolCallId` 更新/追加 tool `{id,name,output,isError}`。 |
| `bashExecution` | 找到最近 assistant message；生成 `id = bash-<原数组索引>`、`name = bash`；`cancelled` 或非零 `exitCode` 转为 `isError:true`。 |
| 其他 role | 忽略。 |

`history` 的外形是：

```json
{
  "messages": [
    {
      "id": "history-0",
      "role": "user",
      "content": "历史问题",
      "tools": [],
      "status": "completed"
    },
    {
      "id": "history-1",
      "role": "assistant",
      "content": "历史回答",
      "tools": [
        {"id":"call-1","name":"read","output":"历史内容","isError":false}
      ],
      "status": "completed"
    }
  ]
}
```

解析实现：[historyFromPiMessages](../qt/src/AgentBridge.cpp#L110-L231)；fake Pi 和 Qt 测试覆盖了 user、assistant、toolResult、错误 assistant 和空历史：[fake_pi.cpp](../qt/tests/fake_pi.cpp#L77-L121)、[agent_bridge_test.cpp](../qt/tests/agent_bridge_test.cpp#L282-L368)。

### 7.4 UI 索引 API 不是 Pi RPC

`tasks.jsonc` 是 Kiss Worker 自己的索引，schema 当前为 version `1`：

```json
{
  "version": 1,
  "sessions": [
    {
      "id": "session-id",
      "title": "会话标题",
      "prompt": "首条任务",
      "folderPath": "/Users/example/project",
      "status": "recent"
    }
  ]
}
```

`listSessions` 对无文件返回空列表；对损坏/非法索引返回 `{ok:false,error}`，不会用空列表覆盖坏文件。`saveSession`、`deleteSession` 的文件写入是 owner-only 权限和原子替换。删除时 Qt 在私有 Pi 数据根递归查找 `.jsonl`，读取每个文件首行（上限 64 KiB），只有首行 `type == "session"` 且 `id` 精确匹配才移入废纸篓；不会按文件名猜测目标。[索引与删除](../qt/src/AgentBridge.cpp#L263-L376)、[精确查找](../qt/src/AgentBridge.cpp#L785-L827)

## 8. 错误 API 与失败语义

### 8.1 Qt `agentError` 错误码

| code | 来源/触发条件 | 是否可能带 session ID |
|---|---|---|
| `INVALID_PROJECT` | 打开时项目路径不是绝对、存在且为目录，或无法 canonicalize | 通常为空 |
| `INVALID_SESSION` | `openSession`/`deleteSession` 的 session ID 为空、超长或包含 `/`、`\\`；保存数据的必填文本不合法时也可能使用此码 | 通常为空 |
| `UNKNOWN_SESSION` | prompt/abort/删除时找不到活动或索引中的会话 | 是 |
| `INVALID_PROMPT` | prompt 为空白或超过 1 MiB | 是 |
| `PI_NOT_READY` | Pi 未运行或尚未完成 ready 握手 | 是 |
| `PRIVATE_STORAGE_UNAVAILABLE` | 四个私有存储根无法创建、canonicalize、区分或收紧权限 | 通常为空 |
| `PI_START_FAILED` | executable/目录/启动选项/模型配置文件在 `start()` 前校验失败 | 是 |
| `PI_SESSION_CONFIG_FAILED` | `set_model` 或 `set_thinking_level` 被 Pi 拒绝/返回失败 | 是 |
| `PI_SESSION_HISTORY_FAILED` | `get_messages` 被拒绝、失败或响应结构不合法 | 是 |
| `SESSION_MISMATCH` | Pi `session` header 的 id 与活动会话不一致 | 是 |
| `PI_RPC_INVALID_OUTPUT` | stdout 行非法 JSON、非 object、超长，或 text/thinking delta 不是 string | 是/可能为空 |
| `PI_PROCESS_ERROR` | QProcess 报错；对 Web 隐去 Qt 具体错误文本 | 是 |
| `PI_SESSION_NOT_READY` | Pi 在 ready 握手前退出 | 是 |
| `PI_PROCESS_EXITED` | 已 ready 后 Pi 以非零码异常退出 | 是 |
| `PI_AGENT_ERROR` | Pi 的 `message_end`/`turn_end` 报 `error` 或 `aborted` | 是 |
| `SESSION_STORAGE_ERROR` | 读取/写入 UI 会话索引失败 | 通常为空 |
| `SESSION_DELETE_FAILED` | Pi 历史无法移入废纸篓；若 rollback 也失败，message 会说明 | 是 |

`handleProcessError()` 不把 QProcess 的底层错误字符串发给 UI，而是返回通用 `Pi process failed to start or communicate.`；parser error 则会带解析器产生的说明。[错误处理](../qt/src/AgentBridge.cpp#L671-L694)

### 8.2 Promise、callback 和错误事件的关系

- `saveSession`、`deleteSession`、`prompt`、`abort` 的 C++ `false` 会让 TypeScript Promise reject 为 `Agent bridge rejected <operation>`；具体业务错误同时通过 `agentError` signal 发出。
- `listSessions` 的 `{ok:false,error}` 会由 TypeScript 解析器转成具体 message 的 Promise rejection；其格式非法也会 reject `Invalid persisted session data`。
- `openSession` 的 native slot 本身是 void；适配器的 Promise 只在匹配的 `sessionReady` signal 到达时 resolve。打开过程中的匹配 `agentError` 会 reject pending open，并同时广播 `agent_error`。
- `close` 是 fire-and-forget；空/旧 ID 被 C++ 静默忽略。
- 前端在 `openSession` catch 中会补一个 TypeScript 本地 `BRIDGE_ERROR` 事件；在 abort Promise reject 时会补 `ABORT_FAILED`。这两个不是 Qt/Pi 原生错误码。[错误包装](../web/src/bridge/agent-bridge.ts#L127-L227)、[UI fallback](../web/src/ui/features/conversation/ConversationView.tsx#L297-L356)

## 9. 取消、关闭、切换和删除

### 9.1 abort

```text
Web 点击“停止执行”
  -> bridge.abort({sessionId})
  -> QWebChannel AgentBridge::abort()
  -> PiProcess::abort()
  -> Pi stdin: {"type":"abort"}\n
  <- Pi 后续事件（通常是 agent_end，错误时可能还有 agent_error）
```

`abort()` 不等待 Pi 的业务确认，只确认本地管道写入成功。若 Pi 无响应，当前代码没有单独的 abort timeout；只有显式 close/切换/析构时，`stop()` 才会关闭 stdin，等待 1 秒，随后 terminate，再等待 1 秒，最后 kill。[停止流程](../qt/src/PiProcess.cpp#L284-L296)

### 9.2 close 与切换

- ConversationView mount 时 `subscribe`，cleanup 时 unsubscribe 并对当前 session 调用 close。
- Qt 收到不同 session 的 `openSession` 时，先 `stoppingIntentionally_ = true`、停止旧 `PiProcess`、清理状态、发旧 `sessionClosed`，再建立新进程。
- 旧视图迟到的 close 如果 session ID 不再是 active ID，会直接 return，不会误杀替代会话。
- 进程的意外退出不会自动重启；ready 前报告 `PI_SESSION_NOT_READY`，ready 后非零退出报告 `PI_PROCESS_EXITED`。

### 9.3 delete

删除活动会话的顺序是：

1. 先从 UI 索引构造移除后的数组。
2. 以 session header 精确找到 Pi `.jsonl`。
3. 原子写回索引。
4. 将匹配历史移入系统废纸篓；移动失败则尝试恢复原索引。
5. 若目标是活动会话，关闭进程并发 `sessionClosed`。

前端删除活动会话成功后按侧栏顺序打开下一条/上一条；没有剩余会话则回 Home。删除非活动会话不会影响当前 Pi 进程。[App 删除交互](../web/src/ui/app/App.tsx#L83-L124)

## 10. 当前代码中两个“事件解析器”不要混淆

仓库同时存在 C++ 生产解析和一个 TypeScript 纯函数解析器：

| 实现 | 当前角色 | 特征 |
|---|---|---|
| `qt/src/JsonLineParser.cpp` + `AgentBridge::handlePiObject` | 真实 Qt 运行时 | 负责 byte chunk/LF 分帧、Pi response、session 握手、历史转换和稳定事件发送；这是生产事实来源。 |
| `web/src/bridge/pi-rpc-events.ts` | 独立测试/备用映射 | 接受“已经切好的一整行 string”，返回 `event` 或 `ignored`；当前没有被 `main.tsx`、`agent-bridge.ts` 或 UI import。 |

TypeScript 解析器会把 `session` 直接映射成 `session_ready`，并把 malformed/unknown/unsupported line 返回为 `ignored`；C++ 生产路径则把 `session` 只用于 ID 校验，ready 仍依赖 `get_messages`，非法输出发 `agentError`。它的测试只证明纯函数的预期映射，不证明真实 Qt runtime 正在使用它。[备用解析器](../web/src/bridge/pi-rpc-events.ts#L1-L150)、[对应测试](../web/tests/pi-rpc-events.test.ts#L1-L174)

因此，若未来要扩展 Pi 事件，必须同步考虑 C++ `handlePiObject`、TypeScript 稳定契约和 UI 消费；不能只修改备用 TypeScript 解析器。

## 11. 源码与旧规格的差异

本仓库同时保留设计规格和已落地代码；涉及调用名、字段和时序时，应以当前源码为准。已确认的差异包括：

- `SPEC-pi-rpc-integration.md` 中的早期示例使用 `listTasks`、`saveTask`、`openProjectSession`；当前实际 public slots 和 TypeScript `AgentBridge` 使用 `listSessions`、`saveSession`、`openSession`，另有 `suggestNewSessionFolder`。
- 当前稳定事件包含 `thinking_delta`；早期规格的 `AgentEvent` 示例未列出它。
- 早期规格描述项目路径 SHA-256 前缀 session ID；当前 Home 页使用 `crypto.randomUUID()`，Qt 直接复用该 ID。
- 早期规格要求未知事件记录诊断事件或映射为通用错误；当前 C++ 对未知 `type` 和多数不支持的子事件静默忽略，只有 JSONL/文本字段等明确非法输出会报 `PI_RPC_INVALID_OUTPUT`。

这些差异不改变本文对当前运行时的描述；如果要让实现重新遵循规格，属于公共契约或协议变更，应单独评审。

## 12. 安全和边界约束

- 用户目录、项目路径和 prompt 均通过参数/JSON 写入，不经过 shell。
- Web UI 不能执行任意 shell，不能读取任意应用文件，也不能修改 Pi 配置；Pi 原始 JSON 不越过 Qt 边界。
- Pi 配置/会话与系统 Pi 目录分离；但未打包、未签名、未启用 macOS App Sandbox 时，这只是应用层目录约束，不等同于 OS 文件访问沙箱。
- API key 只通过 Qt 子进程环境和私有 Pi 配置引用传递，不进 CLI 参数、Web `localStorage`、URL、普通日志或 session 文本。
- Qt 对项目、存储根、session ID、prompt 和 Pi 输出做边界检查；发现私有目录 root 重合、路径无效或协议输出不合法时 fail closed。
- 未知 Pi 事件当前静默忽略，既不会透传，也不会自动升级成诊断事件；这是实现现状，不能解读为“所有 Pi 事件都已支持”。

目录和文件格式的补充约定见[数据与配置文件管理规范](data-and-config-management.md)，开发运行入口见[Pi RPC 开发运行](pi-rpc-dev.md)。

## 13. 测试如何验证这些交互

Qt 测试通过 `fake_pi` 可执行文件模拟真实子进程：读取启动参数和环境，按 stdin 每行解析命令，再向 stdout 写 compact JSONL 并 flush。覆盖了：

- 私有 `HOME`、Pi 配置/会话目录和项目 cwd；
- provider/model/thinking 启动参数及 key 不进入参数；
- `set_model`、`set_thinking_level`、`get_messages` 握手；
- prompt → `agent_start` → `message_update` → `agent_end`；
- 历史恢复、空历史、缺少 startup session 事件；
- Pi agent error 的 message_end/turn_end 去重；
- 非法项目、未知 session、会话切换和精确删除。

对应入口：[fake_pi.cpp](../qt/tests/fake_pi.cpp#L10-L153)、[PiProcess 测试](../qt/tests/pi_process_test.cpp#L40-L235)、[AgentBridge 测试](../qt/tests/agent_bridge_test.cpp#L70-L465)。前端 QWebChannel 测试则验证 callback→Promise、signal→subscribe、pending open supersede、持久化数据校验和 runtime 不回退 mock：[qwebchannel-agent-bridge.test.ts](../web/tests/qwebchannel-agent-bridge.test.ts#L86-L323)。

推荐验证命令：

```sh
npm --prefix web test
cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug
cmake --build qt/build
ctest --test-dir qt/build --output-on-failure
```
