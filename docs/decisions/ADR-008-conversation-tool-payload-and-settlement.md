# ADR-008：对话工具数据保真与回合最终收敛

## Status

Accepted

## Date

2026-08-31

## Context

Pi 的工具事件结果不是固定字符串，而是可能包含 `content`、`details`、diff、patch 和其他结构化字段的对象。Pi 同时会先发出低层 `agent_end`，再根据重试、压缩或队列继续执行，最后才发出 `agent_settled`。如果把对象强行转成文本，工具面板会丢失结果；如果把低层结束当作最终结束，自动重试会被 UI 显示成失败。

## Decision

- Node Core 将工具参数、progress 和 result 序列化为 JSON 字符串；普通字符串保持原样。这样保持官方 protocol 的字符串边界，同时完整保留结构化字段。
- 历史工具记录与实时工具事件都携带可选的 `arguments`，工具结果放在 `output/result` 中，前端使用同一个结构化结果解析器展示。
- `agent_end` 只代表一次低层运行结束，不向 UI 投影最终完成；`agent_settled` 才投影为 `agent_end`。临时 assistant 错误等待 retry 结果，只有最终 settled 仍失败时才投影 `agent_error`。
- WebSocket sequence 出现间隙时，client 从 server 的短期事件缓冲区请求缺失事件并按 sequence 重放；缓冲区不足时回退到 snapshot。

## Consequences

- 工具参数、content、details、diff、patch 和未知字段可以在历史与实时场景中展示。
- 官方 protocol 增加可选字段，不要求旧事件生产者提供参数。
- UI 必须允许“成功但无输出”的工具结果，不能用错误文案作为空结果占位符。
- 事件缓冲区只能修复其保留窗口内的断线；更早的间隙仍需要依靠重新打开会话取得已持久化历史。
