# ADR-002：通过 Node.js sidecar 使用系统 Pi SDK

## Status

Superseded by [ADR-006](ADR-006-node-core-service.md)

## Date

2026-08-28

## Context

Kiss Worker 需要同时使用 Pi 的模型目录、API Key/OAuth 认证和 Agent 会话。Qt 直接启动 Pi 命令行会复制一套会话控制逻辑，并把运行时接口绑定到命令行参数；工作区还需要携带一份 Pi 可执行文件，增加体积和版本分叉。

## Decision

Qt 只负责桌面生命周期、私有目录和稳定的业务事件。它启动一个 Node.js sidecar；sidecar 从系统 Pi 安装中加载 `ModelRuntime`、`SessionManager` 和 `createAgentSession`，通过一条受控 JSONL 管道提供：

- 模型供应商目录、可用模型和认证状态；
- 内置/自定义供应商的模型自动刷新、手动模型配置和启用状态；
- API Key 写入、OAuth 登录、登出和登录交互；
- 会话打开、历史读取、prompt、abort、模型切换和思考强度切换。

Pi SDK 使用 Kiss Worker 的四个私有目录，系统 Pi 的配置、数据和会话不被读取或修改。Web UI 只看到 `AgentBridge` 的业务契约，不接触 Pi SDK 对象、凭据或 sidecar 原始事件。

模型接入的本地偏好保存在 Pi 配置根目录下的 `kiss-model-access.json`，实际 provider/model 定义同步到同一目录的 `models.json`。自定义供应商由 sidecar 使用 Pi SDK 的 native provider 注册，模型列表请求仍经过受限的 HTTP(S) fetch，模型调用继续经过 Pi SDK 的标准 API stream。

## Streaming contract

Pi 的 message_update 只转发文本/思考 delta，assistant 的 message_end 转换为带完整文本的 assistant_message_end。Qt 再将其映射为 Web 的 assistant_final；Web 逐帧追加 delta，并以非空最终快照校正内容，空快照不会覆盖已经显示的部分文本。这样既保留实时输出，也兼容上游只提供最终消息的情况。

## Consequences

- 生产路径只有一条 Node.js/Pi SDK 运行时链路，模型与对话行为一致。
- 工作区不再包含 Pi 安装；部署前需要系统 Node.js 和 Pi npm 包。
- sidecar 管道仍使用 JSONL，但它是 Kiss Worker 的内部传输协议，不暴露 Pi 命令行协议。
- Pi SDK 升级时需要重新运行真实临时目录测试，并检查事件字段映射。
- 自定义供应商的 API Key 通过 Pi credential store 解析为请求头；响应只返回脱敏后的状态和模型能力，不返回密钥。
