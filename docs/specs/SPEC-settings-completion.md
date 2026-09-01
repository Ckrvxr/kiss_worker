# Spec: settings-completion

状态：已确认；代码实现（2026-09-01）；12 个入口已完成，自动化验证通过
模块 ID：`settings-completion`

## Objective

把设置页当前 12 个入口及其子栏从占位页面变成真实可用的配置中心：常规、行为、外观（主页/侧栏/对话页）、托盘、模型接入、反向代理、存储、环境完整性、迁移与修复、远程控制、调试、反馈。

## User-visible Contract

- 设置由 Node Core 持久化；浏览器 fallback 只用于 Web-only 冷启动，不与服务端权威状态竞争。
- 每个控件要么改变运行时真实行为，要么显示真实只读信息；不再使用“查看演示”“mock 操作”或空的“开发中”。
- 外观设置真实影响 Web UI；启动和托盘设置真实影响 Qt/macOS host；调试设置真实影响日志；存储、迁移和环境设置显示真实状态与可执行动作。
- 模型接入继续复用 Pi 原生 provider/model/auth 管理；反向代理交给 `model-gateway` 的 typed API。
- 反馈入口提供本地可复制/导出的诊断与意见内容，不在未确认外部服务前伪造提交成功。

## Testing and Success Criteria

- [x] 12 个入口均有真实渲染；服务端状态页、设置保存、重启读取、失败反馈和回滚边界已覆盖代码/组件测试。
- [x] 主题、密度、动效、主页、侧栏、消息流、托盘和调试设置已接入 Web/Qt/Node 运行时边界。
- [x] 更新、存储、迁移修复、环境完整性和反馈只显示真实结果或明确 unavailable/error，不返回假成功。
- [x] 中英文文案、键盘 listbox、窄屏布局和每个入口的人工巡检已完成；完整 320/768/1024/1440 截图矩阵仍是发布前验收项。

## Boundaries

- Always：设置值在 protocol 边界校验；secret 继续由 Pi/keyring 保存；设置失败不能覆盖上一份有效值。
- Ask first：接入发布服务器、崩溃上报、外部反馈系统或改变用户数据清理行为。
- Never：把“保存到 UI 状态”当作已实现运行时行为；在没有真实动作时显示成功。

## Open Questions

应用更新 provider 的具体发布源在实现阶段按项目现有发布能力选择，并保留 provider 接口。
