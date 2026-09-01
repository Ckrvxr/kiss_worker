# Spec: Node Core Architecture

状态：已批准
模块 ID：`node-core-architecture`
能力图：[CAPABILITY-MAP-node-core.md](../capability-maps/CAPABILITY-MAP-node-core.md)

## Objective

将 Kiss Worker 从当前的 `Web → QWebChannel → C++ AgentBridge → JSONL → Node → Pi SDK` 收敛为以 Node Core 为唯一业务权威的模块化单体：

```text
                         ┌─ Pi SDK
Official Web ─ HTTP/WS ─ Node Core ─ SQLite / Pi native storage
                         ↑
Qt Shell ─ process lifecycle, tray, window and native capabilities
```

本机 Qt WebView 和未来远程浏览器使用同一份官方 Web 客户端和同一套网络协议。Node Core 直接管理 Pi SDK、会话、任务、设置和持久化；Web 只保存短期展示状态；Qt 只保留桌面生命周期与少量原生能力。

成功的核心标志是：普通浏览器在没有 Qt/QWebChannel 的情况下能通过 Node Core 完成真实 Pi 会话，而 Qt 不再中转任何业务请求或事件。

## Assumptions

1. Node Core 永远只服务 Kiss Worker 官方客户端，不建设第三方公开 API 生态。
2. Node Core 是可独立运行的产品边界；Qt 是默认启动器和桌面宿主，但不是 Node 运行的必要条件。
3. Pi SDK 与 Node Core 同进程运行。当前不为 Pi 保留 worker、子进程或 JSONL RPC 层。
4. Kiss Worker 应用元数据改用 SQLite 作为权威存储；Pi 会话和凭据继续由 Pi SDK 使用原生格式管理。
5. 客户端采用“服务器快照 + WebSocket 事件”同步；不做离线写入、CRDT 或客户端数据库镜像。
6. 桌面窗口关闭时 Qt 留在托盘并继续管理 Node；用户明确退出 Kiss Worker 时，Qt 优雅停止 Node 后退出。
7. 当前版本号不变，允许一次性破坏式切换；不保留旧 bridge 兼容层，不实施旧 JSONC 数据迁移。
8. VPN 可达性、设备配对与撤销属于下游 `remote-access` 模块；本规格只消除对远程接入的架构阻塞。

## Scope

### In scope

- 新建独立 Node Core 包，直接加载 Pi SDK，拥有应用服务和运行时状态。
- 新建单一共享 TypeScript 协议包，定义查询、命令、快照、事件和错误的运行时 schema。
- Node Core 提供同源 HTTP JSON 和 WebSocket 协议，并在生产模式提供已构建的 Web 资源。
- Web 使用网络 client adapter 替换 QWebChannel `AgentBridge` adapter，本机和远程不分叉业务路径。
- SQLite 保存 Kiss Worker 的会话索引、设置、命令幂等性记录和必要的应用元数据。
- Node Core 继续使用隔离的 Pi 配置/数据目录，通过 Pi SDK 管理模型、凭据和原生 Session。
- Qt 缩减为窗口、托盘、Node 进程生命周期、本地页面加载与少量原生能力。
- Node 支持无 Qt 的 headless 启动和真实浏览器连接。
- 在替代路径达到功能对等后，一次性删除 C++ `AgentBridge`、`PiControlProcess`、JSONL sidecar 和 Web QWebChannel 业务 adapter。

### Out of scope

- ZeroTier、Tailscale、EasyTier 或其他 VPN 的安装、管理和自动配置。
- 设备配对、撤销、远程网卡监听和公网中继服务。
- 第三方 API、插件协议、多版本 API 兼容和 SDK 发布。
- 微服务、按会话分进程、Pi worker 池、消息中间件或分布式数据库。
- 离线命令、多主写入、CRDT、客户端数据库或 Web 业务状态持久化。
- 团队成员、角色权限或共享工作区。
- 重新设计已有模型接入、会话事件合并或页面交互。

## Architecture and Ownership

| Layer                    | Owns                                                                | Must not own                           |
| ------------------------ | ------------------------------------------------------------------- | -------------------------------------- |
| Node application core    | 会话、任务、设置、模型操作、命令排序、快照生成和错误语义            | HTTP 框架细节、Qt/Web 展示状态         |
| Pi runtime adapter       | `ModelRuntime`、`SessionManager`、`createAgentSession`、Pi 事件投影 | Kiss Worker 索引、Web DTO、Qt 生命周期 |
| Storage                  | SQLite 事务、Pi 目录边界、回收站删除和仓储接口                      | UI 展示逻辑、Pi SDK 事件解释           |
| HTTP/WebSocket transport | 认证边界、schema 校验、请求关联、状态码和事件封装                   | 业务规则、SQLite 直接查询              |
| Official Web client      | 路由、组件、快照投影和短期 UI 状态                                  | Pi SDK、文件系统、权威业务状态         |
| Qt Shell                 | 窗口、托盘、Node 进程、系统通知、原生目录选择等平台能力             | 会话、设置、模型、Pi 事件、应用数据库  |

Node 内部保持模块化单体：依赖只能从 transport 和 platform adapter 指向 application core，再由 application core 依赖 Pi/storage 接口。Pi 和 SQLite 实现不能反向导入 transport 或 Web 类型。

application core 使用以 `SessionId` 为 key 的 `SessionRegistry`，不保留全局唯一 `activeSession`。所有会话命令都显式带会话身份，同一会话的 Pi 变更按服务器权威顺序串行化；多个客户端只是同一份会话状态的观察者和命令来源。

## Process and Lifecycle Contract

### Desktop mode

1. Qt 以随机本地端口启动 Node Core，等待一次性启动就绪信号。
2. Node 默认只绑定 loopback，生产模式直接提供 Web 静态资源和 API。
3. Qt 加载 Node 提供的同源页面，Web 直接连接 Node，不经 Qt 转发。
4. 关闭主窗口只隐藏窗口，Qt 和 Node 继续在托盘运行。
5. 用户明确退出时，Qt 先请求 Node 停止接受新命令并完成有界的优雅关闭，超时后终止子进程。
6. Node 意外退出时，Qt 显示明确故障状态，可以重启 Node；不回退到 mock 或旧 bridge。

Qt 与 Node 之间可以保留“启动参数 + 一次性就绪信号 + 关闭信号”的进程控制通道，但该通道不得承载任何业务命令或 Pi 事件。

### Headless mode

- Node Core 可以通过 CLI 参数显式选择监听地址、端口和存储根目录。
- headless 模式必须提供与桌面模式完全相同的业务 API 和 Web 资源。
- 当前规格只要求 loopback 安全启动；非 loopback 绑定必须由 `remote-access` 规格定义后才能开放。

## Official Client Protocol

### Transport

- HTTP JSON 承载健康检查、快照、详情查询和状态变更命令。
- WebSocket 只承载服务器事件和连接控制消息；客户端业务写入仍通过 HTTP，避免两套错误和幂等语义。
- 生产 Web 和 API 同源。服务器禁止宽泛 CORS，校验 `Host`/`Origin`，并为每次启动生成本地访问凭据。
- 所有输入和输出在 HTTP/WebSocket 边界通过共享运行时 schema 验证；内部应用服务使用已验证类型。

### Minimum endpoints

| Method        | Path                                              | Input                                   | Output                      |
| ------------- | ------------------------------------------------- | --------------------------------------- | --------------------------- |
| `GET`         | `/api/health`                                     | —                                       | `HealthSnapshot`            |
| `GET`         | `/api/snapshot`                                   | —                                       | `AppSnapshot`               |
| `GET`         | `/api/sessions?cursor=<opaque>&pageSize=<1..100>` | optional cursor; default page size `50` | `Paginated<SessionSummary>` |
| `GET`         | `/api/sessions/:sessionId`                        | branded `SessionId`                     | `SessionSnapshot`           |
| `POST`        | `/api/commands`                                   | `CommandEnvelope<OfficialCommand>`      | `CommandReceipt`            |
| `GET` upgrade | `/api/events`                                     | authenticated connection                | `ServerEvent` stream        |

`OfficialCommand` 是受控的 discriminated union，覆盖现有官方客户端能力：会话创建/打开/删除、prompt 提交、abort、模型和思考强度切换、应用设置、供应商与模型管理。每个 variant 有独立输入和结果 schema，不接受任意方法名或未校验 payload。

### Envelope and error semantics

```ts
type CommandEnvelope<TCommand extends OfficialCommand> = {
  clientCommandId: string;
  command: TCommand;
};

type CommandReceipt<TResult = unknown> =
  | {
      clientCommandId: string;
      state: "accepted";
      acceptedRevision: number;
    }
  | {
      clientCommandId: string;
      state: "succeeded";
      acceptedRevision: number;
      result: TResult;
    }
  | {
      clientCommandId: string;
      state: "failed" | "unknown";
      acceptedRevision: number;
      error: ApiError["error"];
    };

type ApiError = {
  error: {
    code: string;
    message: string;
    details?: unknown;
    retryable: boolean;
  };
};
```

- 状态变更使用客户端为一次意图生成并在重试时复用的 `clientCommandId`。
- Node 在 SQLite 中以唯一约束原子声明该 ID；相同 ID 与相同 payload 返回已知 receipt，相同 ID 与不同 payload 返回 `422`。凭据类命令只保存抗碰撞 payload 指纹和脱敏结果，不保存原始 payload。
- 命令运行中收到相同请求时返回 `202` 和现有 `accepted` receipt，不进入第二次执行。已终结命令返回已存储的 `succeeded`/`failed` receipt。
- 命令意图必须在调用 Pi 或其他外部效果前持久化。Node 在故障后无法证明效果是否发生时，receipt 转为 `unknown`，不自动重放不安全命令。
- 当前个人工作站版不为 command receipt 设置 TTL，使其长于所有官方客户端重试路径；若未来需要清理策略，必须单独定义最长可重试窗口。
- 验证失败使用 `422`，未认证使用 `401`，不允许使用 `403`，不存在使用 `404`，状态冲突使用 `409`，内部故障使用不泄露细节的 `500`。
- API 不返回 Pi SDK 对象、SQLite 行、本地密钥或内部堆栈。

### Snapshot and event synchronization

```ts
type AppSnapshot = {
  serverInstanceId: string;
  stateRevision: number;
  eventSequence: number;
  recentSessions: Paginated<SessionSummary>;
  settings: AgentSettings;
  modelCatalog: AgentModelCatalog;
  runtime: RuntimeSnapshot;
};

type ServerEvent<TEvent extends OfficialServerEvent> = {
  serverInstanceId: string;
  sequence: number;
  stateRevision: number;
  eventId: string;
} & TEvent;

type OfficialServerEvent =
  | { type: "session.updated"; payload: SessionSummary }
  | { type: "runtime.updated"; payload: RuntimeSnapshot }
  | { type: "agent.event"; payload: AgentEvent };
```

1. WebSocket 连接就绪后，客户端请求服务器快照，并在快照返回前缓冲事件。
2. 客户端应用快照后，只处理同一 `serverInstanceId` 且 `sequence > eventSequence` 的事件。
3. 发现 sequence 缺口、服务器实例变化、schema 失配或重连时，客户端放弃本地权威假设并重新拉取快照。
4. Pi 流式事件继续保留 `turnId`、`messageId`、`toolCallId` 和 `eventId`；Node 直接投影为官方协议事件，Qt 不参与去重或归属推断。
5. 客户端不在断线期间接受业务写入；恢复连接前必须先同步服务器状态。

## Persistence Contract

- SQLite 是 Kiss Worker 会话摘要、任务索引、UI 设置和命令幂等性记录的唯一权威存储。
- 所有多表状态变更在一个 SQLite 事务中完成；命令 ID 由数据库唯一约束声明，不使用“先查询后插入”。
- Pi Session、模型配置和凭据保持 Pi SDK 原生格式，Node 不将完整 Pi 历史复制进 SQLite。
- SQLite 中只保存凭据状态和引用，不保存 API Key、OAuth token 或其他完整 secret。
- Web 不使用 Local Storage/IndexedDB 保存服务器业务状态；现有本地化偏好可在本轮一并收归 Node 设置。
- 用户请求删除会话时，应用元数据与 Pi 原生文件遵循可恢复删除策略；文件移入系统回收站，不永久删除。
- 由于当前版本未稳定，旧 `tasks.jsonc` 和 UI JSONC 设置不迁移、不继续读取；原文件保留不动，不在切换过程中删除。

## Native Shell Boundary

QWebChannel 如继续使用，只注册 `nativeShell` 对象，允许以下类型的平台能力：

- 打开原生目录/文件选择器；
- 显示系统通知和安全外部 URL；
- 读取窗口/托盘状态和执行明确窗口动作；
- 向同源 Web 提供一次性本地启动凭据。

`nativeShell` 不得暴露会话、prompt、模型、设置、任意文件读写、任意 shell/进程执行或 SQLite 访问。即使原生目录选择返回了路径，Node 也必须在业务边界重新校验该路径。

## Tech Stack

- Node.js + TypeScript ESM：Node Core 和共享协议。具体支持版本在实施计划中与 Pi SDK 支持矩阵一起锁定。
- SQLite：Kiss Worker 应用元数据。驱动和薄封装的选择在计划阶段依据官方文档确认。
- HTTP JSON + WebSocket：唯一官方业务协议。不引入第二套 GraphQL、Socket.IO 或 QWebChannel 业务协议。
- Solid.js + TypeScript + Vite：官方 Web 客户端。
- C++20 + Qt 6 WebEngine：薄桌面宿主。
- npm workspaces：管理 `server`、`web` 和共享协议包；不引入第二个 JavaScript 包管理器。

## Commands

实施完成后，以下命令必须成为工程约定：

```sh
npm install
npm run dev
npm run build
npm test
npm run lint
npm run format:check
cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug
cmake --build qt/build
ctest --test-dir qt/build --output-on-failure
```

`Taskfile.yml` 应继续提供 `task dev`、`task build` 和 `task test`，但底层 JavaScript 脚本由根 npm workspace 统一调度。

## Target Project Structure

```text
package.json                     # 私有 npm workspace 和全局脚本
packages/
  protocol/                      # 共享 TypeScript 类型、运行时 schema、命令/事件契约
server/
  src/
    application/                 # 业务用例和权威状态
    pi/                          # Pi SDK adapter 和事件投影
    storage/                     # SQLite、Pi 路径和回收站 adapter
    transport/                   # HTTP、WebSocket、认证和静态资源
    platform/                    # 无 Qt 依赖的平台服务接口
    main.ts                      # headless/desktop 共用入口
  tests/                         # 纯服务、协议、SQLite 和 Pi 集成测试
web/
  src/
    client/                      # HTTP/WebSocket adapter 与快照同步
    native/                      # 可选 nativeShell adapter
    ui/                          # 现有 Solid UI
qt/
  src/                           # 窗口、托盘、Node 生命周期和 nativeShell
docs/decisions/                  # ADR
```

## Code Style

协议使用可穷尽的 discriminated union，不使用字符串方法名动态调用任意函数：

```ts
type OfficialCommand =
  | {
      type: "session.prompt.enqueue";
      sessionId: SessionId;
      turnId: TurnId;
      message: string;
    }
  | {
      type: "session.abort";
      sessionId: SessionId;
    }
  | {
      type: "session.runtime.update";
      sessionId: SessionId;
      provider: string;
      model: string;
      thinkingLevel: ThinkingLevel;
    };
```

约定：

- TypeScript 严格模式；ID 使用 branded types，外部 variant 使用 discriminated union。
- application core 只依赖接口，不导入 HTTP、WebSocket、Qt 或 Solid 类型。
- 只在系统边界验证：HTTP/WebSocket 输入、Pi SDK 事件、环境变量和磁盘数据。
- 返回一致错误包络，禁止一部分抛异常、一部分返回 `false`、一部分发送临时 signal。
- 日志不记录 API Key、OAuth token、完整 prompt 或完整工具结果。
- 不为保留旧类型或旧测试 fixture 而建立兼容分支。

## Testing Strategy

- Protocol contract：每个查询、命令、事件和错误 schema 都有成功/拒绝 fixture，并验证未知 variant 被拒绝。
- Application unit：在不启动 HTTP、Qt 或真实 Pi 的情况下测试会话、命令幂等性、快照和错误语义。
- SQLite integration：每个测试使用独立临时目录，验证事务、唯一约束、重启恢复和不存储 secret。
- Pi integration：复用私有临时目录，验证真实 SDK 的会话打开、prompt、abort、模型和事件投影。
- Transport integration：真实启动随机端口服务，验证 HTTP 状态码、WebSocket 序列、快照竞态、重连和无效输入。
- Web client：使用真实协议 fixture 验证快照初始化、事件合并、序列缺口重同步和服务器重启；UI 组件继续依赖可注入官方 client。
- Qt integration：验证启动、就绪、窗口隐藏/恢复、托盘、优雅退出和 Node 崩溃显示，不复制 Node 业务 fixture。
- End-to-end：普通浏览器和 Qt WebView 分别完成一条真实 Pi 会话，两者的业务网络请求和事件结构相同。

## Boundaries

- Always：Node 作为唯一权威；合约先行；在边界验证；状态变更幂等；文件删除进回收站；每个竖向切片通过测试后再扩展。
- Ask first：增加生产依赖；选定 HTTP/WebSocket、runtime schema 或 SQLite 库；更改已确认模块边界；开放非 loopback 监听；修改 CI；实现 `remote-access`。
- Never：长期并存 QWebChannel 和 HTTP 两套业务协议；让 Web/Qt 直接读写 SQLite 或 Pi 文件；将 secret 写入 SQLite/Web Storage/日志；在无认证下监听非 loopback；为当前未稳定版本增加数据迁移和旧协议兼容层；未授权 commit 或 push。

## Success Criteria

1. Node Core 可以不启动 Qt 独立运行，并为普通浏览器提供 Web 资源、HTTP API 和 WebSocket 事件。
2. Node Core 与 Pi SDK 同进程，不存在 Pi JSONL RPC、C++ Pi 业务转发或子进程会话状态。
3. Kiss Worker 会话索引和应用设置只由 Node 通过 SQLite 读写；Pi Session/凭据保持 Pi 原生存储且 secret 不进入 SQLite。
4. 官方 Web 客户端通过共享 schema 执行全部已有业务操作，运行时不需要 `window.qt`、`QWebChannel` 或 C++ `AgentBridge`。
5. 客户端能从 `AppSnapshot` 初始化，处理有序 `ServerEvent`，并在断线、缺口或 Node 重启后重拉快照恢复一致。
6. 同一 `clientCommandId` 重试不会重复执行业务效果，更换 payload 会明确失败。
7. Qt 关闭主窗口后停留托盘且 Node 继续服务；明确退出后 Node 被优雅停止；Node 崩溃时不伪造成功或降级到 mock。
8. QWebChannel 只剩 `nativeShell` 原生能力；不包含会话、模型、设置、Pi 或 SQLite 方法。
9. 旧 `AgentBridge`、`PiControlProcess`、`pi-control.mjs`、QWebChannel 业务 adapter 及其专用协议测试在功能对等后被一次性移除，生产不存在双路径。
10. 根工作区的 build、test、lint、format check、Qt CTest 和普通浏览器/Qt E2E 全部通过。

## Open Questions

- 服务器 HTTP/WebSocket 实现选择 Node 内置能力还是薄框架？
- 共享运行时 schema 使用哪个库，如何在不复制类型的情况下生成测试 fixture？
- SQLite 驱动和最小仓储封装如何选择？是否需要 ORM，还是使用明确 SQL 更符合 KISS？
- Node/Pi 运行时在开发阶段继续使用系统安装，还是从本轮就开始绑定并打包确定版本？
- 本地启动凭据在 Qt 和 headless 模式下的具体交付方式是什么？
