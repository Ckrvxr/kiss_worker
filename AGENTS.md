# Kiss Worker

**Kiss Worker** 是一个全能的 AI 工作台，它以 [**Pi Agent**](https://github.com/earendil-works/pi) 作为执行后端，它在 Pi Agent 的基础上进行了大量拓展。但依旧遵循着[**奥卡姆剃刀（Occam's Razor）准则**](https://en.wikipedia.org/wiki/Occam%27s_razor)和[**KISS（Keep it simple, stupid）准则**](https://wikipedia.org/wiki/KISS_principle)。

## 设计要素

- 界面采用温暖的奶油色、鲜明的绿色、大圆角和宽松留白。侧栏负责整理会话，主区域负责工作。AI 的执行过程默认收起，必要时再展开查看。整体保持轻松、清楚、可操作，不用装饰替代功能。
- 用点击代替大部分重复的文本输入。少一点准备，多一点直接操作。打开软件后，用户从一个目录和一句话开始，不需要先学习各种复杂 Agent 的命令行交互。
- 工具、技能、通通按需加载，而不是一股脑塞进上下文。即降低使用成本，有维护了干净的上下文。就像人一样，心无杂念，才能好好干活，把活干好。

## 架构要素

Kiss Worker 采用“Web UI + Server + Qt + 本地 Agent runtime”的分层结构：

```text
Solid.js + TypeScript Web UI
   ⬆️                 ⬇️
Node.js Server ➡️ Qt Cross Platform Power
   ⬇️                     ⬇️
Pi Agent       ➡️      Computer
```

三个要素：

- **维护简单：**我们不用设计状态复杂，对接繁琐的 Agent ReAct，直接借用 Pi Agent 开发者门打磨好的最佳范式。
- **渲染稳定：**借助 Qt 在 Windows, Mac, Linux 三大桌面平台及其稳定且性能优异的渲染能力，能做出各平台都正常渲染的华丽效果。
- **交互性：**借助 Qt 在超高的跨平台操作能力，能在各平台都实现”无所不能“的操作体验。

此上三点，也正是本项目要选择 Qt，而不选择 Electron、Tauri、Wails 的原因。

Kiss Worker 会把自己的配置、会话索引和 Pi 会话保存在应用专用目录中，与系统中已有的 Pi、Codex 或 CLIProxyAPI 数据分开。项目本身仍在用户选择的原目录中工作。

## 基本开发命令(go-task)

| 命令                            | 作用                                  |
| ------------------------------- | ------------------------------------ |
| `task`                          | 显示可用命令                           |
| `task build`                    | 构建工作区包和 Qt 宿主                  |
| `task run`                      | 构建工作区并启动桌面应用                 |
| `task test`                     | 构建工作区并运行单元测试                 |
