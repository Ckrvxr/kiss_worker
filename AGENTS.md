# Kiss Worker

**Kiss Worker** 是一个以 [Pi Agent](https://github.com/earendil-works/pi) 为执行后端的本地 AI 工作台。Node Core 是唯一业务权威，Qt 是桌面宿主，Web UI 是官方客户端。

## 设计要素

- 界面采用温暖的奶油色、鲜明的绿色、大圆角和宽松留白。侧栏负责整理会话，主区域负责工作。AI 的执行过程默认收起，必要时再展开查看。整体保持轻松、清楚、可操作，不用装饰替代功能。
- 用点击代替大部分重复的文本输入。少一点准备，多一点直接操作。打开软件后，用户从一个目录和一句话开始，不需要先学习各种复杂 Agent 的命令行交互。
- 工具、技能、通通按需加载，而不是一股脑塞进上下文。即降低使用成本，有维护了干净的上下文。就像人一样，心无杂念，才能好好干活，把活干好。

## 架构要素

Kiss Worker 采用“Web UI + Node Core + Qt + Pi runtime”的分层结构：

```text
Solid.js + TypeScript Web UI
   ⬆️                 ⬇️
Node Core ➡️ Qt Desktop Host
   ⬇️                     ⬇️
Pi Agent       ➡️      Computer
```

三个要素：

- **维护简单：** 我们不用设计状态复杂，对接繁琐的 Agent ReAct，直接借用 Pi Agent 开发者门打磨好的最佳范式。
- **渲染稳定：** Qt 承载 WebEngine 窗口、托盘和原生能力；当前实际支持平台为 macOS。
- **交互性：** Web UI 通过 HTTP JSON + WebSocket 使用 Node Core，Qt 不转发业务协议。

此上三点，也正是本项目要选择 Qt，而不选择 Electron、Tauri、Wails 的原因。

Kiss Worker 会把自己的配置、会话索引和 Pi 会话保存在应用专用目录中，与系统中已有的 Pi、Codex 或 CLIProxyAPI 数据分开。项目本身仍在用户选择的原目录中工作。

当前的具体架构、边界、数据管理和开发规范见 `docs/architecture.md`、`docs/constraints-and-standards.md`、`docs/data-and-config-management.md` 和 `docs/development.md`；原型规格和完成记录位于 `docs/archive/`。

## 基本开发命令(go-task)

| 命令                            | 作用                                  |
| ------------------------------- | ------------------------------------ |
| `task`                          | 显示可用命令                           |
| `task build`                    | 构建工作区包和 Qt 宿主                  |
| `task run`                      | 构建工作区并启动桌面应用                 |
| `task test`                     | 构建工作区并运行单元测试                 |

## 只在main分支上进行开发
