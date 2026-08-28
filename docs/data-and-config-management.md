# Kiss Worker 数据与配置文件管理规范

状态：已确认，首版实现中

## 固定存储根目录

所有路径都以当前用户的 home 目录为基准，由 Qt 使用 `QDir::homePath()` 解析：

| 类型           | 固定路径                          | 当前职责                                               |
| -------------- | --------------------------------- | ------------------------------------------------------ |
| 配置           | `~/.config/kiss_worker_beta`      | Kiss Worker 与 Pi 的配置文件，例如 Pi 的 `models.json` |
| 数据与 session | `~/.local/share/kiss_worker_beta` | Kiss Worker 持久化数据和 Pi 原生 Session 文件          |

Qt 启动时负责创建这两个目录，并将目录传给 Pi RPC 子进程：

- `PI_CODING_AGENT_DIR` 和子进程 `HOME` 指向配置根目录。
- `PI_CODING_AGENT_SESSION_DIR` 与 `--session-dir` 指向数据/session 根目录。
- Pi 的工作目录仍然是用户选择的项目目录，不属于上述存储根目录。

当前实现会在数据根目录维护 `tasks.json` 会话索引。索引由 Qt 原子写入，包含会话 ID、标题、原始 prompt、项目目录和最近会话状态；Pi 原生 Session 文件仍由 Pi 使用同一数据根目录管理。为兼容已有数据，读取时仍接受旧的根字段 `tasks`，后续写入统一使用 `sessions`。

## 管理规则

- 默认路径固定，不读取环境变量或命令行参数覆盖存储根目录。
- 不读取、不修改系统 Pi 的配置、数据或 session 目录。
- 本次不兼容、不迁移旧的应用数据根目录；旧位置中的文件不会自动搬迁。
- 除当前会话索引 `tasks.json` 外，不预先规定其他子目录、文件名、文件格式或权限策略；后续功能按需要细化。
- API Key 等敏感信息不得进入 Web 存储、普通日志或 session 文本。

## 非目标

本规范不包含 macOS App Sandbox、签名、bundle 安装路径或跨版本数据迁移。这些内容在需要时单独设计。
