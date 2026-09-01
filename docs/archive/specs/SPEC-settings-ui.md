# Spec: Kiss Worker Settings UI

状态：已确认并实现；设置页首版与模型接入管理页重设计、模型列表双模式排序均已落地
模块 ID：`settings-ui`
本次修订：2026-08-30，冻结模型接入的单列折叠卡片、添加入口、供应商排序规则、自定义配置入口与模型列表双模式排序，并移除独立的模型列表同步维护。

## Objective

为 Kiss Worker 增加一个设置页面。用户可以从侧栏进入设置，在分组导航中查看用户界面 USER INTERFACE、模型 MODEL、能力 Power 和环境 ENVIRONMENT 相关条目，并通过搜索快速定位条目。非动作控件修改后立即保存到应用专用 UI 配置，并在应用重启后恢复；技能管理条目读取已安装技能并即时作用于 Pi 会话，其他动作按钮仍只提供演示反馈。

## Model Access Redesign Assumptions and Decisions

本次变更只重做“模型接入”条目的信息架构、交互和跨层排序契约；设置页外壳、其他设置分组以及现有 Pi 凭据、目录刷新和自定义供应商接入语义保持不变。

1. 页面服务于日常供应商管理和模型启停，而不是一次性展示所有 Pi 内置供应商。
2. 未添加的内置供应商只在“添加供应商”流程中作为可选类型出现，不在初始列表中渲染完整详情。
3. 供应商卡片的列表顺序是用户可见的优先级：它同时决定默认供应商/模型选择的排序。同一供应商内部的模型列表新增手动排序和自动排序两种独立顺序；默认沿用当前运行时顺序初始化手动列表。
4. 供应商排序由应用专用 Pi 配置中的模型接入状态持久化。沿用当前状态版本；没有历史排序时按当前目录顺序补齐，不新增独立迁移流程。
5. 模型列表为每个供应商维护一份手动顺序和一份自动顺序；切换排序模式只切换当前展示顺序，不覆盖另一份顺序。
6. API Key 和 OAuth secret 继续由 Pi credential store 管理，不进入目录响应、UI 配置或日志；认证方式由用户在“编辑配置”中先选择，再点击对应操作；API Key 只有在用户主动点击“显示 API Key”后才短暂进入当前编辑对话框状态。
7. 模型目录由 Pi runtime 负责更新；模型接入页面不提供额外的“获取模型列表”按钮、同步确认或应用层目录覆盖操作。

## Capability Map

| Module id                 | Responsibility                                      | Depends on       |
| ------------------------- | --------------------------------------------------- | ---------------- |
| `settings-shell`          | `/settings/:entry` 路由、侧栏入口、设置页布局和搜索 | —                |
| `settings-ui-preferences` | 用户界面 USER INTERFACE 分组及持久化控件            | `settings-shell` |
| `settings-model`          | 模型接入、反向代理分组及持久化状态                  | `settings-shell` |
| `settings-power`          | 上下文管理、连招、工具、技能、命令、分析分组        | `settings-shell` |
| `settings-environment`    | 存储、环境完整性、迁移与修复、调试、反馈和帮助入口  | `settings-shell` |

构建顺序：`settings-shell` → 四个内容模块。四个内容模块在 shell 完成后可以并行开发。

## Scope

### In scope

- 新增 `/settings` 和 `/settings/:entry` 路由，并支持侧栏 Settings 入口、浏览器前进/后退和 New chat 返回 Home。
- 设置页采用左侧分组/条目导航、右侧内容面板的单页布局；其中模型接入内容面板内部采用单列纵向布局，不使用供应商列表 + 详情的双栏布局。
- 四个分组默认全部展开且不可折叠；选中条目同步到 URL，默认条目为用户界面 USER INTERFACE → 常规。
- 提供搜索框，按条目名称和分组名称过滤导航；无结果时显示明确的空状态。
- 展示用户界面 USER INTERFACE、模型 MODEL、能力 Power、环境 ENVIRONMENT 四组设置内容。
- 非动作控件具备可见状态反馈，并保存到应用专用 UI 配置。
- 模型接入默认只显示已添加供应商；没有供应商时“添加供应商”是列表第一项，已有供应商时它是列表底部的最后一项。
- 点击“添加供应商”后，在当前入口位置展开供应商类型选择；一次只选择一个类型，选择后在该位置生成并展开新的供应商卡片，同时将添加入口保持在列表底部。
- 已有供应商以可独立折叠/展开的卡片纵向堆叠；进入页面时所有已有卡片默认折叠，新添加的卡片默认展开以便立即配置。
- 折叠卡片显示供应商名称、连接状态、启用模型数/可用模型数和供应商启用/禁用控制；展开后显示认证操作、删除已添加供应商操作和模型列表；所有支持 OAuth 或 API Key 的供应商统一提供“编辑配置”，自定义供应商同时维护连接配置。
- 模型列表中的每个模型可独立启用或禁用，也可通过确认后删除；供应商禁用时不删除供应商或模型，只从可用模型中排除。
- 模型列表标题区域只显示“模型列表”和搜索/排序控件，不再显示“已知模型数量 · 默认只显示已启用模型”的辅助说明。
- 展开供应商的模型列表提供“手动排序”和“自动排序”选择；手动排序显示模型拖动手柄并即时调整顺序，自动排序按模型名称的字母/数字自然顺序排列。
- 手动顺序与自动顺序独立维护，切换排序模式不覆盖另一份顺序且不弹出覆盖确认；新增模型追加到手动列表末尾并触发自动列表重新排序，删除模型同步从两份列表删除且不会被 Pi 刷新重新加入。
- 供应商卡片支持通过前置拖动手柄排序；拖动过程中列表即时重排，并以明确的插入线标出当前落点，松手后持久化并同步影响模型选择器的默认优先级。拖动手柄支持键盘方向键作为无鼠标时的等价操作，不额外显示上移/下移按钮。
- 不提供供应商搜索；供应商列表按已保存的优先级完整展示，模型搜索仍只影响对应展开卡片，不改变持久化顺序和默认优先级。
- 提供“有任何问题？试试直接问 AI？”的引导入口；首版只做视觉和点击反馈。
- 沿用现有 design tokens、图标、字体、圆角和动效约定。

### Out of scope

- 不接入 Keychain，不新增或重写底层模型发现、OAuth 和 API 校验流程；不实现反向代理连接测试。模型接入页面继续使用现有 Pi runtime/bridge 能力。
- 不实现真实插件/MCP/命令加载；技能管理的范围仅限早期 [skill-management 能力图](../capability-maps/CAPABILITY-MAP-skill-management.md) 规定的两组已安装技能，不包含安装、删除、编辑或市场能力。
- 不引入路由库、全局状态管理或新的生产依赖。

## Information Architecture

- 用户界面 USER INTERFACE：常规/语言、行为、外观（详情页内含主页、侧栏、对话页内容分区）、托盘；主页、侧栏、对话页不作为子导航。
- 模型 MODEL：模型接入、反向代理。
- 能力 Power：上下文管理、连招（页面内展示 Browser Use、Computer Use、Web search、Paper search、AST-Grep 五个内置预设）、工具、技能、命令、分析；五个预设不作为子导航。
- 环境 ENVIRONMENT：存储、环境完整性、迁移与修复、调试、反馈。

首版对“语言”和连招预设不定义额外业务动作；控件值会持久化，仍不暗示未实现的外部功能已经接通。

### Model Access Vertical Layout

模型接入条目使用一个内容宽度受限的单列流。页面层级固定为：页面标题/说明 → 供应商卡片列表 → 添加供应商入口；供应商日常管理详情存在于对应卡片展开区域；支持 OAuth 或 API Key 的供应商统一通过“编辑配置”对话框维护认证方式，自定义供应商同时维护连接配置。

#### Provider List

- 列表只包含已添加的内置供应商和自定义供应商。
- 空状态中，添加入口是第一项，并说明需要先添加供应商才能管理模型。
- 非空状态中，供应商卡片按照持久化顺序排列，添加入口始终位于最后。
- 添加入口被点击后原地展开供应商类型选择；取消选择不改变现有列表和排序。
- 选择内置类型后激活该供应商并刷新目录；选择自定义类型后进入自定义配置表单。创建成功后，新卡片插入添加入口原来的位置并默认展开。
- 每张卡片的标题区是独立的折叠控制，必须有明确的展开状态和焦点状态；点击启用/禁用、排序或卡片内按钮不能误触发折叠。
- 卡片只能从前置拖动手柄开始鼠标拖动排序；拖动经过卡片上下半区时立即移动卡片，并显示插入线，添加入口也可作为列表末尾落点。排序提交的是所有已添加供应商的完整顺序，成功后列表、后续目录响应和模型选择器都使用新顺序；保存失败恢复拖动前顺序。

#### Collapsed Provider Card

折叠卡片只保留日常决策需要的摘要，不展示 URL、API 格式、API Key 输入框或完整模型列表。摘要至少包括：

- 供应商名称或用户别称；
- 连接状态：已连接、未配置、连接错误或已禁用；
- 启用模型数量 / 可用模型数量；
- 供应商启用/禁用开关；
- 可识别的展开入口和排序拖动提示。

#### Expanded Provider Card

展开区域按以下顺序组织内容：

1. 供应商状态和高频操作：OAuth 供应商可移除凭据；所有已添加供应商均提供“删除供应商”；支持 OAuth 或 API Key 的供应商提供“编辑配置”。删除内置供应商只移除当前添加状态，内置预设仍可从添加入口重新添加。
2. 模型管理：仅显示“模型列表”标题，提供搜索模型、手动/自动排序、启用/禁用模型、模型能力摘要、编辑/删除模型和手动添加模型。
3. 供应商认证统一使用“编辑配置”对话框：OAuth-only 只显示 OAuth 操作，API-only 只显示 API Key 控件，OAuth+API 同时显示两种方式且 OAuth 在前并默认选中；用户先选择方式，再点击 OAuth 登录或 API Key 的保存操作，选择本身不触发登录、不保存空 Key；切换选择不会清除另一种方式的已有凭据。自定义供应商同时维护 API 格式、基础地址、模型列表地址和认证方式；已配置的 API Key 默认以与真实 Key 等长的 `*` 掩码显示，长度读取不返回 Key，点击显示后才按需读取真实 Key，点击隐藏恢复掩码，点击“保存”后才写入 Pi 凭据。真实 Key 不写入目录响应、UI 配置、日志或命令收据。
4. Pi 目录刷新或配置保存失败时，在对应卡片内显示可读反馈，并保留用户已经配置的内容。

模型列表默认使用手动排序模式，并按照当前供应商的运行时模型顺序初始化手动列表；用户可以切换到自动排序模式，按模型名称的字母/数字自然顺序展示。模型搜索只过滤当前展示列表，不改变两份持久化顺序。手动启停操作只改变模型状态，不删除模型记录；供应商或模型禁用后，它们从 `availableModels` 排除，但仍可在管理页恢复。模型目录内容遵循 Pi runtime 的刷新结果。
内置供应商的模型列表刷新遵循 Pi runtime 的模型目录；自定义供应商先读取其 `/models` 返回的模型 ID，再用 OpenRouter 公共模型目录补全上下文、最大输出、输入模态和推理参数。补全结果仅供参考：上下文默认封顶为 262144，OpenRouter 返回更小值时采用更小值；OpenRouter 不可用或无法匹配时使用上下文 262144、最大输出 65536、默认思考等级 `max`，并仍保留供应商目录。

### Provider Order Contract

排序是模型接入的业务状态，不是仅供 UI 使用的临时状态。

- 持久化状态增加已添加供应商的有序 ID 列表，例如 `providerOrder: string[]`；列表中的每个 ID 必须对应一个已添加供应商，不能重复或遗漏。
- 增加类型化 bridge 能力 `setProviderOrder(providerIds: string[])`，并映射为 `model.provider.set_order` 命令。服务端在边界校验完整列表、未知 ID、重复 ID 和空 ID；校验失败时不写入部分结果。
- `AgentProvider` 增加 `availableModelCount`：它统计当前目录中未标记为不可用的模型；`enabledModelCount` 只统计同时启用且可用的模型，`modelCount` 保留为管理记录总数。
- 成功响应返回完整 `AgentModelCatalog`：`providers` 按新顺序返回，`availableModels` 先按供应商顺序分组，再保持每个供应商内部的运行时模型顺序。
- 应用在没有当前选中模型，或当前模型不再可用时，选择 `availableModels[0]` 作为默认模型；因此排在前面的可用供应商拥有更高默认优先级。
- `ModelPicker` 不自行重新排序或按名称排序，必须尊重目录提供的顺序。
- 排序失败时恢复拖动前的顺序并显示错误反馈；排序成功时不刷新无关供应商的远端目录。

### Model Order Contract

模型排序是每个供应商范围内的模型接入状态，不是仅供 UI 使用的临时状态；它只影响对应供应商展开卡片中的模型管理列表，不改变供应商优先级或默认模型选择规则。

- 持久化状态为每个供应商保存当前模式和两份完整模型 ID 列表，例如 `modelOrderByProvider: Record<string, { mode: "manual" | "automatic"; manual: string[]; automatic: string[] }>`。
- 手动排序拖动成功后只更新 `manual` 列表；自动排序根据当前模型名称重新生成 `automatic` 列表，切换模式只更新 `mode` 和展示列表，不覆盖另一份列表，也不弹出覆盖确认。
- 没有历史模型顺序时，`manual` 按当前运行时目录顺序初始化，`automatic` 按模型名称的字母/数字自然顺序初始化；沿用当前状态版本，不新增独立迁移流程。
- 新增模型追加到 `manual` 列表末尾，并将其纳入重新生成的 `automatic` 列表；移除模型必须从两份列表中同步删除。未知、重复 ID 在读取和写入边界规范化，不允许影响其他模型。
- 模型拖动经过模型行上下区域时即时重排并显示插入线；自动排序模式不显示可操作拖动手柄。手动排序支持键盘方向键完成等价移动。
- 模型搜索只在当前模式的展示列表上做过滤，清空搜索恢复当前模式的完整顺序；保存失败恢复拖动前的手动顺序并显示错误反馈。

## Tech Stack and Project Structure

- Solid.js + TypeScript + Vite，沿用 `web/src/ui/app`、`web/src/ui/features`、`web/src/ui/components` 和 `web/tests`。
- 路由继续由 `web/src/ui/app/app-router.ts` 的轻量 History API 管理。
- 设置数据使用纯 TypeScript 常量和明确类型；页面交互状态使用局部 Solid signal。
- 模型接入 UI 继续由 `ModelAccessPanel.tsx` 负责；供应商卡片、折叠状态、供应商/模型拖动排序和添加入口状态保持在该 feature 内，不引入全局状态管理。
- 供应商和模型排序通过现有 Node Core → protocol → Web bridge 链路持久化；不由 Web UI 直接读写 `kiss-model-access.json`。
- 建议目录：

```text
web/src/ui/features/settings/
  SettingsView.tsx
  ModelAccessPanel.tsx
  ProviderCard.tsx
  ProviderPresetDialog.tsx
  ProviderConfigDialog.tsx
  ModelConfigDialog.tsx
  settings-data.ts
  settings-state.ts
web/src/bridge/
  agent-contract.ts
web/src/client/
  network-client.ts
packages/protocol/src/
  index.ts
server/src/pi/
  model-controller.ts
server/src/application/
  command-service.ts
web/src/ui/components/
  ModelPicker.tsx
web/tests/
  settings-state.test.ts
  settings-view.test.tsx
  model-access-panel.test.tsx
```

## Code Style

设置导航应保持数据驱动，避免为每个条目复制一套结构：

```ts
type SettingsEntry = {
  id: string;
  label: string;
  group: "ui" | "model" | "power" | "environment";
  defaultValue?: string | boolean;
};
```

模型接入的排序契约使用完整顺序，避免让调用方猜测局部移动语义：

```ts
type ProviderOrderChange = {
  providerIds: string[];
};

type ModelAccessBridge = {
  setProviderOrder(providerIds: string[]): Promise<AgentModelCatalog>;
  setModelOrder(input: {
    providerId: string;
    mode: "manual" | "automatic";
    manual: string[];
    automatic: string[];
  }): Promise<AgentModelCatalog>;
};
```

组件保持单一职责；供应商卡片只负责摘要、折叠和卡片级操作，模型列表只负责模型搜索与启停，添加流程只负责类型选择和创建。共享的状态徽标、折叠按钮、开关、列表空状态和错误反馈优先组合复用；所有可点击元素使用原生 `button` 或 `link`，并提供可访问名称。

## Commands

```sh
npm --prefix web test
npm --prefix web run build
npm --prefix web run lint
npm --prefix web run format:check
npm --prefix web run test:e2e
npm --prefix packages/protocol test
npm --prefix server test -- command-service.test.ts pi-model-switching.test.ts
npm --prefix server run build
```

## Testing Strategy

- 单元测试：设置数据分组、搜索过滤、默认选中项、值校验和持久化恢复。
- 模型接入单元测试：供应商顺序规范化、完整顺序校验、模型双列表规范化、自动名称排序、`availableModelCount`/`enabledModelCount` 计算、`providers`/`availableModels` 的优先级排序，以及没有当前模型时按首个可用模型回退。
- 模型接入组件测试：空状态下添加入口位置、非空状态下添加入口位于底部、内联类型选择、添加后卡片展开、已有卡片默认折叠、卡片独立展开/折叠、供应商/模型启停、模型排序模式切换和手动拖动即时反馈。
- 协议/服务测试：`model.provider.set_order` 拒绝未知、重复、遗漏和空 ID；成功后持久化顺序、广播完整目录，并确认不会刷新无关供应商。
- 组件测试：路由进入、分组/条目切换、搜索命中/无结果、其他控件状态反馈、帮助入口反馈。
- 回归测试：Home、Conversation、Sidebar 既有测试保持通过；Settings active 状态不影响会话切换。
- 浏览器验证：检查无 console error；验证键盘导航、折叠、供应商类型选择、模型启停、供应商排序和模型双模式排序；在 `1280×800` 和 `1000×800` 下确认单列内容无横向溢出，软件显示区域最小宽度为 1000px，本阶段不做更窄屏幕适配。

## Boundaries

- Always：沿用现有 design tokens；控件有明确标签和焦点样式；供应商/模型排序和启停状态成功后持久化；提供 loading/error/empty 等必要状态的合理占位；先写失败测试再实现行为；模型选择器尊重目录顺序。
- Ask first：增加生产依赖、引入全局状态、修改 Qt 协议、改变默认模型优先级规则或改变 Pi 凭据存储边界。
- Never：读取或写入系统 Pi/Codex 配置；在 Web 或 UI 设置文件中保存 API/OAuth secret；把尚未实现的动作描述成已生效的真实功能；commit 或 push。

## Success Criteria

1. 侧栏 Settings 可以进入 `/settings/general`，直接打开 `/settings` 或 `/settings/:entry` 也能渲染设置页。
2. 设置页展示四个分组及 `todo.md` 中列出的全部条目，当前条目有清晰选中状态。
3. 搜索可以按分组/条目文本过滤，搜索无结果时有可访问的空状态，清空搜索可恢复完整列表。
4. 用户界面 USER INTERFACE、模型 MODEL、能力 Power、环境 ENVIRONMENT 的非动作控件均能产生页面内可见反馈，并在重启后恢复；API/OAuth secret 不进入设置文件。
5. 帮助引导入口可操作且有明确反馈，不声称已经连接真实 AI。
6. 模型接入始终使用单列布局；初始只显示已添加供应商，添加入口在空列表中位于第一项、非空列表中位于底部。
7. 已有供应商进入页面时全部折叠；添加供应商时可在当前位置选择一个类型，成功后新卡片默认展开并保留底部添加入口。
8. 折叠卡片显示供应商名称、连接状态、启用模型数/可用模型数和启用/禁用控制；展开后可以通过“编辑配置”按供应商能力选择并操作 OAuth 或 API Key，也可以删除已添加供应商、管理模型和错误状态；删除内置供应商后仍可重新添加对应预设。
9. 用户可以独立启停供应商和模型；禁用只改变可用性，不删除配置或模型记录。
10. 用户可以拖动供应商改变顺序；顺序持久化并决定 `providers`、`availableModels`、默认模型选择的优先级，刷新或重启后仍保持。
11. 展开供应商的模型列表显示“模型列表”标题及搜索/排序控件；自定义供应商额外提供刷新控件和 OpenRouter 参数仅供参考的提示，不显示已知模型数量和默认过滤规则的辅助说明。
12. 用户可以在每个展开的供应商卡片中切换手动/自动模型排序；自动模式按模型名称的字母/数字自然顺序展示，手动模式支持拖动和键盘移动。
13. 手动和自动模型顺序独立持久化，切换模式不互相覆盖且不弹出覆盖确认；新增模型追加到手动列表末尾并进入重新生成的自动列表，删除模型从两份列表同步删除且 Pi 刷新不会恢复。
14. 模型目录刷新遵循 Pi runtime 的结果；自定义供应商详情提供刷新入口和参数仅供参考提示，应用不把自定义供应商凭据转发给 OpenRouter；关键路径可键盘完成，软件显示区域最小宽度为 1000px；现有前端测试、协议测试、服务测试、构建、lint、格式检查通过。

## Open Questions

- 无功能性未决项。具体卡片间距、拖动视觉反馈和断点内的尺寸在实施计划中确定，但不能改变上述单列、折叠、添加入口和排序优先级契约。
