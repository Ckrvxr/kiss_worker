# 待办任务清单 (Todo)

当前阶段所有核心功能与 Node-core 架构迁移任务（Task 1 ~ Task 40）已全部开发并验证完成。

## 阶段 2 待办规划

- [x] 规划并实现设置页「常规」：语言、冷启动窗口形态、冷启动默认会话和应用更新提示。
- [x] 低优先级：设置页「行为」显示“开发中”，移除当前暂定的行为设置项目。
- [x] 低优先级：设置页「外观」移除当前暂定的“内容密度”“启用短动效”“启动页”“显示欢迎语”“默认宽度”“显示搜索入口”“自动滚动”项目。
- [x] 低优先级：设置页「托盘」显示“开发中”，移除当前暂定的托盘设置项目。
- [x] 低优先级：设置页「反向代理」显示“开发中”，移除当前暂定的反向代理设置项目。
- [x] 低优先级：设置页「上下文管理」显示“开发中”，移除当前暂定的上下文管理设置项目。
- [x] 低优先级：设置页「分析」显示“开发中”，移除当前暂定的分析设置项目。
- [x] 低优先级：设置页「反馈」显示“开发中”，移除当前暂定的反馈设置项目。
- [x] 低优先级：设置页「迁移与修复」显示“开发中”，移除当前暂定的迁移与修复设置项目。

## 环境完整性

- [x] 增加 Node.js、Pi、`rg`、`fd` 的共享协议和 Node Core 检查服务。
- [x] 增加认证的 `GET /api/environment/integrity` 和 Web client contract。
- [x] 将设置页“环境完整性”接入真实检查、重新检查、错误状态和中英文文案。
- [x] 完成服务、协议、Web 测试以及 build、lint、format 验证。

## QQ 风格聊天时间节点

- [x] 为消息历史和实时事件补充可选 `createdAt` 时间戳。
- [x] 实现 30 分钟阈值、跨天/跨年格式化和消息流时间节点。
- [x] 完成时间分段边界测试、完整测试、构建、Web lint 和本次相关文件格式检查。

## 技能管理

规格：[SPEC-skill-management.md](../SPEC-skill-management.md)

- [x] Task 1：定义技能协议和偏好存储
  - Acceptance：共享 schema/type 覆盖两组 scope、清单、set-enabled command、updated event；默认启用；偏好可重启恢复。
  - Verify：`npm --prefix packages/protocol test`；`npm --prefix server test -- database.test.ts`。
  - Files：`packages/protocol/src/index.ts`、`packages/protocol/tests/protocol.test.ts`、`server/src/storage/database.ts`、`server/tests/database.test.ts`。
- [x] Task 2：实现技能清单和查询接口
  - Acceptance：扫描 `~/.agents/skills`、`~/.pi/agent/skills`，分组稳定排序，用户技能优先，空目录可用。
  - Verify：`npm --prefix server test -- skill-catalog-service.test.ts skills-route.test.ts`；`npm --prefix server run build`。
  - Files：`server/src/application/skill-catalog-service.ts`、`server/src/app.ts`、`server/src/main.ts`、相关 server tests。

### Checkpoint：Foundation

- [x] Task 1–2 focused tests 通过，路径、空目录和 Pi 规则已由测试覆盖。

- [x] Task 3：接入 Pi 技能过滤和延迟 reload
  - Acceptance：禁用技能不进入 system prompt/`/skill:name`；当前 turn 不打断；下一轮使用新集合。
  - Verify：`npm --prefix server test -- pi-tool-settings.test.ts session-registry.test.ts`。
  - Files：`server/src/pi/pi-sdk-adapter.ts`、`server/src/pi/session-registry.ts`、`server/src/application/session-service.ts`、相关 tests。
- [x] Task 4：接入启停命令和 `skills.updated` 事件
  - Acceptance：持久化、刷新活动 session、广播事件；重复命令幂等；失败不报告成功。
  - Verify：`npm --prefix server test -- command-service.test.ts app.test.ts`。
  - Files：`server/src/application/skill-catalog-service.ts`、`server/src/application/command-service.ts`、`server/src/app.ts`、`server/src/main.ts`、相关 tests。

### Checkpoint：Runtime

- [x] Task 3–4 focused tests 通过，已完成查询 → 切换 → 事件 → Pi 下一轮调用的 backend path。

- [x] Task 5：增加 Web client 技能契约
  - Acceptance：查询、切换、事件替换和两个目录动作可注入测试。
  - Verify：`npm --prefix web test -- network-agent-client.test.ts`；`npm --prefix web run lint`。
  - Files：`web/src/bridge/agent-contract.ts`、`web/src/bridge/e2e-agent-bridge.ts`、`web/src/client/network-client.ts`、相关 test。
- [x] Task 6：替换设置页技能演示为管理面板
  - Acceptance：两组技能、独立开关、两个根目录按钮、空/失败反馈；不显示独立加载状态。
  - Verify：`npm --prefix web test -- skill-management.test.tsx settings-view.test.tsx`。
  - Files：`SkillManagementPanel.tsx`、`SettingsView.tsx`、`settings-data.ts`、相关 test。
- [x] Task 7：补充中英文文案和 design-token 样式
  - Acceptance：中英文完整，可访问，键盘和焦点状态正常，技能文本安全渲染。
  - Verify：`npm --prefix web test -- i18n.test.ts global-styles.test.ts`；`npm --prefix web run format:check`。
  - Files：`web/src/i18n/locales/zh-CN.json`、`web/src/i18n/locales/en-US.json`、`web/src/ui/styles/global.css`、相关 test。
- [x] Task 8：实现 Qt 固定目录动作
  - Acceptance：两个无参数 nativeShell 操作只打开两个固定根目录，缺失时创建，失败可见。
  - Verify：Qt build + `ctest --test-dir qt/build --output-on-failure`。
  - Files：`qt/src/NativeShell.h`、`qt/src/NativeShell.cpp`、`qt/tests/native_shell_test.cpp`、Web adapter wiring。

### Checkpoint：User experience

- [x] Task 5–8 focused tests 通过；Qt nativeShell 使用两个固定根目录，普通浏览器不执行本地路径操作。

- [x] Task 9：完整回归和文档收口
  - Acceptance：旧技能 demo 文案清理，规格 success criteria 逐项通过，无无关 diff。
  - Verify：`npm test && npm run build && npm run lint && npm run format:check && cmake --build qt/build && ctest --test-dir qt/build --output-on-failure`。
  - Files：`SPEC-settings-ui.md`、规格/计划文档和本功能实现文件。

### Checkpoint：Complete

- [x] 所有规格验收完成；未执行 commit/push，等待用户明确授权。
