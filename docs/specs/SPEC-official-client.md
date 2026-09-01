# Spec: official-client

状态：已确认；代码实现（2026-09-01）；组件、协议客户端与基础 E2E 已验证
模块 ID：`official-client`

## Objective

完成官方 Web 客户端的当前缺口，并使同一套 Solid UI 同时适配桌面窗口和移动 Web/PWA。核心入口保持单一 AI 对话，侧栏管理会话、计划和设置，执行过程按需展开。

## User-visible Contract

- Scheduled 页面变为可操作的计划任务列表和编辑流；设置页所有入口显示真实内容；远程连接提供扫码、设备列表和连接状态。
- 通过服务端 snapshot/event 同步，不把前端本地猜测当成权威；断线、序列缺口和服务重启自动重新同步。
- 320/768/1024/1440px 均可用；核心按钮、输入框、会话切换和设置入口不被隐藏或横向溢出。
- 所有加载、空、错误、离线和无权限/未配对状态都可理解；交互元素键盘可达并具备 accessible name。

## Testing and Success Criteria

- [x] Scheduled、设置、远程配对 URL 解析和 PWA client adapter 有组件/客户端测试；基础桌面 E2E 已通过。
- [x] 基础浏览器巡检无业务控制台错误，HTTP/WS 请求按 protocol 校验，关键控件具备 accessible name；远程真实拓扑仍待验收。
- [x] 页面保持温暖奶油色、绿色、宽松留白和简洁视觉，当前可见入口没有装饰性占位。

## Boundaries

- Always：组件单一职责；数据获取与展示分离；使用原生 button/link；用户内容自动转义/清洗。
- Ask first：引入新的 UI 框架、改变主导航结构或把业务状态写入 localStorage/IndexedDB。
- Never：用 mock 数据冒充服务端成功；让 Web 直接访问本机文件系统或密钥。

## Open Questions

PWA manifest、service worker 和离线缓存只在不改变“在线远程控制”语义的范围内加入；不做离线业务写入。
