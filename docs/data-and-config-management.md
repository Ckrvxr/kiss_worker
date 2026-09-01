# Kiss Worker 数据与配置文件管理规范

状态：当前规范（2026-09-01 按工作区代码核对）

## 固定存储布局

默认路径以当前用户的 home 目录为基准，由 Node Core 解析。应用也可以通过对应环境变量指定绝对路径：

```text
~/.config/kiss_worker_beta/
└── pi/
    ├── models.json             # Pi 模型目录和配置
    ├── auth.json               # Pi 原生认证数据
    ├── mcp.json                # Kiss Worker 应用专属 MCP 配置
    └── mcp-cache.json          # MCP 元数据缓存，不含凭据

~/.config/kiss_worker/
└── AGENTS.md                    # Kiss Worker 全局上下文规则

~/.local/share/kiss_worker_beta/
├── ui/
│   └── app.sqlite3             # Kiss Worker 应用元数据
└── pi/
    └── sessions/                # Pi 原生 Session、缓存和运行数据

SQLite 还保存计划任务/执行记录、远程设备、设备撤销时间和一次性配对 token 的哈希；不会保存配对明文 token、远程 session 明文 token 或 EasyTier 网络密钥。
```

| 类型       | 固定路径                                          | 当前职责                                      |
| ---------- | ------------------------------------------------- | --------------------------------------------- |
| 应用数据库 | `~/.local/share/kiss_worker_beta/ui/app.sqlite3`  | 会话索引、设置、运行态投影和命令回执          |
| Pi 配置    | `~/.config/kiss_worker_beta/pi`                   | Pi 的 `models.json`、认证和模型配置           |
| MCP 配置   | `~/.config/kiss_worker_beta/pi/mcp.json`          | 应用专属 MCP Server 配置                      |
| MCP 缓存   | `~/.config/kiss_worker_beta/pi/mcp-cache.json`    | Server 工具/资源元数据缓存                    |
| Pi 数据    | `~/.local/share/kiss_worker_beta/pi/sessions`     | Pi 原生 Session 文件                          |
| 全局上下文 | `~/.config/kiss_worker/AGENTS.md`                 | 所有工作目录共享的 AGENTS.md 规则             |
| 上下文模块 | SQLite 设置表中的 `context.prompt.*`              | identity、documentation、append 覆盖          |
| 自定义基础 | SQLite 设置表中的 `context.system-prompt`         | Pi `SYSTEM.md` 分支覆盖；不保存完整拼装提示词 |
| 计划任务   | SQLite `scheduled_tasks` / `scheduled_executions` | 时间计划、命名触发、执行历史                  |
| 远程设备   | SQLite `remote_devices` / `remote_pairings`       | 设备名称、哈希 token、过期/撤销/在线状态      |

Node Core 使用上述目录并在同一进程加载 Pi SDK；全局上下文目录在首次保存时创建：

- `KISS_WORKER_PI_AGENT_DIR` 指向 Pi 配置根目录。
- `KISS_WORKER_PI_SESSION_DIR` 指向 Pi 原生会话目录。
- `KISS_WORKER_CONTEXT_DIR` 指向全局上下文目录，默认是 `~/.config/kiss_worker`。
- SQLite 保存 Kiss Worker 会话索引、设置、运行态投影和命令幂等回执。
- Pi 的工作目录仍然是用户选择的项目目录，不属于应用存储根目录。
- 全局 `AGENTS.md` 由 Node Core 通过上下文命令读写，文件保留在 `~/.config/kiss_worker`；Pi 会把它注入所有 session，同时仍负责加载工作目录和祖先目录中的项目 `AGENTS.md`。
- 上下文模块使用 SQLite 专用设置项 `context.prompt.identity`、`context.prompt.documentation` 和 `context.prompt.append`；`context.system-prompt` 仅表示 Pi 的自定义基础提示词分支。Pi 内置模块始终按固定顺序参与组装，不提供关闭开关。`/api/context` 返回由 Pi 按当前工具、技能和上下文动态构建的模块化 `promptAssembly`，不返回也不持久化完整拼装后的 system prompt。清空单个覆盖或点击全部还原会恢复 Pi 默认内容，长文本不复制到通用 AgentSettings snapshot、命令回执或事件。
- `kiss-model-access.json` 与 `models.json` 位于 Pi 配置目录；API Key/OAuth 仍只写入 Pi 的原生凭据存储。
- MCP 配置和缓存位于同一应用专属 Pi 配置根目录；MCP bearer token、OAuth secret 和 header secret 由系统 keyring 管理，配置文件只保存非敏感配置。
- EasyTier 的虚拟 IP、网络名称、引导节点和服务端口使用设置项；网络密钥只从 `KISS_WORKER_EASYTIER_NETWORK_SECRET` 进程环境读取，不进入 SQLite、Web Storage、日志、快照或二维码展示文本。内置 MCP 端口和 bearer token 只在 Node 进程启动时生成并通过进程环境交给 Pi extension。

## SQLite 写入规则

- SQLite 是会话摘要、设置、运行态投影和命令回执的唯一权威存储；Pi 历史不复制进 SQLite。
- 应用数据库 `app_schema` 版本不匹配时直接拒绝启动。当前版本不转换旧数据；如果同一版本数据库缺少已知的新增功能表，启动时只补齐空表和索引，旧文件中的会话、设置和历史数据保持不变。
- 命令回执通过唯一 `client_command_id` 和 payload hash 实现幂等；冲突命令不会执行。
- 数据库目录使用 owner-only 权限，API Key/OAuth token 和 MCP secret 不进入 SQLite、Web 存储、普通日志、事件快照或 Session 文本。
- Pi 配置和 Pi 数据继续遵循 Pi 原生格式，不能为了统一扩展名而改写为 JSONC。

会话索引的逻辑字段等价于：

```json
{
  "id": "session-id",
  "title": "会话标题",
  "cwd": "/Users/example/Documents/project",
  "piSessionFile": "/.../sessions/session.jsonl",
  "createdAt": "2026-08-31T00:00:00.000Z",
  "updatedAt": "2026-08-31T00:00:00.000Z"
}
```

文件夹建议只针对新建会话计算：按 SQLite 中的会话更新时间遍历，跳过不存在的目录，取第一个有效 `cwd`；没有有效历史时使用 `~/Documents/KissWorker`。

## 会话删除

删除会话时，Node Core 先关闭对应 Pi runtime，再由 storage adapter 将应用会话目录内的 `.jsonl` 文件移入系统回收站，最后在一个 SQLite 事务中删除会话索引和运行态。缺失、非 `.jsonl` 或位于会话根目录之外的文件不会被处理；Pi 历史已经缺失时仍可清理 SQLite 索引。移动失败时保留元数据并向客户端返回失败状态。

未来升级时按 `version` 建立单向迁移链：先备份并读取旧版本，逐版本转换到当前 schema，通过完整校验后再原子写回；未知版本、校验失败或迁移失败时保留原文件，不覆盖它，新建会话继续使用默认目录。

## 旧数据

当前版本不读取或迁移旧的 JSON/JSONC UI 数据。旧文件原样保留；Node Core 只使用应用 SQLite 和 Pi 原生目录。未来如需迁移，必须先增加独立的版本化迁移设计和回滚测试。

## 管理规则

- 默认路径固定，也允许通过 `KISS_WORKER_DATABASE_PATH`、`KISS_WORKER_PI_AGENT_DIR`、`KISS_WORKER_PI_SESSION_DIR` 和 `KISS_WORKER_CONTEXT_DIR` 使用绝对路径覆盖。
- 不读取、不修改默认路径之外的系统 Pi 配置、数据或 Session 目录。
- 不读取、不合并系统、Codex 或项目目录中的外部 MCP 配置；MCP Server 只能由应用专属 `mcp.json` 管理。
- 项目目录只作为 Pi 的工作目录，不会被复制到 Kiss Worker 存储目录。
- 真正的 macOS App Sandbox、签名和 bundle 安装路径另行设计；当前目录分离属于应用层约束。
