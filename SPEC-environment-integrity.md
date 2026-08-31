# Spec: 环境完整性

状态：已实现，待审核

## Objective

在设置页的“环境完整性”条目中，帮助用户快速确认 Kiss Worker 依赖的本机命令是否可用。页面只检查系统 `PATH` 中的 `node`、`pi`、`rg` 和 `fd`，不安装、不修复、不修改用户环境。

成功标准：用户进入页面后，可以直接看到四项依赖的“可用/失效”状态；失效项能够说明是找不到命令、版本不符合还是命令执行失败；点击“重新检查”后能得到一份新的检查结果。

## Confirmed Requirements

### 检查项

| 显示名称 | 实际命令         | 可用条件                   |
| -------- | ---------------- | -------------------------- |
| Node.js  | `node --version` | 命令成功，且主版本 `>= 24` |
| Pi       | `pi --version`   | 命令成功；不设固定最低版本 |
| ripgrep  | `rg --version`   | 命令成功；不设固定最低版本 |
| fd       | `fd --version`   | 命令成功；不设固定最低版本 |

这里的 Pi 指系统 `PATH` 中可执行的 `pi` 命令，不检查 Node Core 内部的 npm Pi SDK 包。

### 触发时机

- 用户进入 `/settings/integrity` 时自动执行一次完整检查。
- 页面提供“重新检查”按钮，点击后重新执行四项检查。
- 检查进行中，按钮不可重复提交；四项检查完成后一次性更新页面结果。
- 页面离开后，检查请求可以自然完成，但不需要在后台持续轮询或保存结果。

### 展示规则

- 每项展示小写工具名称、版本号、状态和失效原因。
- 不在检查项下方显示具体检查命令；版本号直接显示在工具名称旁边。
- 最终状态只有“可用”和“失效”；检查过程允许展示“检查中”作为临时状态。
- 可用项不显示错误信息。
- 失效项显示简短、可读的原因，例如“未找到 `pi` 命令”“Node.js 版本低于 24”“命令执行失败”。
- 不提供安装按钮、修复按钮、复制命令、外部链接或自动处理。
- 不持久化检查结果，不把检查结果写入应用设置或 SQLite。

## Proposed Architecture

环境检测属于 Node Core 的本机能力，不属于 Web UI 或 Qt Shell。

```text
SettingsView
    │ GET /api/environment/integrity
    ▼
Node transport + auth
    ▼
EnvironmentIntegrityService
    ├─ node --version
    ├─ pi --version
    ├─ rg --version
    └─ fd --version
```

### HTTP 接口

新增只读接口：

```text
GET /api/environment/integrity
```

接口要求现有本地会话认证。每次请求都执行实时检查，不使用缓存；“进入页面”和“重新检查”都调用同一个接口。

建议响应：

```ts
type EnvironmentCheckId = "node" | "pi" | "rg" | "fd";

type EnvironmentCheckFailureCode =
  | "not-found"
  | "non-zero-exit"
  | "timeout"
  | "version-too-old"
  | "invalid-version"
  | "execution-error";

type EnvironmentCheckResult =
  | { id: EnvironmentCheckId; status: "available"; version: string }
  | {
      id: EnvironmentCheckId;
      status: "invalid";
      reasonCode: EnvironmentCheckFailureCode;
      version?: string;
    };

type EnvironmentIntegrityResponse = {
  checkedAt: string;
  items: EnvironmentCheckResult[];
};
```

检查项缺失或执行失败属于正常的检查结果，接口仍返回 `200`，对应项为 `invalid`。只有检查服务本身无法运行时才返回统一的 `ErrorEnvelope`。

### 检查执行规则

- 使用固定的可执行文件名和固定参数，不拼接用户输入，不经 shell 解释器执行。
- 四项检查可以并行执行；响应中的顺序固定为 Node.js、Pi、ripgrep、fd。
- 每项设置有限超时，建议为 5 秒；超时视为失效，原因显示为命令执行超时。
- 标准输出只用于读取版本和判断 Node.js 主版本；不把完整标准输出或标准错误直接当作 UI 文案。
- 原始错误只在服务端转换为稳定的 `reasonCode`，不返回堆栈、环境变量或其他敏感信息；Web 通过 i18n 将原因代码显示为当前语言文案。
- Node.js 版本解析失败视为失效；Pi、`rg`、`fd` 只要版本命令以成功状态退出即可。

## UI Design

### 页面结构

沿用现有设置页的导航和内容列：

1. 页面标题：`设置 · 环境完整性`
2. 页面说明：检查本机运行 Kiss Worker 所需的基础命令。
3. 检查列表：四个独立的检查行。
4. 操作区：一个“重新检查”按钮。

每一行至少包含：

- 工具名称；
- 工具版本号，例如 `node.js v24.0.1`；
- 状态徽标或状态文字；
- 仅在失效时显示的错误原因。

不新增总分、健康百分比、修复向导或工具配置表单。

### 状态模型

```ts
type EnvironmentCheckState =
  | { status: "checking" }
  | { status: "available"; version: string }
  | {
      status: "invalid";
      reasonCode: EnvironmentCheckFailureCode;
      version?: string;
    };
```

进入页面或重新检查时，四项进入 `checking`；响应成功后按结果转换为 `available` 或 `invalid`。网络请求失败时，不把四项伪装成失效，而是在列表上方显示通用加载/请求错误，并保留“重新检查”入口。

### 可访问性与国际化

- 检查列表使用语义化列表或等价的可访问结构。
- 重新检查按钮在执行期间有明确的 busy 状态和不可重复操作状态。
- 状态文字、标题、说明和错误类型使用中英文 i18n key；接口中的 `reasonCode` 不直接作为用户文案展示。
- 动态命令名和动态错误细节以纯文本渲染，不使用 `innerHTML`。
- 颜色不是唯一状态信息；“可用/失效”文字必须同时存在。

## Project Structure

预计改动位置：

```text
packages/protocol/src/index.ts
  → 环境检查响应 schema 和类型
server/src/application/environment-integrity-service.ts
  → 固定命令检查、版本解析、错误归一化
server/src/transport/http-server.ts
  → 注册 GET /api/environment/integrity
web/src/bridge/agent-contract.ts
  → 增加环境检查 client contract
web/src/client/network-client.ts
  → 调用环境检查接口
web/src/ui/features/settings/EnvironmentIntegrityPanel.tsx
  → 页面列表、状态和重新检查交互
web/src/ui/features/settings/SettingsView.tsx
  → 将 integrity 条目接入专用 panel
web/src/ui/features/settings/settings-data.ts
  → 移除 integrity 的演示型持久化控件
web/src/i18n/locales/zh-CN.json
web/src/i18n/locales/en-US.json
  → 页面、状态和错误文案
server/tests/environment-integrity-service.test.ts
web/tests/environment-integrity-panel.test.tsx
  → 服务和 UI 测试
```

不修改 SQLite schema，不新增生产依赖，不让 Qt 直接执行环境检测命令。

## Code Style

- 检查器使用固定的检查定义表，避免四份重复的子进程逻辑。
- 版本比较使用明确的解析函数，不使用字符串字典序比较。
- 服务层返回协议类型；UI 不解析命令输出、不读取 `process.env`、不访问文件系统。
- 失效原因由服务层生成稳定的错误分类，UI 只负责将错误分类本地化并展示。

示意：

```ts
const checks = [
  { id: "node", command: "node", args: ["--version"], minMajor: 24 },
  { id: "pi", command: "pi", args: ["--version"] },
  { id: "rg", command: "rg", args: ["--version"] },
  { id: "fd", command: "fd", args: ["--version"] },
] as const;
```

## Testing Strategy

### 服务测试

- Node.js 正常且版本为 24 或更高时返回 `available`。
- Node.js 版本低于 24、版本输出无法解析时返回 `invalid`。
- Pi、`rg`、`fd` 正常退出时返回 `available`。
- 命令不存在、非零退出、超时分别返回 `invalid` 和稳定原因代码。
- 检查请求不接受用户提供的命令名或参数。
- 响应顺序稳定，单项失败不影响其他项目的检查。

测试应注入子进程执行器或固定的执行边界，不依赖开发机当前是否安装这些工具。

### Web 测试

- 进入环境完整性页面后自动触发一次检查。
- 检查中显示临时状态，重新检查按钮不可重复提交。
- 四项结果正确显示“可用/失效”和成功检查得到的版本号。
- 不显示检查命令或可见的“检查完成”状态提示。
- 失效项显示错误原因，可用项不显示错误原因。
- 请求失败时显示通用错误并保留重新检查入口。
- 中英文文案存在，状态不依赖颜色，按钮和列表可键盘访问。

### 验证命令

```sh
npm test --workspace @kiss-worker/protocol
npm test --workspace @kiss-worker/server
npm test --workspace @kiss-worker/web
npm run build
npm run lint
npm run format:check
```

## Boundaries

- Always：检测逻辑由 Node Core 执行；命令和参数固定；每项有超时；错误原因不泄露堆栈或环境变量；结果通过共享 schema 校验；页面提供重新检查入口。
- Ask first：改变检查项；改变 Node.js 版本门槛；将检查结果持久化；增加自动修复；改变 Node/Qt/Web 的职责边界；增加生产依赖。
- Never：在 Web 中调用 `child_process`；在 Qt 中复制检测逻辑；经 shell 拼接执行命令；自动安装或修改 Node、Pi、`rg`、`fd`；把缺少工具伪装成可用。

## Success Criteria

1. 用户进入“环境完整性”页面时自动开始检查四项命令。
2. 检查完成后四项各自显示“可用”或“失效”。
3. Node.js 低于 24 时必定显示“失效”。
4. Pi、`rg`、`fd` 的版本命令成功退出时显示“可用”，不受具体版本号影响。
5. 命令不存在、超时、非零退出或 Node 版本不满足时，失效项根据稳定原因代码显示可读错误原因。
6. 用户点击“重新检查”可以获得新结果，期间不会重复发起无界请求。
7. 页面不安装软件、不修改环境、不保存检查结果，且不改变现有 SQLite 数据结构。
8. 服务、协议、UI 测试和现有设置页回归测试通过。

## Open Questions

- 无产品层面的未决问题。5 秒单项超时和 `GET /api/environment/integrity` 是实现层默认提案，实施前如需调整再修改本规格。
