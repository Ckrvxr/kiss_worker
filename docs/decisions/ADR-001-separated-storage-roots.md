# ADR-001：分离 UI 与 Pi 的配置、数据目录

## Status

Superseded in part by [ADR-006](ADR-006-node-core-service.md)

目录隔离、Pi 原生数据边界和回收站删除规则仍然有效；本 ADR 中由 Qt 读写 UI JSONC、启动 Node sidecar 和旧索引迁移的实现细节已退出当前规范。

## Date

2026-08-28

## Context

早期实现把 Kiss Worker 的会话索引和 Pi 配置、Pi Session 放在两套共享根目录中。这样会让 UI 数据与 Pi 原生数据的生命周期、格式和权限边界混在一起，也不利于后续 UI 设置持久化。

## Decision

固定使用四个目录，并由 `QDir::homePath()` 解析：

- `~/.config/kiss_worker_beta/ui`：UI 配置，JSONC。
- `~/.local/share/kiss_worker_beta/ui`：UI 数据，JSONC；当前会话索引为 `tasks.jsonc`。
- `~/.config/kiss_worker_beta/pi`：Pi 配置，遵循 Pi 原生格式。
- `~/.local/share/kiss_worker_beta/pi`：Pi 数据和 Session，遵循 Pi 原生格式。

Qt 只把 Pi 配置目录注入 Node.js sidecar 的 `HOME` 和 `PI_CODING_AGENT_DIR`；Pi SDK `SessionManager` 使用独立的 Pi 数据目录。Web UI 不直接访问文件系统。UI 文件通过 JSONC 解析器读写，写入采用原子替换。

现有会话索引 `tasks.jsonc` 是新建会话文件夹建议的唯一来源，不新增 `folder.jsonc`。Qt 按索引顺序检查有效 `folderPath`；无有效记录时回退到 `~/Documents/KissWorker`。只有创建新会话会产生新的首位记录，打开会话和发送消息不改变顺序。

会话删除沿用同一边界：Qt 以 session header 的精确 ID 查找 Pi 原生历史，原子更新 UI 索引后将匹配的 `.jsonl` 移入系统废纸篓；不会直接永久删除，也不会触碰非匹配或异常文件。

## Migration

首次启动从旧版共享根目录执行非破坏性复制迁移：旧配置和 Pi 文件分别复制到新的 Pi 目录，旧 `tasks.json` 转换为 `ui/tasks.jsonc`。目标文件已存在时跳过；源文件保留，并在转换前创建 `tasks.json.bak`，使迁移可重试和人工回退。

## Consequences

- UI 与 Pi 的文件格式和权限边界清晰，后续 UI 配置不会污染 Pi 配置。
- 旧数据不会因目录调整丢失，但迁移期间会暂时保留一份旧副本。
- Pi 原生格式不被 JSONC 解析器改写，升级 Pi 时仍需遵循 Pi 的格式约束。
- 当前属于应用层目录隔离，不等同于 macOS App Sandbox。
- 会话索引以 `version` 为迁移入口；未知版本或校验失败时保留原文件，默认文件夹建议仍可回退，不依赖额外的文件夹索引文件。
- 删除操作可通过系统废纸篓恢复 Pi 历史；若移动失败，UI 索引会尝试回滚并向界面报告失败。
