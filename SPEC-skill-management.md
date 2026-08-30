# Spec: Skill Management

状态：草案，待审核
模块 ID：`skill-management`
能力图：[CAPABILITY-MAP-skill-management.md](CAPABILITY-MAP-skill-management.md)

## Objective

在设置页「能力 → 技能」中，把当前的演示控件替换为已安装技能管理界面。Kiss Worker 用户可以清楚区分两类技能，查看技能名称和描述，独立启用或禁用每个技能，并打开对应的技能根目录。

成功标准是：用户不需要编辑配置文件，就能控制 Pi 后续调用会加载哪些技能；切换不会删除或改写技能文件，也不会中断当前正在执行的任务。

## Assumptions

1. 这是单用户本地桌面功能，技能目录从当前操作系统用户的 home 目录解析，不在代码中硬编码 `/Users/ckrvxr`。
2. 用户技能根目录是 `~/.agents/skills`。
3. 应用技能根目录是 Pi 默认的 `~/.pi/agent/skills`。虽然该目录在 Pi 中属于用户级目录，Kiss Worker 仍按产品语义把它展示为“应用技能”。
4. Kiss Worker 继续使用自己的 Pi `agentDir` 保存模型、凭据和 Session；不会把整个 `agentDir` 改为 `~/.pi/agent`，只把 `~/.pi/agent/skills` 作为明确允许的技能来源。
5. Pi SDK 当前提供 `DefaultResourceLoader`、`skillsOverride` 和 `AgentSession.reload()`；运行时通过这些能力筛选技能并在当前会话中刷新系统提示。
6. 当前版本仍允许一次性破坏式变更；不为新增技能偏好设计迁移链。没有历史偏好的技能默认启用。

## Scope

### In scope

- 将设置页「技能」条目从 `skills-status` 下拉框和演示按钮改为真实技能管理面板。
- 扫描以下两个固定根目录中的有效 Agent Skill：
  - 用户技能：`~/.agents/skills`
  - 应用技能：`~/.pi/agent/skills`
- 两组分开展示；每个技能展示名称、描述和启用/禁用开关。
- 新发现技能默认启用；启用状态按技能身份持久化，重启 Kiss Worker 后恢复。
- 禁用只影响 Pi 的技能发现/提示注入和显式 `/skill:name` 展开；技能文件本身保留不动。
- 开关变更立即更新运行时：当前正在执行的 agent turn 不被打断，当前 turn 结束后，当前会话下一轮调用使用新技能集合；没有正在执行的 turn 时立即刷新。
- 页面只提供两个目录按钮：打开用户技能根目录、打开应用技能根目录。
- 目录打开由 Qt `nativeShell` 完成；Web 不直接访问本地文件系统。
- 目录不存在时，目录操作可创建对应根目录后打开；扫描结果为空并显示明确空状态。
- 扫描、偏好变更和目录打开失败时，显示可访问的错误反馈，不伪造成功。

### Out of scope

- 安装、卸载、删除、复制、移动、编辑或更新技能文件。
- 技能内容编辑器、技能市场、第三方仓库同步和自动文件监控。
- 每个技能单独的“当前加载状态”或实时加载状态面板；开关状态就是用户可见的管理状态。
- 项目级技能、临时技能目录和除上述两个根目录之外的任意技能来源。
- 修改 Pi/Codex 其他配置、模型、工具、Session 或凭据目录。
- 中断当前任务来强制重新加载技能。

## User Experience

1. 用户从设置页进入「能力 → 技能」后，界面加载两组技能。
2. 每组显示组标题、简短说明和一个“打开技能目录”按钮。
3. 技能按名称稳定排序；每行显示名称、描述和开关。不存在有效技能时，组内显示空状态。
4. 切换开关后，开关保持新值，并显示“已启用/已禁用”的页面内反馈；不另显示“加载中”或“当前加载状态”。
5. 当前 agent 正在运行时切换开关，不影响正在进行的工具调用和模型调用；任务结束后下一轮使用新状态。
6. 目录按钮只打开根目录，不打开某个技能子目录；整页除每个技能的开关外，只有这两个目录按钮。
7. Web 浏览器没有桌面 `nativeShell` 时，目录按钮显示明确的“桌面功能不可用”反馈，不尝试调用任意路径或浏览器下载。

## Runtime and Data Contract

### Skill identity

技能身份由 `scope` 与规范化后的 `SKILL.md` 绝对路径共同确定：

```ts
type SkillScope = "user" | "application";

type SkillDescriptor = {
  id: string; // server-generated opaque identity
  scope: SkillScope;
  name: string;
  description: string;
  filePath: string;
  enabled: boolean;
};
```

客户端不得自行拼接或提交文件路径来控制任意文件；`skillId` 必须由服务端在当前目录清单中校验。`filePath` 只用于只读展示/诊断，UI 默认不需要显示完整绝对路径。

### Discovery

- Node Core 负责扫描两个根目录并返回技能清单；Web 不读取目录。
- 技能解析复用 Pi SDK 的 Agent Skills 解析规则，不复制一套宽松解析器。
- 只返回通过 Pi 技能名称和描述校验、且包含有效 `SKILL.md` 的技能。
- 两个根目录都允许为空或暂时不存在；这不是服务错误。
- 同名技能的运行时优先级必须固定并写入实现测试。首选顺序是用户技能优先于应用技能，以便用户技能覆盖同名应用默认技能；目录清单仍按来源分别展示。

### Persistence

- 技能偏好由 Node Core 作为权威状态保存，不使用 Web `localStorage` 保存业务状态。
- 偏好键以技能的规范化身份为索引，值只有布尔值；没有记录等同于 `enabled: true`。
- 偏好写入现有应用 SQLite 设置边界，不能写入 Pi 技能文件或 Pi 原生配置。
- 读写使用参数化 SQL/现有数据库接口；不记录技能正文、API Key、OAuth token 或完整提示词。

### Pi runtime application

- 创建 `DefaultResourceLoader` 时显式加入两个技能根目录，不能依赖 Node 进程当前 `HOME` 的偶然值。
- 在 `skillsOverride` 中按 Node Core 当前偏好过滤禁用技能；过滤必须发生在技能进入系统提示和 `/skill:name` 展开之前。
- 技能开关变更后，所有受影响的活动会话都要安排 `AgentSession.reload()`：
  - idle 会话立即刷新；
  - streaming 会话在当前 turn settle 后刷新；
  - 刷新不取消工具调用，不发送 steer，不创建新会话。
- Pi reload 失败时，命令返回统一错误，不能向 UI 报告成功；持久化状态与运行时状态不得悄悄分叉。

## API Contract

所有接口都要求现有本地会话认证，并沿用项目统一错误包络。

### `GET /api/skills`

返回当前两组技能和两个固定根目录的信息：

```ts
type SkillCatalog = {
  groups: Array<{
    scope: SkillScope;
    rootPath: string;
    skills: SkillDescriptor[];
  }>;
};
```

`groups` 必须始终包含 `user` 和 `application` 两项，顺序固定；不存在的根目录返回空 `skills`，不返回异常堆栈。

### `skill.set-enabled` command

```ts
type SetSkillEnabled = {
  type: "skill.set-enabled";
  skillId: string;
  enabled: boolean;
};
```

命令成功返回更新后的 `SkillDescriptor`，并广播 `skills.updated`；重复提交相同状态是幂等的。未知 `skillId`、不属于两个允许根目录的技能或非法 payload 返回验证错误。

### `skills.updated` event

事件携带更新后的技能描述或完整 `SkillCatalog`，客户端收到后替换本地技能状态，不自行推断其他技能的状态。

### Native directory contract

Qt `nativeShell` 增加两个无参数能力，而不是暴露任意路径 API：

```ts
openUserSkillsDirectory?: () => void | Promise<void>;
openApplicationSkillsDirectory?: () => void | Promise<void>;
```

Qt 根据自身 `QDir::homePath()` 解析并校验固定目录，只允许打开上述两个目录；使用系统默认文件管理器打开本地目录。目录按钮失败时返回可识别失败结果或抛出统一错误，由 Web 显示反馈。

## Tech Stack

- Solid.js + TypeScript + Vite：技能管理面板和可访问交互。
- Node.js + TypeScript + Fastify：目录扫描、技能目录清单、偏好命令和 Pi 会话刷新。
- `@earendil-works/pi-coding-agent` `0.84.3`：技能解析、资源加载和会话 reload。
- 现有 SQLite `AppDatabase`：技能偏好权威存储。
- C++20 + Qt 6：两个固定根目录的 nativeShell 打开能力。
- 现有 TypeBox 协议：查询、命令和事件 schema；不引入新的生产依赖。

## Commands

```sh
npm install
npm --prefix server test
npm --prefix web test
npm --prefix packages/protocol test
npm run build
npm run lint
npm run format:check
cmake -S qt -B qt/build -DCMAKE_BUILD_TYPE=Debug
cmake --build qt/build
ctest --test-dir qt/build --output-on-failure
```

## Project Structure

```text
packages/protocol/src/index.ts                 # Skill DTO、query/command/event schema
packages/protocol/tests/protocol.test.ts       # 协议成功/拒绝 fixture
server/src/application/skill-service.ts        # 清单和启停用例
server/src/pi/skill-manager.ts                 # Pi loader/filter/reload 适配
server/src/storage/database.ts                 # 偏好持久化复用边界
server/src/app.ts                              # GET /api/skills 和命令接入
server/src/application/snapshot.ts              # 如纳入初始快照则维护一致性
server/tests/skill-service.test.ts              # 发现、默认值、持久化和失败回滚
server/tests/pi-skill-manager.test.ts          # filter、reload 排队和冲突优先级
web/src/bridge/agent-contract.ts                # Web 侧技能契约
web/src/client/network-client.ts               # 查询、命令和事件 adapter
web/src/ui/features/settings/SkillManagementPanel.tsx
web/src/ui/features/settings/settings-data.ts  # 技能条目替换演示控件
web/src/ui/features/settings/SettingsView.tsx # 面板路由和反馈接入
web/tests/skill-management-panel.test.tsx      # 分组、开关、按钮和错误反馈
qt/src/NativeShell.h/.cpp                      # 两个固定目录打开能力
qt/tests/native_shell_test.cpp                 # 路径白名单和失败行为
```

## Code Style

协议和内部状态使用可穷尽的 discriminated union；服务端返回 DTO，不让 Web 直接依赖 Pi SDK 类型：

```ts
type SkillScope = "user" | "application";

type SkillDescriptor = {
  id: string;
  scope: SkillScope;
  name: string;
  description: string;
  filePath: string;
  enabled: boolean;
};

function isAllowedSkillPath(
  filePath: string,
  roots: Record<SkillScope, string>,
) {
  return Object.values(roots).some((root) => isPathInside(filePath, root));
}
```

约定：TypeScript 严格模式；路径先规范化再比较；协议输入在 HTTP/命令边界校验；Solid 组件使用局部 signal；所有按钮和开关使用原生控件并提供可访问名称；技能名称/描述使用框架文本渲染，不注入 HTML。

## Testing Strategy

- **Protocol contract**：验证 `SkillCatalog`、`skill.set-enabled` 和 `skills.updated` 的合法/非法 payload、未知字段和未知 scope。
- **Catalog unit**：使用临时目录验证两根目录分组、名称/描述解析、排序、空目录和无效技能处理。
- **Preference unit/integration**：验证默认启用、单技能切换、重启恢复、未知技能拒绝、数据库写入失败不报告成功。
- **Runtime integration**：使用 Pi SDK 临时 agent 目录验证两个额外技能路径、同名优先级、禁用技能不出现在 system prompt 且不能通过 `/skill:name` 展开；验证 idle 立即 reload、streaming 延迟到 settle 后 reload。
- **Transport integration**：验证认证、查询响应、统一错误包络、命令幂等性和 `skills.updated` 事件。
- **Web component**：验证两组标题、技能列表、默认开关、切换反馈、仅两个目录按钮、无加载状态文案、空状态和 nativeShell 不可用反馈。
- **Qt integration**：验证两个 slot 只允许固定目录，目录打开失败能返回失败，不接受任意 Web 传入路径。
- **回归**：现有设置页、对话页、模型接入、协议、Node Core 和 Qt 测试保持通过。

## Boundaries

- **Always**：使用两个固定根目录；Node 是技能清单和偏好的权威；路径规范化并做根目录白名单校验；数据库查询参数化；技能正文作为不可信文本处理；错误不泄漏绝对路径以外的内部堆栈；保留文件；活动 turn 不被打断；沿用 design tokens 和可访问控件；实现前先写失败测试。
- **Ask first**：改变两组根目录；把 `~/.pi/agent` 整体作为 Kiss Worker `agentDir`；增加安装/删除/编辑能力；增加第三方来源；改变 Pi 同名优先级；增加生产依赖；修改认证或 Qt/Web 协议边界。
- **Never**：读取或写入两个根目录之外的技能文件；接受任意路径并交给 shell/Qt；执行或解释技能正文为本地命令；把技能正文、secret、token 写入日志或 SQLite；在 Web 使用 `innerHTML` 渲染技能描述；commit 或 push。

## Success Criteria

1. 设置「能力 → 技能」不再显示旧的 `skills-status` 下拉框或“查看技能演示”按钮。
2. 页面始终展示“用户技能”和“应用技能”两组，分别对应 `~/.agents/skills` 和 `~/.pi/agent/skills`；两组可为空且不会互相混淆。
3. 有效技能显示名称、描述和独立开关；新发现技能默认启用，切换后的状态在应用重启后恢复。
4. 页面除技能开关外只有两个目录按钮，分别打开两个根目录，而不是技能子目录或任意路径。
5. 禁用技能的文件仍存在；Pi 新的 system prompt 和 `/skill:name` 展开都不会使用该技能。
6. 开关变更不创建新会话、不发送中断；运行中的当前 turn 完成后，当前会话下一轮使用新技能集合；idle 会话立即使用新集合。
7. 目录读取、偏好写入、Pi reload 或 nativeShell 不可用时，UI 有可访问的失败反馈且不显示成功状态。
8. 所有新协议输入/输出有 TypeBox schema，受保护 API 使用统一错误包络，未知 skillId 和越界路径被拒绝。
9. `npm run build`、`npm test`、`npm run lint`、`npm run format:check` 以及 Qt CTest 全部通过，既有设置和对话能力无回归。

## Open Questions

- “应用技能”物理上位于 Pi 默认用户目录 `~/.pi/agent/skills`；是否接受它可能被 Pi CLI 或其他工具同时修改？本规格先按用户已确认的路径执行。
- 同名技能首选“用户技能覆盖应用技能”；如果产品希望应用技能不可被覆盖，应在实现前改写该优先级和冲突测试。
- 目录不存在时是否自动创建由实现统一处理；当前规格选择创建后打开，以保证两个按钮始终可用。
