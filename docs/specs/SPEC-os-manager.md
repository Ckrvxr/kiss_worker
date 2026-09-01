# Spec: os-manager

状态：已确认；typed system operations 与 macOS adapter 已实现
模块 ID：`os-manager`

## Objective

为 Pi Agent、定时任务和远程 PWA 提供统一的 macOS 操作系统交互能力，接近个人系统管理员权限，覆盖文件、目录、命令、应用、进程、系统状态和必要的桌面动作。

## Interface

- Node application 定义 `SystemOperationsPort`，platform adapter 负责 macOS 实现。
- 能力通过内部 MCP 和官方远程协议暴露；Web UI 不直接执行系统操作。
- 命令参数使用显式 schema；LLM 产生的参数先解析/校验，再进入系统调用。
- 输出限制大小、敏感字段和错误细节，保留可读的执行结果和失败原因。

## Testing and Success Criteria

- [x] 文件读写、目录操作、命令执行、应用启动和系统状态通过同一个 fake/platform port；进程查询/终止由显式 `system.execute` 命令完成。
- [x] 无效参数、超时、非零退出和输出上限有确定错误语义；真实 macOS 权限/GUI 行为待宿主验收。
- [x] 远程和 MCP 调用复用同一 application/platform port，不复制系统逻辑。

## Boundaries

- Always：使用参数数组/明确 cwd，避免拼接 shell；LLM 输出不直接执行；日志不记录 secret。
- Ask first：新增系统级特权、持续监听输入设备或录屏/摄像能力。
- Never：把任意 HTTP 请求直接转成 shell；向客户端返回环境变量、token 或完整堆栈。

## Open Questions

无产品未决项；桌面 GUI 控制的最小 macOS adapter 以现有 Qt/native 能力和可验证系统接口为准。
