# ADR-005：对话流使用稳定身份和纯 reducer 合并

## Status

Accepted; transport details are superseded by ADR-006, tool payload and settlement lifecycle details are superseded by ADR-008.

## Date

2026-08-29

## Context

旧的对话实现把所有增量事件写入一个可变的 `activeAssistantId`。Pi 事件可能包含重复通知、tool update 先于 start、最终快照为空、多个 assistant message 段以及旧回合延迟到达；按事件抵达顺序处理会导致重复步骤、文本丢失或写入下一回合。

## Decision

Node Core 为每次 prompt 建立稳定的 `turnId`，为每个 assistant message 段建立 `messageId`，为每个输出事件建立唯一 `eventId`。官方客户端按 `eventId` 去重，不根据事件顺序重新推断消息归属；`agent_settled` 统一投影为一次 `agent_end`。

Web 使用纯 `reduceConversationEvent` 更新不可变的 `ConversationStreamState`：

- `eventId` 用于幂等处理；
- `turnId` 隔离回合，已结束回合的迟到事件直接丢弃；
- `messageId` 只用于同一回合内的 assistant 段去重和最终快照校正；展示层按 `turnId` 合并成一个 assistant 回答；
- `toolCallId` 用于 tool step upsert，允许 update/end 先到；
- 工具结果中的对象和数组按完整 JSON 透传，保留 `content`、`details`、diff、patch 等字段；
- 非空最终快照校正文本，空快照不覆盖已经收到的增量；
- 错误事件立即结束当前回合，之后的正常收尾事件不能恢复为成功。

展示层把消息和步骤视为只追加、按位置更新的时间线：Solid 使用 `<Index>` 保持相同位置的卡片和工具步骤 DOM 身份，避免 reducer 产生新对象后触发整卡卸载、入场动画重播和视觉闪烁。消息区仅在用户位于底部 96px 范围内时跟随最新输出；用户向上阅读后停止自动滚动，新 turn 发送时再恢复跟随。滚动计算同时监听正文的实际 DOM 变化，确保动画帧内落地的 Markdown 使用更新后的内容高度。

assistant 正文使用 Marked 解析 GFM，再由 DOMPurify 净化为安全 HTML；流式正文的解析和 DOM 更新合并到浏览器动画帧，多个同帧 token 只触发一次渲染。净化后的离线 DOM 与当前正文按节点类型、标签、属性和子节点递归对齐，匹配节点只更新文本和属性，不再整段替换 `innerHTML`。工具 JSON 结果递归展开为带完整字段路径的叶子项，达到深度保护边界后保留剩余对象的完整 JSON，因此 `content`、`details`、diff、patch 和未知字段都不会丢失。

Node Core 在同一 session 内只允许一个 Pi prompt 在执行；后续 prompt 必须等待上一回合结束，abort 仍可并发发送。UI 的展示状态只由 reducer 产生，不再由组件维护并行的活动 assistant/error 指针。

## Consequences

- 重复、乱序和延迟事件不会跨回合污染对话。
- 官方 protocol 契约新增可选的 `turnId/eventId/messageId` 字段，旧的无身份测试事件仍可由 UI 的当前活动回合兜底处理。
- Pi SDK 升级时必须验证 message segment、tool lifecycle 和 terminal event 的身份字段是否仍能映射。
- 事件合并逻辑可脱离 Solid/Qt 单独测试，减少 UI 运行时状态机的隐性分支。
- 同一回答和同一工具步骤在增量更新期间保持 DOM 身份；回归测试直接验证节点引用不变。
- Markdown 依赖 `marked` 与 `dompurify`；模型输出按不可信输入处理，禁止未经净化的 HTML、事件属性和危险 URL 进入 DOM。
- Markdown 帧合并测试验证两个同步增量只安排一次浏览器帧；E2E 覆盖桌面和 499px 窄屏下的 Markdown、结构化工具结果、折叠动画及横向溢出。
