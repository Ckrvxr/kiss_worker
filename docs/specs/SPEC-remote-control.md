# Spec: remote-control

状态：已确认；代码实现（2026-09-01）；协议/进程适配器自动化验证通过，EasyTier live topology pending
模块 ID：`remote-control`

## Objective

集成 `easytier-core`，让手机或其他个人设备通过移动 Web/PWA 免云账号扫码配对，跨公网访问指定电脑的完整 Kiss Worker 官方能力。

## User-visible Contract

- 电脑端生成可扫码的一次性配对信息；手机确认后加入个人设备组。
- 支持一台电脑对应多个手机、一个手机管理多台电脑；设备可查看、命名、断开和撤销。
- 远程客户端复用 HTTP JSON + WebSocket 官方协议，能够完成电脑端 Web UI 能完成的操作，包括对话、模型/设置、定时任务、系统交互和后台任务查看。
- EasyTier 由桌面端管理其子进程/运行状态；网络不可用时显示明确离线状态，不静默回退到公网裸监听。

## Testing and Success Criteria

- [x] 配对 token 一次性消费、哈希存储、撤销设备和多设备数据模型已实现并有服务/HTTP 测试；过期与多拓扑重连待真实环境验收。
- [x] EasyTier 子进程、状态、缺失/失败状态和 Node 远程监听重试边界已实现，并有 fake runtime 测试。
- [ ] 手机 PWA 在跨公网测试拓扑中完成快照、事件、命令和断线重连：当前开发机没有 `easytier-core`，待双机/手机拓扑验收。
- [x] 未配对、撤销设备和错误 token 无法访问业务 API，且会话令牌不再放入 URL 查询参数。

## Boundaries

- Always：远程 API 只在 EasyTier 虚拟网络上可达；设备配对凭据安全存储；审计连接和设备状态，不记录 prompt secret。
- Ask first：增加云端中继、账号体系、公开公网监听或新的远程控制协议。
- Never：把二维码当作永久 bearer secret；允许任意公网地址直连 Node Core；复制一套远程专用业务状态。

## Remaining Environment Verification

EasyTier 的官方嵌入/分发方式、macOS 权限要求、版本锁定和真实跨公网拓扑仍需在发布环境验证；二进制缺失时 UI 会明确显示 unavailable。
