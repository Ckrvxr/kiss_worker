# Spec: Responsive Window Layout

## Objective

将 Kiss Worker 的桌面窗口最小尺寸调整为 `400 × 400px`，并在不改变正常大窗口布局的前提下，适配极端窄窗口。布局由窗口宽度驱动：`600px` 以下自动收起侧栏，`500px` 以下将侧栏内容重排为固定顶栏；顶栏保留现有功能但只显示 Logo 和图标，会话入口单行横向滚动。

## Responsive Contract

- Qt 窗口最小尺寸为 `400 × 400px`。
- 宽度 `≥600px`：使用现有完整侧栏布局；用户已手动收起时不自动展开。
- 宽度 `500–599px`：强制图标侧栏，不提供展开文字侧栏的操作。
- 宽度 `400–499px`：使用约 60px 高的固定顶栏；不显示收起按钮；Logo、New chat、Search、导航、Settings 和会话图标直接平铺，会话单行横向滚动。
- 窗口恢复宽度后不自动恢复完整侧栏，保持当前收起状态，用户可在允许的宽度下手动展开。
- 主页和对话页在极窄窗口隐藏或弱化装饰背景；正文文字保留。
- 对话页消息区独立纵向滚动，composer 保持底部可见，内部工具栏允许换行且不能横向溢出。
- 设置页在窄屏改为上下布局：设置导航位于详情上方并横向滚动，详情单列并独立纵向滚动；设置项名称和控件允许换行。

## Tech Stack

- Qt 6 / QWebEngine：负责原生窗口最小尺寸。
- SolidJS + TypeScript：负责应用结构和交互状态。
- CSS：沿用现有设计 token、断点和组件类名，不增加 UI 依赖。
- Vitest / Testing Library：组件和行为回归。
- `agent-browser`：浏览器运行态尺寸、截图和横向溢出验收。

## Commands

- Qt build: `cmake --build qt/build -j2`
- Qt test: `ctest --test-dir qt/build --output-on-failure`
- Frontend test: `npm --prefix web test`
- Frontend build: `npm --prefix web run build`
- Type check: `npm --prefix web run lint`
- Format check: `npm --prefix web run format:check`
- E2E: `npm --prefix web run test:e2e`

## Project Structure

- `qt/src/main.cpp`：原生窗口尺寸和 WebEngine 宿主。
- `web/src/ui/features/shell/Sidebar.tsx`：侧栏内容和折叠交互。
- `web/src/ui/features/home/HomeView.tsx`：主页布局。
- `web/src/ui/features/conversation/ConversationView.tsx`：对话布局和消息滚动。
- `web/src/ui/features/settings/SettingsView.tsx`：设置页结构。
- `web/src/ui/components/TaskComposer.tsx`：主页/对话共用输入框。
- `web/src/ui/styles/global.css`：全局响应式布局。
- `web/tests/`：组件、App 和浏览器回归测试。

## Code Style

响应式行为优先使用语义化状态类和媒体查询；仅在必须改变交互能力时使用窗口媒体查询驱动的 Solid 状态。保留现有设计 token，避免在组件内散落尺寸常量。

```css
@media (max-width: 599px) {
  .sidebar:not(.sidebar--topbar) {
    /* narrow layout only */
  }
}
```

## Testing Strategy

- 单元/组件测试：验证侧栏在响应式模式下的可见控件、ARIA 标签、会话滚动容器和手动折叠边界。
- 集成测试：验证 Home、Conversation、Settings 在不同模式下仍保持核心操作和路由。
- 浏览器 E2E：在 `1440×900`、`1000×800`、`599×600`、`499×600`、`400×400` 下检查截图、可见核心控件、无横向溢出和无 console error。
- 设置页额外截图验证 `499×600`、`400×400`；对话页额外截图验证 `499×600`、`400×400`。

## Boundaries

- Always: 保持 `≥600px` 的现有大布局；运行前端测试、构建、Lint、格式检查和 Qt 构建测试；用截图验收关键尺寸。
- Ask first: 新增依赖、改变真实 bridge/API/数据存储、改变大窗口视觉结构。
- Never: 通过缩放整个页面代替响应式布局；隐藏发送、会话切换、Settings 等核心入口；引入新的 fake response 或修改会话数据逻辑。

## Success Criteria

- [ ] Qt 窗口可以缩小到 `400 × 400px`，且不能继续缩小。
- [ ] `≥600px` 的截图与现有大布局保持一致，无明显回归。
- [ ] `500–599px` 强制显示图标侧栏，主内容不被挤出视口。
- [ ] `400–499px` 显示固定顶栏，顶栏无收起按钮，所有入口可操作，会话可横向滚动。
- [ ] 主页、对话页、设置页在 `400 × 400px` 下无横向滚动、无裁切，核心操作可用。
- [ ] 设置页在窄屏保持清晰层级，详情单列，设置导航和详情滚动策略符合约定。
- [ ] 自动化测试、构建、Lint、格式检查和截图验收全部通过。

## Open Questions

- 无。断点、顶栏组成、滚动方向、窗口状态恢复和截图验收尺寸已确认。
