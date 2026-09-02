# Kiss 当前实现状态

状态：已归档；本文件保留重命名变更的历史实施状态。

## 已完成变更：重命名为 Kiss

- [x] 将产品、仓库、包、运行时和 UI 标识统一为 Kiss。
- [x] 将应用配置/数据默认根目录统一为 `kiss_beta`，不迁移旧目录。
- [x] 通过 GitHub CLI 将仓库重命名为 `Ckrvxr/kiss`。
- [x] 完成全量构建、测试、lint、格式和 Qt CTest 验证。

来源：[plan-workbench.md](plan-workbench.md)

状态：代码实现完成；自动化验证通过；真实 EasyTier 跨公网拓扑与正式 macOS 发布验收待完成。

- [x] 共享 protocol、SQLite、Node Core、Pi session、命令幂等和状态事件边界
- [x] 设置页 12 个入口、所有子栏、真实保存/回读/失败回滚、中英文与移动布局
- [x] 能力页、统计页、模型接入、loopback OpenAI-compatible gateway
- [x] 一次性/间隔/每日/每周/触发式自然语言自动化、执行历史、重启恢复和默认跳过
- [x] macOS typed system operations、Pi 内置 loopback MCP 与工具鉴权
- [x] EasyTier 运行时适配、配对/撤销、多对多设备模型、远程 HTTP/WS 鉴权
- [x] 移动 Web/PWA、fragment QR 配对、断线重连与官方协议复用
- [x] Qt Node 生命周期、窗口恢复、后台启动、托盘和登录项接口
- [x] 自动化测试、生产构建、lint、格式检查、依赖审计、Qt CTest、浏览器关键路径 E2E
- [x] 官方 HTTP 成功/错误 envelope、typed Command receipt、状态查询和协议隔离
- [ ] 正式发布前决定 `/api/v1`、现有 `/api/*` 或兼容别名策略
- [ ] 在安装 `easytier-core` 的双机/手机网络拓扑中验证跨公网扫码、重连、撤销和后台任务
- [ ] 在正式 macOS bundle 中验证 launchctl 登录项、托盘和后台 Node/EasyTier 生命周期
- [x] 用户已审阅重命名变更并授权 commit/push
