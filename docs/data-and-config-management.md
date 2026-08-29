# Kiss Worker 数据与配置文件管理规范

状态：已确认，Qt 首版实现中

## 固定存储布局

所有路径都以当前用户的 home 目录为基准，由 Qt 使用 `QDir::homePath()` 解析。以当前用户为例，路径展开为 `/Users/ckrvxr/...`：

```text
~/.config/kiss_worker_beta/
├── ui/                         # Kiss Worker UI 配置，JSONC
│   └── settings.jsonc          # 设置值（不包含 API/OAuth secret）
└── pi/                         # Pi 配置，由 Pi 原生格式决定

~/.local/share/kiss_worker_beta/
├── ui/
│   └── tasks.jsonc             # Kiss Worker 会话索引，JSONC
└── pi/                         # Pi 原生 Session、缓存和运行数据
```

| 类型    | 固定路径                             | 当前职责                                                   |
| ------- | ------------------------------------ | ---------------------------------------------------------- |
| UI 配置 | `~/.config/kiss_worker_beta/ui`      | Kiss Worker UI 配置和 `settings.jsonc`，统一使用 JSONC     |
| UI 数据 | `~/.local/share/kiss_worker_beta/ui` | 会话索引等 Kiss Worker 数据，统一使用 JSONC                |
| Pi 配置 | `~/.config/kiss_worker_beta/pi`      | Pi 的 `models.json`、认证，以及 Kiss Worker 的模型接入状态 |
| Pi 数据 | `~/.local/share/kiss_worker_beta/pi` | Pi 原生 Session、缓存和运行数据                            |

Qt 启动时负责创建四个目录，并将 Pi 目录传给 Node.js sidecar：

- sidecar 的 `PI_CODING_AGENT_DIR` 和 `HOME` 指向 `~/.config/kiss_worker_beta/pi`。
- Pi SDK 的 `SessionManager` 指向 `~/.local/share/kiss_worker_beta/pi`。
- Kiss Worker 会话索引写入 `~/.local/share/kiss_worker_beta/ui/tasks.jsonc`。
- Pi 的工作目录仍然是用户选择的项目目录，不属于上述存储根目录。
- `kiss-model-access.json` 与 `models.json` 都位于应用专用 Pi 配置目录；前者保存已添加供应商/模型的启停、别称、默认思考强度和本地覆盖，后者保存 Pi SDK 实际使用的模型定义。未添加的 Pi 内置供应商只作为运行时预设返回，不写入这两个文件。API Key 仍只写入 Pi 的 `auth.json`。

## 文件格式与写入规则

- UI 配置和 UI 数据文件必须使用 `.jsonc` 扩展名；解析支持 `//`、`/* ... */` 注释和尾逗号，写入使用原子替换。
- `settings.jsonc` 包含 `version: 1` 和 `settings` 对象；只允许已知的字符串/布尔设置值，未知字段、嵌套对象和损坏文件不会被写回覆盖。
- Pi 配置和 Pi 数据继续遵循 Pi 原生格式，不能为了统一扩展名而把 Pi 文件改写为 JSONC。
- 会话索引包含 `version` 和 `sessions` 字段；读取时兼容历史的 `tasks` 字段。当前 schema 版本为 `1`，每条记录必须包含非空的 `id`、`title`、`prompt`、绝对路径 `folderPath` 和值为 `recent` 的 `status`，且 `id` 不重复。
- 四个存储目录和 UI 文件使用仅 owner 可读写/进入的权限；API Key 不进入 Web 存储、普通日志或 Session 文本。

当前索引的逻辑 schema 等价于：

```json
{
  "version": 1,
  "sessions": [
    {
      "id": "session-id",
      "title": "会话标题",
      "prompt": "创建会话时的首条任务",
      "folderPath": "/Users/example/Documents/project",
      "status": "recent"
    }
  ]
}
```

文件夹建议只针对新建会话计算：按 `sessions` 当前顺序遍历，跳过不存在的目录，取第一个有效 `folderPath`；没有有效历史时使用 `~/Documents/KissWorker`。打开已有会话或发送消息不改变该顺序。UI 仍显示“选择文件夹”，但默认路径会作为实际新会话目录提交。

## 会话删除

删除会话时，Qt 先以会话 ID 精确移除 UI 索引记录并原子写回，再将 Pi 数据根目录中首行 session header ID 相同的原生 `.jsonl` 文件移入系统废纸篓。未匹配、格式异常或位于存储根目录之外的文件不会被处理；Pi 历史已经缺失时仍可清理 UI 索引。移动失败会尝试恢复原索引，并向 UI 返回失败状态。删除当前会话前会通知 Node.js sidecar 关闭对应 `AgentSession`。

未来升级时按 `version` 建立单向迁移链：先备份并读取旧版本，逐版本转换到当前 schema，通过完整校验后再原子写回；未知版本、校验失败或迁移失败时保留原文件，不覆盖它，新建会话继续使用默认目录。

## 旧数据迁移

首次启动时，如果发现旧版的 `~/.config/kiss_worker_beta` 或 `~/.local/share/kiss_worker_beta`，Qt 会执行可重试的复制迁移：

- 旧配置文件复制到新的 `pi` 配置目录。
- 旧 Pi Session 文件复制到新的 `pi` 数据目录。
- 旧的 `tasks.json` 转换为 `ui/tasks.jsonc`。
- 转换前保留 `tasks.json.bak`；旧目录和源文件不会删除，便于回退或人工核对。
- 如果新目标文件已存在，迁移不会覆盖它。

迁移失败时不会覆盖源文件，并向宿主返回明确错误。迁移完成后，运行时只使用新的四类目录。

## 管理规则

- 默认路径固定，不读取环境变量或命令行参数覆盖存储根目录。
- 不读取、不修改系统 Pi 的配置、数据或 Session 目录。
- 项目目录只作为 Pi 的工作目录，不会被复制到 Kiss Worker 存储目录。
- 真正的 macOS App Sandbox、签名和 bundle 安装路径另行设计；当前目录分离属于应用层约束。
