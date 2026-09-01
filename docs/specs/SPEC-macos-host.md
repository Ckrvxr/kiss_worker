# Spec: macos-host

状态：已确认；代码实现（2026-09-01）；Qt 构建与 CTest 通过
模块 ID：`macos-host`

## Objective

让 macOS 桌面宿主支持开机自启、后台运行、托盘、窗口恢复和 Node Core 生命周期管理，为本地和远程使用提供持续运行的电脑端服务。

## User-visible Contract

- 关闭主窗口只隐藏到托盘，Node Core、计划任务和远程服务继续运行。
- 用户选择退出时，Qt 有界等待 Node 优雅关闭，再处理异常退出。
- 开机自启可在设置页启用/关闭；托盘图标和菜单状态与设置一致。
- Node 崩溃显示真实故障状态，可由用户重新启动，不降级到 mock。

## Testing and Success Criteria

- [x] Qt CTest 覆盖 Node ready 生命周期、窗口隐藏、启动参数、托盘属性、登录项方法和退出接口。
- [x] macOS host 已将启动窗口、登录项和托盘控件接到 Node/Web 设置；完整 launchctl 重启矩阵待正式宿主验收。
- [ ] 后台 Node 执行计划任务并接受已配对设备连接：需要真实 EasyTier 与完整打包宿主拓扑验收。

## Boundaries

- Always：Qt 只负责生命周期和平台能力；业务状态通过 Node API；托盘文案复用 Web i18n catalog。
- Ask first：改变 macOS 登录项权限、引入 Swift helper 或 App Sandbox entitlement。
- Never：在 Qt 中实现会话、设置、MCP 或远程业务逻辑。

## Open Questions

正式 bundle、签名和安装流程继续不作为本轮发布目标；开发构建先验证宿主行为。
