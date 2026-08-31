# Spec: prompt-queue-ui

## Objective

让用户在 Agent 运行时继续输入下一步操作，并在发送框附近选择“排队”或“打断”。UI 立即提交到服务端，但不维护本地队列真相；队列显示、删除结果、切页恢复和重连恢复都来自服务端快照/事件。

## Tech Stack

- Solid.js 1.9 + TypeScript
- 现有 `TaskComposer`、`ConversationView` 和 conversation state reducer
- 现有奶油色/绿色设计系统与 CSS tokens
- Vitest + Solid Testing Library；关键路径使用 `web/scripts/test-e2e.mjs`

## User Experience

### Composer

- 只有 Agent 运行时显示模式控件，控件默认选择 `queue`；空闲时隐藏“排队/打断”。
- 模式切换放在发送按钮附近，使用可键盘操作的两态控件，并用 `aria-pressed` 表达当前状态。
- 运行期间 textarea 始终可输入。
- 运行期间有文字：发送按钮提交当前选择的模式；`interrupt` 的可访问名称明确为“打断并发送”。
- 运行期间无文字：发送按钮保留现有“停止执行”能力；停止只中断当前项，不删除服务端待执行项。
- 空闲时发送按钮正常直发；发送后清空输入，不创建服务端队列项，也不对队列做本地乐观删除/插入。

### Queue panel

- 发送框上方或紧邻区域显示当前会话服务端队列。
- `queued` 显示“排队中”和删除按钮。
- 队列卡片只显示 `queued` 未发送项，并提供删除按钮；`running`、`failed`、`interrupted`、`unknown`、`completed` 均不显示在活动队列卡片中，但仍可保留在服务端快照中。
- `queued` 项只显示在队列卡片，不立即写入聊天记录；服务端将其领取为 `running` 后，客户端才用其 message/turnId 创建聊天中的用户消息和 Agent activity。
- 删除按钮只发 `session.prompt.delete`；成功或失败均等待服务端事件/响应后更新，不自行 splice 本地列表。
- 没有 `queued` 项时不渲染队列卡片，也不显示“暂无排队操作”的空状态。

## State and Lifecycle

- `ConversationView` 打开会话后用 `AgentSession.queue` 初始化队列。
- 订阅 `subscribeSessionQueueUpdates`，仅应用 sessionId 相同的完整服务端列表。
- 空闲直发和 interrupt 直发可以在提交时创建聊天中的用户消息；普通排队提交不能本地预先创建聊天消息。
- 当前 turn 从 queued 变为 running 时，使用 queue item 的 message 和 turnId 创建会话中的用户消息/Agent activity；不因本地 queue submit 预先创建一个假运行 turn。
- 手动停止或 Agent 错误后保留 queued 卡片，不自动执行；之后一次空闲直发正常完成后才继续旧队列。
- 切换页面时只清理 UI 订阅，不调用服务端 abort/close；返回页面重新 openSession 获取 history/liveTurn/queue。
- 运行中输入但尚未发送的文字属于 composer 本地草稿，不写入队列；已发送的文字才是服务端队列项。
- 网络错误显示可恢复的队列错误状态；不将命令失败误显示为已删除/已入队。没有 queued 项时不渲染空队列卡片。

## Commands

- Build: `npm run build --workspace @kiss-worker/web`
- Unit test: `npm run test --workspace @kiss-worker/web`
- Focused test: `npm run test --workspace @kiss-worker/web -- conversation-live task-composer network-agent-client`
- Lint: `npm run lint --workspace @kiss-worker/web`
- Format check: `npm run format:check --workspace @kiss-worker/web`
- E2E: `npm run test:e2e --workspace @kiss-worker/web`

## Project Structure

- `web/src/ui/components/TaskComposer.tsx`、`use-task-composer.ts` → mode 控件、运行中输入和按钮语义
- `web/src/ui/features/conversation/ConversationView.tsx` → session queue 订阅、发送和删除命令
- `web/src/ui/features/conversation/conversation-state.ts` → 多 turn 事件归并和恢复
- `web/src/client/agent-contract.ts`、`network-client.ts` → 客户端队列契约和事件映射
- `web/src/ui/styles/global.css` → 队列、模式控件、状态和响应式样式
- `web/src/i18n/locales/zh-CN.json`、`en-US.json` → 文案
- `web/tests/*`、`web/scripts/test-e2e.mjs` → 组件、客户端和浏览器测试

## Code Style

模式控件使用原生 button，状态通过 props/信号显式传递：

```tsx
<button
  aria-pressed={promptMode() === "interrupt"}
  class="composer-mode-toggle"
  type="button"
  onClick={() =>
    props.onPromptModeChange?.(promptMode() === "queue" ? "interrupt" : "queue")
  }
>
  {promptMode() === "queue"
    ? t("composer.queueMode")
    : t("composer.interruptMode")}
</button>
```

交互元素必须有可读名称；状态不能只依赖颜色；使用项目已有间距、圆角和语义色，不引入新的 UI 框架。

## Testing Strategy

- `TaskComposer` 测试运行中输入、queue/interrupt 切换、按钮 accessible name、空输入停止和有文字发送。
- `ConversationView` 测试运行中第二次提交、服务端 queue update、删除 pending、拒绝删除 running、切页重开恢复。
- `network-agent-client` 测试 queue snapshot/event 映射和事件订阅释放。
- conversation state 测试多个 turn 按 turnId 独立收敛，打断保留 partial output。
- E2E 覆盖：空闲直发不入队、运行中继续输入并排队、切换 interrupt、删除 pending；不依赖真实 API，使用测试运行时/稳定 fake。

## Boundaries

- Always：服务端事件是唯一队列真相；按钮和状态支持键盘/读屏；320/768/1024/1440px 都可用。
- Ask first：改变发送框整体布局、持久化模式选择、增加拖拽排序或引入 UI 依赖。
- Never：运行中禁用 textarea；用本地 `queueItems.splice()` 假装删除成功；把用户输入写入 localStorage。

## Success Criteria

- [ ] Agent 运行时可继续编辑并发送下一条操作。
- [ ] 运行中默认 queue 模式按 FIFO 展示和执行，interrupt 模式可从发送框附近切换；空闲时两种控件隐藏并直发。
- [ ] pending 队列项即时显示且可删除；没有 pending 时不渲染队列卡片。
- [ ] 页面切换、重连、服务端队列事件重放后 UI 与服务端一致。
- [ ] 停止当前 Agent 后保留 partial output，不出现误导性的模型服务错误卡片。
- [ ] UI 无控制台错误，关键交互有可访问名称并通过现有测试/构建。

## Open Questions

无。模式选择本期为当前 composer 的本地 UI 状态，不跨会话/重启持久化；每次发送的 mode 由命令显式传给服务端。
