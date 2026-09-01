# Spec: Kiss Worker Home UI

状态：Frontend prototype implemented
模块 ID：`home-ui`

## Objective

为 Kiss Worker 交付第一个可用的桌面端 Home UI。它面向个人软件开发者、研究者、工作者和学生，提供一条清晰的核心路径：

`选择本地项目/工作目录 → 输入首条任务 → 进入 Agent 工作区`

本阶段只打磨前端体验。Home 需要像 Codex App 一样有项目与任务组织能力，同时通过活力绿、温暖奶油色、圆润布局、趣味几何图形和俏皮动效降低使用门槛。

## Assumptions

1. 首个交付目标是桌面端 Home，不实现 Agent 工作区内部功能。
2. 第一版只支持本地文件夹，包括本地 Git 仓库；不支持远程克隆、云同步和团队共享。
3. Home 前端先通过内存数据和可替换的 bridge adapter 工作；默认使用浏览器本地目录选择控件，Qt 宿主可注入原生 `FolderPicker`；Web UI 不直接访问文件系统。
4. 首个视觉交付聚焦浅色主题；深色主题不属于本阶段。
5. 导航文案暂使用产品已确定的名称：New chat、Scheduled、combo、Settings、Pin、Projects、Recents。

## Scope

### In scope

- 桌面应用 Shell：左侧导航栏和右侧 Home 主内容区。
- 左侧栏默认展开，可收起为仅图标模式。
- 左侧栏同时展示页面入口、置顶内容分组、项目列表和最近任务列表。
- Home 欢迎区、文件夹选择器、任务输入框、提交按钮和快捷任务入口。
- 选择本地文件夹后的状态反馈。
- 首条任务提交后的最小路由/占位工作区。
- 从首条消息生成任务名称，并将新任务加入 Recents 的前端演示状态。
- 空状态、悬停、聚焦、禁用、提交中和成功反馈。

### Out of scope

- Agent 工作区内部页面和对话能力。
- Codex、CLIProxyAPI 的真实启动、OAuth、API 调用和后端服务。
- 远程仓库、云端同步、账号、团队协作和权限系统。
- 修改电脑上已有的 Codex 或 CLIProxyAPI 配置。
- 复杂主题插画、吉祥物主导设计、移动端专属布局和深色主题。

## User Flow

1. 用户打开应用，看到展开的左侧栏和右侧 Home。
2. 用户在 Home 主区域选择本地项目/工作目录。
3. 选择成功后，目录名称显示在任务输入框上方或输入框头部。
4. 用户输入首条任务；未选择目录或输入为空时，提交按钮不可用。
5. 用户提交任务后，前端生成一个临时任务记录，任务名称取首条消息的简短文本。
6. 应用跳转到 Agent 工作区占位页；该页面只验证路由成功，不实现内部功能。
7. 新任务出现在 Recents；用户可以在左侧栏看到它。

## UI Layout

### Application Shell

- 左侧导航栏默认展开，建议宽度 token 为 `260px`；收起后建议为 `64px`。
- 右侧主内容区占据剩余空间，不因侧栏展开而出现横向滚动。
- 侧栏收起/展开使用短促的弹性过渡，并保留清晰的键盘焦点。
- 侧栏内容包含：
  - 核心入口：New chat、Scheduled、Capabilities、Statistics、Settings。
  - Pin：置顶内容分组，展示置顶项目或任务。
  - Projects：本地项目列表。
  - Recents：最近创建或访问的任务列表。
- Scheduled、Capabilities、Statistics、Settings 等入口只需要可点击和可跳转；内部页面先使用占位页。
- 列表无数据时显示轻量空状态，不使用大面积插画。

### Home Main Content

- 右侧 Home 在剩余空间中采用垂直居中、内容限宽布局。
- 主内容建议最大宽度 token 为 `820px`，在较小桌面窗口中保持左右安全边距。
- 信息层级：欢迎语 → 文件夹选择/当前目录 → 任务输入框 → 快捷任务入口。
- 任务输入框是 Home 的主要视觉焦点，拥有明显但不过度的活力绿交互状态。
- 快捷任务入口为低权重的圆角胶囊按钮，只负责将示例文本填入输入框；不直接执行真实任务。
- Home 不展示复杂统计、模型控制台、日志面板或后端状态卡片。

## Visual Direction

- 基础底色：温暖奶油色/浅米色。
- 品牌主色：一个鲜明的活力绿；具体色值在视觉实现前单独确定，不能直接复制多邻国标准绿。
- 辅助色：少量蓝、黄、橙或粉，用于状态、快捷任务和局部几何装饰。
- 组件：大圆角、胶囊形按钮、宽松留白、柔和层级，不使用尖锐卡片和密集边框。
- 图形：无描边的纯色几何色块，以圆形、圆角、胶囊和柔软不规则形为主。
- 文字：圆润亲切但清晰易读；目录、路径、模型名称和代码使用更中性的清晰字体表现。
- 动效：按钮轻微回弹、卡片短暂滑入、任务创建成功时短暂庆祝；动效短、快、可预期，并尊重 `prefers-reduced-motion`。
- Kurzgesagt 只作为几何构图、色块和空状态图形的参考，不引入大幅叙事插画或厚重黑色描边。

## Tech Stack

- QtDeclarative/Qt Quick：仅作为跨平台桌面宿主和原生能力 bridge 层。
- Solid.js + TypeScript：承载全部界面、状态和交互。
- 建议使用 Vite 作为 Web UI 构建工具；具体版本在初始化工程时锁定。
- Web UI 通过类型化接口调用文件夹选择和后续路由能力，不直接读取宿主文件系统。
- 本阶段不引入全局状态管理库；Home 所需状态使用 Solid.js 原生响应式能力和局部模块管理。

## Commands

以下命令是当前工程的约定：

```sh
npm --prefix web install
npm --prefix web run dev
npm --prefix web run build
npm --prefix web run lint
npm --prefix web run format:check
npm --prefix web test
npm --prefix web run test:e2e
cmake --build build --config Debug
```

## Project Structure

```text
web/
  src/
    ui/                # Solid.js UI
      app/             # 应用入口、路由和全局布局
      components/      # 可复用的基础 UI 组件
      features/
        home/          # Home 页面、任务创建和 Home 状态
        shell/         # 左侧栏、项目/任务列表和占位路由
      styles/          # 设计 token、全局样式和动效
    bridge/            # Web UI 与 Qt 宿主之间的类型化边界
  tests/
    unit/              # 状态和纯函数测试
    components/        # Solid.js 组件测试
    e2e/               # Home 核心流程测试
  scripts/             # Web 开发和浏览器测试脚本
qt/                    # QtDeclarative 宿主、窗口和原生 bridge
pi/                    # Pi coding agent runtime
docs/                  # 后续设计决策和用户文档
```

## Code Style

组件以功能命名，状态尽量靠近使用它的 feature；跨 UI/Qt 的能力必须通过明确的 interface 传递。示例：

```tsx
type FolderPicker = {
  pick(): Promise<string | null>;
};

export function FolderSelector(props: { picker: FolderPicker }) {
  const [folder, setFolder] = createSignal<string | null>(null);

  const chooseFolder = async () => {
    setFolder(await props.picker.pick());
  };

  return (
    <button
      type="button"
      onClick={chooseFolder}
      aria-label="Open project folder"
    >
      {folder() ?? "Open project folder"}
    </button>
  );
}
```

约定：

- TypeScript 开启严格模式；组件、类型和函数使用明确名称。
- Solid.js signal 只用于真正会变化的状态，静态内容保持普通常量。
- 样式优先使用集中定义的 design tokens，不在组件内散落颜色和圆角值。
- 不在 Web UI 中使用 Node.js 文件系统 API、shell 命令或宿主环境全局变量。
- 事件处理器需要支持键盘操作和可见焦点；图标按钮必须有可访问名称。
- 格式化、Lint 和测试命令纳入每次变更的验证流程。

## Testing Strategy

- Unit：测试任务名称生成、提交条件、目录选择状态和列表分组逻辑。
- Component：测试侧栏展开/收起、导航入口、Home 输入框、快捷任务填充、禁用/聚焦/成功状态。
- E2E：使用 `agent-browser` CLI 和 mock bridge 验证“选择文件夹 → 输入任务 → 提交 → 进入工作区占位页 → Recents 出现新任务”。
- Accessibility：验证主要操作可用键盘完成，控件有可访问名称，颜色达到可读对比度，减少动效设置生效。
- Visual review：至少检查 1280×800 和 1024×640 两种桌面尺寸；确认侧栏和 Home 主流程没有重叠、裁切或横向滚动。
- 质量门槛：核心用户流程必须有 E2E 覆盖；纯函数和状态模块目标覆盖率不低于 80%。

## Boundaries

- Always：保持 KISS；使用设计 token；通过 bridge 访问原生能力；保护键盘可用性和减少动效偏好；变更前运行相关测试。
- Ask first：新增生产依赖；引入全局状态管理；修改 Qt/Web bridge 协议；增加持久化、远程网络、认证或后端；改变已确认的品牌色和布局方向；修改 CI 配置。
- Never：读取或覆盖电脑上已有的 Codex/CLIProxyAPI 配置；在前端存放 OAuth/API secret；从 Web UI 直接启动未受控程序；把未实现的页面伪装成已完成能力；未经用户明确授权执行 commit 或 push。

## Success Criteria

1. Home 在桌面窗口中显示展开的左侧栏和右侧主内容区，侧栏可切换为仅图标模式。
2. 左侧栏包含 New chat、Scheduled、Capabilities、Statistics、Settings、Pin、Projects、Recents；Pin 显示为置顶内容分组。
3. Home 主区域在右侧空间内保持垂直居中和内容限宽，视觉焦点是任务输入框。
4. 用户可以选择一个本地文件夹；选择结果在 Home 中可见，且 Web UI 不直接访问文件系统。
5. 未选择文件夹或输入为空时，提交任务不可用；两者满足后可以提交。
6. 提交后生成临时任务名称，进入 Agent 工作区占位页，并在 Recents 显示该任务。
7. 视觉实现符合活力绿、奶油色、圆润组件、无描边几何色块和弹性短动效方向。
8. 关键流程可用键盘完成，减少动效偏好生效，且在 1280×800 与 1024×640 下无布局破坏。
9. 本阶段没有真实后端调用，不读取、不修改电脑已有的 Codex 或 CLIProxyAPI 配置。

## Open Questions

- 欢迎语和快捷任务文案是否首版使用中文，导航是否保持英文？
- 活力绿的具体色值及辅助色的数量、用途如何最终确定？
- Qt 宿主使用的具体 Qt 版本、构建方式和文件夹选择 bridge 协议是什么？
- Agent 工作区占位页的最小路由名称和返回 Home 的方式是什么？
