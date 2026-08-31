# Tasks: Session Lifecycle, Live Recovery, and Sidebar Indicators

## 已完成

- [x] 在 `packages/protocol/src/index.ts` 增加 execution/attention/live turn 和 snapshot 字段。
- [x] 在 `server/src/storage/database.ts` 增加 `session_runtime` 持久化 projection；attention 支持按 turn 条件已读。当前版本不引入独立 event journal。
- [x] 增加 `SessionStateService`，统一处理 Pi 活动、完成、错误、中断、未知和 stale recovery。
- [x] 让不同 session 并行、同一 session prompt 串行；snapshot inspect 和 abort 不等待活动 prompt。
- [x] 让 `/api/sessions`、`/api/sessions/:id`、app snapshot、`session.updated` 使用真实状态，并增加 `session.mark-read`。
- [x] Network client 和 App 建立长生命周期的 session 状态订阅；修复 snapshot/replay 缓冲顺序。
- [x] ConversationView 从正式 history + `liveTurn` 恢复运行中/终态输出、思考和工具进度。
- [x] Sidebar 实现 `◉`、`✓`、`!`、`—`、`?`，包括颜色、动画和无障碍标签。
- [x] 当前会话终态反馈 3 秒，切换离开立即清除；非当前会话 attention 持久化到进入会话。
- [x] 启动时将遗留活动 projection 标为 unknown，不自动重新提交 prompt。

## 剩余验证

- [ ] 用真实 Pi 跑两个并行会话，切换期间返回并确认部分文本、思考、工具输出均恢复。
- [ ] 验证真实托盘隐藏/恢复、显式退出和 Node 异常重启后的 unknown 状态。
- [ ] 清理现有 browser e2e 脚本在 `web/scripts/test-e2e.mjs:497` 对已移除 `.conversation-view__header` 的旧断言。

## 已执行检查

- [x] `npm run lint`
- [x] `npm run test`
- [x] `npm run build`
- [x] `task test`
- [x] `task build`
- [x] 涉及文件的 workspace format check、Web/Server 测试和 Qt 单元测试（根目录 `AGENTS.md` 保留既有格式告警）
