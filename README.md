# Kiss Worker

**Kiss Worker** 是一个全能的 AI 工作台，它以 [**Pi Agent**](https://github.com/earendil-works/pi) 作为执行后端，它在 Pi Agent 的基础上进行了大量拓展。但依旧遵循着[**奥卡姆剃刀（Occam's Razor）准则**](https://en.wikipedia.org/wiki/Occam%27s_razor)和[**KISS（Keep it simple, stupid）准则**](https://wikipedia.org/wiki/KISS_principle)。

## 设计要素

- 界面采用温暖的奶油色、鲜明的绿色、大圆角和宽松留白。侧栏负责整理会话，主区域负责工作。AI 的执行过程默认收起，必要时再展开查看。整体保持轻松、清楚、可操作，不用装饰替代功能。
- 用点击代替大部分重复的文本输入。少一点准备，多一点直接操作。打开软件后，用户从一个目录和一句话开始，不需要先学习各种复杂 Agent 的命令行交互。
- 本项目不会攀比其他项目，


## 架构要素

Kiss Worker 采用“Web UI + 原生桌面宿主 + 本地 Agent runtime”的分层结构：

```text
Solid.js + TypeScript Web UI
            ↕ QWebChannel 类型化 bridge
C++20 + Qt 6 macOS 桌面宿主
            ↕ QProcess / JSONL RPC
本地 Pi Agent runtime
```
Kiss Worker 会把自己的配置、会话索引和 Pi 会话保存在应用专用目录中，与系统中已有的 Pi、Codex 或 CLIProxyAPI 数据分开。项目本身仍在用户选择的原目录中工作。



## 当前状态

项目目前处于开发期首版，已经可以完成一条真实的本地对话流程：

- Home 页面可以选择本地项目并创建会话。
- 对话页可以显示流式回复、思考过程、工具步骤和错误状态。
- 会话会保存在本机，重新打开后可以继续查看对应历史。
- 侧栏可以搜索、切换和管理最近会话。
- 前端、桌面宿主和浏览器流程都有测试入口。

当前只支持 macOS。项目还没有提供正式安装包、签名、App Sandbox 或发布流程。
