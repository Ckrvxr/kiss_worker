# ADR-003：Web 与原生菜单共用的轻量 i18n

## Status

Accepted

## Date

2026-08-28

## Context

Kiss Worker 当前的用户界面基本是 SolidJS Web UI；未来可能增加 macOS 菜单和托盘入口。语言切换需要全局生效、无需重启，并且用户偏好要与应用生命周期一致。当前文案规模不大，不需要引入完整翻译平台或额外运行时依赖。

## Decision

Web 使用项目内的轻量 i18n 模块：

- `web/src/i18n/locales/*.json` 保存简体中文和英文目录，key 使用稳定的功能域前缀。
- `I18nProvider` 使用 Solid 的 context 提供全局 store；store 用 signal 保存语言偏好和当前 locale。
- 默认偏好为跟随系统；支持 `zh-CN`、`en-US`，未知系统语言回退英文。
- 显式语言偏好写入 `localStorage` 的 `kiss-worker.locale`；在 Node/Qt 模式下，设置页同时将 `language` 保存到 Node Core 的 SQLite 设置表，后者是跨重启的应用权威值。切换时更新 `document.documentElement.lang`，所有使用 `t()` 的文案立即重绘。
- 动态供应商名、模型 ID、别称、用户输入和 Pi 返回内容不翻译。
- 原生菜单和托盘未来直接读取同一份 JSON catalog，通过一个很薄的 Qt/Swift 适配层调用相同 key；本阶段不在 Qt 侧重复实现 Web store。

不引入 i18next 或 Solid i18n 运行时：当前只有两个 locale 和有限文案，项目内模块足够覆盖回退、插值、持久化及测试，减少依赖和跨层状态同步。

## Consequences

- 语言切换是应用级状态，当前页面和后续页面无需刷新或重启即可更新。
- 翻译 key、目录结构和原生适配层边界明确；未来增加语言只需新增 catalog 并扩展 locale 类型。
- 文案迁移需要避免在组件中继续写静态用户可见文本；动态/外部内容仍保留原文。
- 原生菜单和托盘尚未实现，接入时应复用 catalog，不应复制一套翻译文本。

## References

- [Solid `createSignal`](https://v2.solidjs.com/reference/solid-js/reactivity/create-signal)
- [Solid `createContext`](https://v2.solidjs.com/reference/solid-js/components-context/create-context)
- [i18next runtime API reference](https://github.com/i18next/i18next/blob/master/_autodocs/api-reference/i18n-instance.md)
- [Solid Primitives i18n](https://github.com/solidjs-community/solid-primitives/blob/main/packages/i18n/README.md)
