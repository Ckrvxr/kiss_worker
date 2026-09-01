# Spec: model-gateway

状态：已确认；代码实现（2026-09-01）；基础接口与错误边界自动化验证通过
模块 ID：`model-gateway`

## Objective

完成设置页中的 OpenAI-compatible 反向代理能力，为本机工具提供可配置的统一模型入口，并将请求转交给 Kiss Worker 当前选定的 Pi 模型会话。

## User-visible Contract

- 可配置监听地址、端口、启停状态和当前模型；配置写入 Node Core，不保存新的明文凭据。
- 提供 `/v1/models` 和 `/v1/chat/completions` 等最小兼容接口，错误格式稳定。
- 默认只监听 loopback；若后续需要跨公网，统一走 `remote-control` 的配对通道，不单独开放端口。

## Testing and Success Criteria

- [x] 配置校验、启停、模型不存在、流式和非流式响应已有服务测试；端口冲突保留为下一轮增强测试。
- [x] 请求/响应只返回兼容层字段，不泄露 Pi SDK、SQLite 行或 provider secret。
- [x] 设置页显示真实运行状态、监听地址和失败原因。

## Boundaries

- Always：限制输入大小、请求速率和上下文；对 Pi/外部 provider 响应做 schema 校验。
- Ask first：监听非 loopback、增加认证方式或暴露更多兼容 API。
- Never：把反向代理变成默认公网服务；在日志中记录完整 prompt 或凭据。

## Open Questions

具体兼容 endpoint 以当前 Pi SDK 能力和最小实际客户端需求为准，不预先实现完整 OpenAI API。
