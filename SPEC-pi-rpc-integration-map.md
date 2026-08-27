# Capability Map: Pi RPC Integration

状态：已确认，待模块规格审阅

| 模块 ID                  | 职责                                                                    | 依赖                               |
| ------------------------ | ----------------------------------------------------------------------- | ---------------------------------- |
| `pi-runtime-isolation`   | 启动本地 Pi、使用 Kiss Worker 私有数据目录、管理 BYOK 与项目工作目录    | —                                  |
| `qt-rpc-bridge`          | 通过 `QProcess` 管理 Pi RPC，并经 `QWebChannel` 向 Web UI 暴露稳定接口  | `pi-runtime-isolation`             |
| `project-session`        | 使用 Pi 原生 Session 格式，实现项目级创建、恢复、锁定和生命周期管理     | `qt-rpc-bridge`                    |
| `workspace-control`      | Solid.js 自有工作区：发送 prompt、显示流式文本/工具状态、取消和错误处理 | `qt-rpc-bridge`, `project-session` |
| `app-extension-boundary` | 为 Kiss Worker 专属工具和扩展预留边界，不修改 Pi 核心                   | `qt-rpc-bridge`, `project-session` |

构建顺序：

```text
pi-runtime-isolation → qt-rpc-bridge → project-session → workspace-control
                                      ↘ app-extension-boundary
```
