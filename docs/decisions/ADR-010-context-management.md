# ADR-010：上下文由 Node Core 统一管理

## Status

Accepted; current implementation

## Date

2026-09-01

## Context

Kiss Worker 需要让用户在官方 Web UI 中修改所有工作目录共享的规则和 Pi system prompt 的可控片段。全局 `AGENTS.md` 位于 `~/.config/kiss_worker/AGENTS.md`，提示词覆盖属于应用运行配置；两者都不能由 Web UI 直接读写，也不能把大段提示词混入通用设置快照或命令回执。

## Decision

1. Node Core 暴露不带项目参数的 `/api/context` 查询和上下文模块命令：`context.update-agents`、`context.update-prompt-module`、`context.restore-prompt-module`、`context.restore-all-prompt-modules`。旧的 `context.update-system-prompt` 仅作为 custom-base 模块的命令别名保留。共享 protocol 校验文件内容、模块 ID、模块状态和返回快照。
2. `AGENTS.md` 只编辑 Kiss Worker 全局配置目录下的文件。文件不存在时显示空编辑器；保存空内容仍保留空文件，不把保存操作解释为删除。目录不存在时由 Node Core 创建。
3. 模块覆盖保存为 SQLite 专用设置项：`identity`、`documentation`、`append`，以及 Pi `SYSTEM.md` 分支对应的 `custom-base`。Pi 内置模块始终按固定顺序参与原生组装，不提供关闭开关。空内容表示不覆盖对应 Pi 默认模块；这些长文本不进入通用 `AgentSettings` snapshot。
4. Web UI 只通过 Agent client 调用 Node Core。Node 在保存或还原任一上下文模块后重载现有 Pi session，使后续执行使用最新的上下文；新的 session 通过 `DefaultResourceLoader` 注入同一全局上下文文件，并继续由 Pi 生成动态模块。
5. 全局 `AGENTS.md` 通过 `DefaultResourceLoader.agentsFilesOverride` 注入，Pi 自己对工作目录和祖先目录 `AGENTS.md` 的发现逻辑保持不变。
6. `/api/context` 通过 Pi SDK 创建临时 session，读取 `getSystemPromptOptions()`，按 Pi 源码的固定顺序返回模块化拼装预览。默认分支显示 identity、tools、Guidelines、Pi 文档、append、project context、Skills、cwd；存在 Pi 自定义基础提示词时显示 custom-base 分支并标记前四个默认模块为 replaced。动态模块只读，稳定模块允许覆盖；预览不代替 Pi 的实际组装流程。

## Alternatives Considered

### Web UI 直接写入全局文件

- 拒绝：违反 Node Core 唯一业务权威边界，且无法统一文件路径、错误处理和 session 重载。

### 把完整拼装后的 system prompt 保存为一个值

- 拒绝：会冻结 Pi 的工具、Skills、上下文和版本变化，破坏 Pi 的原生组装边界；通用设置 schema 也不适合承载大段提示词。

### 每个 session 单独保存一份 system prompt

- 拒绝：会产生多份权威值，用户修改后需要额外同步；应用级设置更符合 system prompt 的作用域。

## Consequences

- 上下文修改可以从 Capabilities → Context 完成，并对打开的 session 立即生效。
- 项目目录仍由用户选择，但上下文管理界面不修改项目目录中的 `AGENTS.md`。
- 当前界面只编辑 `~/.config/kiss_worker/AGENTS.md`；项目目录和祖先目录的规则仍由 Pi 加载，但不在本界面中合并编辑。
- 大段上下文内容通过受认证的 HTTP 查询和保存请求传输，但命令回执只保留 `{ok:true}`，不会写入上下文内容或通用设置 snapshot；后续若增加审计日志，必须单独评估内容脱敏和保留策略。
- 内置 prompt 的模块预览随 Pi 的工具、技能和上下文变化而变化，不作为独立的完整 prompt 持久化；未覆盖模块继续跟随 Pi 更新。
