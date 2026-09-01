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

## 当前状态与未来计划

项目目前处于开发期首版，已经可以完成一条真实的本地对话流程：

- Home 页面可以选择本地项目并创建会话。
- 对话页支持流式回复、思考过程、工具步骤、错误状态和历史会话恢复。
- 对话中可以切换已认证模型，切换结果会应用到当前 Pi 会话；支持思考的模型提供分级滑块。
- Composer 支持选择模型、项目目录和工具，并可收起或展开输入框。
- 设置页支持模型供应商、模型和凭据管理；自定义供应商支持 Anthropic Messages、Chat Completions 和 Responses 三种 API 格式。
- 能力页支持内置工具、技能和 MCP 管理；MCP 支持 Server、工具暴露、授权和审批。
- 环境完整性页面会检查 Node.js、Pi、ripgrep（rg）和 fd，并显示版本或失效原因；进入页面自动检查，也可以手动重新检查。
- 设置页的存储、命令等尚未完成的页面会标记为开发中。
- 对话、模型目录、认证和 MCP 共用一个 Node Core；Pi SDK 与 Node Core 同进程运行，配置与会话数据仍写入 Kiss Worker 的私有目录。
- 侧栏可以搜索、切换和管理最近会话；Web 界面支持简体中文和 English，切换语言立即生效。
- 前端、服务端、桌面宿主和浏览器流程都有测试入口。

当前只支持 macOS。项目还没有提供正式安装包、签名、App Sandbox 或发布流程。

更多架构、限制、数据安全和开发说明见 [项目文档](docs/README.md)。

## 许可证

本项目采用 [Apache License 2.0](./LICENSE) 开源。
