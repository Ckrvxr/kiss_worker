import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/Icon";
import {
  defaultSettingsEntryId,
  filterSettingsGroups,
  findSettingsEntry,
  settingsGroups,
  type SettingsControl,
  type SettingsEntry,
  type SettingsGroup,
  type SettingsPreset,
  type SettingsSection,
} from "./settings-data";
import {
  createMockSettingsValues,
  formatMockValue,
  type MockSettingsValue,
} from "./settings-state";
import { SettingsSelect } from "./SettingsSelect";
import { ModelAccessPanel } from "./ModelAccessPanel";
import type {
  AgentBridge,
  AgentModelCatalog,
} from "../../../bridge/agent-contract";

export type SettingsViewProps = {
  entryId: string;
  onEntrySelect: (entryId: string) => void;
  agentBridge?: AgentBridge;
  onModelCatalogChange?: (catalog: AgentModelCatalog) => void;
};

function SettingsNavEntry(props: {
  entry: SettingsEntry;
  activeEntryId: string;
  onSelect: (entryId: string) => void;
  nested?: boolean;
}) {
  return (
    <>
      <button
        aria-current={
          props.activeEntryId === props.entry.id ? "page" : undefined
        }
        class={`settings-nav-entry ${props.nested ? "settings-nav-entry--nested" : ""}`}
        type="button"
        onClick={() => props.onSelect(props.entry.id)}
      >
        <span>{props.entry.label}</span>
        <Show when={props.activeEntryId === props.entry.id}>
          <Icon name="chevron-right" size={15} />
        </Show>
      </button>
      <Show when={props.entry.children?.length}>
        <div class="settings-nav-entry__children">
          <For each={props.entry.children}>
            {(entry) => (
              <SettingsNavEntry
                activeEntryId={props.activeEntryId}
                entry={entry}
                nested
                onSelect={props.onSelect}
              />
            )}
          </For>
        </div>
      </Show>
    </>
  );
}

function SettingsGroupNavigation(props: {
  group: SettingsGroup;
  activeEntryId: string;
  onSelect: (entryId: string) => void;
}) {
  return (
    <section aria-label={props.group.label} class="settings-nav-group">
      <h2>{props.group.label}</h2>
      <div class="settings-nav-group__entries">
        <For each={props.group.entries}>
          {(entry) => (
            <SettingsNavEntry
              activeEntryId={props.activeEntryId}
              entry={entry}
              onSelect={props.onSelect}
            />
          )}
        </For>
      </div>
    </section>
  );
}

function SettingsControlRow(props: {
  control: SettingsControl;
  value: MockSettingsValue;
  onChange: (value: MockSettingsValue) => void;
  onAction: () => void;
}) {
  return (
    <div class="settings-control-row">
      <div class="settings-control-row__copy">
        <strong>{props.control.label}</strong>
        <span>{props.control.description}</span>
      </div>
      <div class="settings-control-row__control">
        <Show when={props.control.kind === "toggle"}>
          <label class="settings-toggle">
            <span class="sr-only">{props.control.label}</span>
            <input
              aria-label={props.control.label}
              checked={props.value === true}
              type="checkbox"
              onChange={(event) => props.onChange(event.currentTarget.checked)}
            />
            <span aria-hidden="true" class="settings-toggle__track" />
          </label>
        </Show>
        <Show when={props.control.kind === "select"}>
          <SettingsSelect
            control={props.control}
            value={props.value}
            onChange={props.onChange}
          />
        </Show>
        <Show when={props.control.kind === "text"}>
          <label>
            <span class="sr-only">{props.control.label}</span>
            <input
              aria-label={props.control.label}
              autocomplete="off"
              placeholder="仅演示，不会保存"
              type="text"
              value={String(props.value)}
              onInput={(event) => props.onChange(event.currentTarget.value)}
            />
          </label>
        </Show>
        <Show when={props.control.kind === "action"}>
          <button
            class="settings-action"
            type="button"
            onClick={props.onAction}
          >
            {props.control.actionLabel ?? "查看演示"}
          </button>
        </Show>
      </div>
    </div>
  );
}

function SettingsPresetRow(props: {
  preset: SettingsPreset;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <div class="settings-control-row settings-preset-row">
      <div class="settings-control-row__copy">
        <strong>{props.preset.label}</strong>
        <span>{props.preset.description}</span>
      </div>
      <div class="settings-control-row__control">
        <label class="settings-toggle">
          <span class="sr-only">启用 {props.preset.label}</span>
          <input
            aria-label={`启用 ${props.preset.label}`}
            checked={props.enabled}
            type="checkbox"
            onChange={(event) => props.onChange(event.currentTarget.checked)}
          />
          <span aria-hidden="true" class="settings-toggle__track" />
        </label>
      </div>
    </div>
  );
}

function SettingsDetailSection(props: {
  section: SettingsSection;
  values: Record<string, MockSettingsValue>;
  onChange: (control: SettingsControl, value: MockSettingsValue) => void;
  onAction: (control: SettingsControl) => void;
}) {
  return (
    <section
      aria-labelledby={`settings-section-${props.section.id}`}
      class="settings-detail-section"
    >
      <h3 id={`settings-section-${props.section.id}`}>{props.section.label}</h3>
      <p>{props.section.description}</p>
      <div class="settings-control-list">
        <For each={props.section.controls}>
          {(control) => (
            <SettingsControlRow
              control={control}
              value={props.values[control.id] ?? ""}
              onAction={() => props.onAction(control)}
              onChange={(value) => props.onChange(control, value)}
            />
          )}
        </For>
      </div>
    </section>
  );
}

export function SettingsView(props: SettingsViewProps) {
  const entry = () =>
    findSettingsEntry(props.entryId) ??
    findSettingsEntry(defaultSettingsEntryId);
  const [query, setQuery] = createSignal("");
  const [values, setValues] = createSignal<Record<string, MockSettingsValue>>(
    createMockSettingsValues(settingsGroups),
  );
  const [feedback, setFeedback] = createSignal<string>();
  const filteredGroups = () => filterSettingsGroups(settingsGroups, query());

  const updateControl = (
    control: SettingsControl,
    value: MockSettingsValue,
  ) => {
    setValues((current) => ({ ...current, [control.id]: value }));
    setFeedback(`${control.label}：${formatMockValue(value)}`);
  };

  const triggerAction = (control: SettingsControl) => {
    setFeedback(`${control.label}：已触发 mock 操作`);
  };

  const updatePreset = (preset: SettingsPreset, enabled: boolean) => {
    setValues((current) => ({ ...current, [preset.id]: enabled }));
    setFeedback(`${preset.label}：${formatMockValue(enabled)}`);
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") setQuery("");
  };

  return (
    <main class="settings-view">
      <header class="settings-view__header">
        <div>
          <p class="eyebrow">SETTINGS PREVIEW</p>
          <h1>设置</h1>
          <Show
            when={entry()?.id === "oauth-api"}
            fallback={
              <p class="settings-view__subtitle">
                这里展示设置页面的交互方向，其他选项仍在逐步接入。
              </p>
            }
          >
            <p class="settings-view__subtitle">
              模型接入使用 Pi 原生供应商与凭据流程，其他设置仍在逐步接入。
            </p>
          </Show>
        </div>
        <span class="settings-view__badge">Pi + mock</span>
      </header>

      <div class="settings-view__layout">
        <nav aria-label="Settings navigation" class="settings-view__nav">
          <label class="settings-search">
            <Icon name="search" size={18} />
            <span class="sr-only">Search settings</span>
            <input
              aria-label="Search settings"
              placeholder="搜索设置"
              type="search"
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={handleSearchKeyDown}
            />
          </label>
          <div class="settings-view__nav-groups">
            <For each={filteredGroups()}>
              {(group) => (
                <SettingsGroupNavigation
                  activeEntryId={props.entryId}
                  group={group}
                  onSelect={props.onEntrySelect}
                />
              )}
            </For>
          </div>
          <Show when={query() && filteredGroups().length === 0}>
            <p
              aria-label="Settings search"
              class="settings-search__empty"
              role="status"
            >
              没有匹配的设置
            </p>
          </Show>
        </nav>

        <section
          aria-label={entry()?.id === "oauth-api" ? "模型接入" : undefined}
          aria-labelledby={
            entry()?.id === "oauth-api" ? undefined : "settings-detail-title"
          }
          class="settings-view__detail"
        >
          <div class="settings-detail__content">
            <Show when={entry()}>
              {(activeEntry) => (
                <>
                  <Show when={activeEntry().id !== "oauth-api"}>
                    <p class="settings-detail__eyebrow">当前设置</p>
                    <h2 id="settings-detail-title">
                      设置 · {activeEntry().label}
                    </h2>
                    <p class="settings-detail__description">
                      {activeEntry().description}
                    </p>
                  </Show>
                  <Show
                    when={activeEntry().id === "oauth-api"}
                    fallback={
                      <>
                        <p class="settings-detail__notice" role="note">
                          演示模式：修改只在当前页面中生效，不会保存到应用配置。
                        </p>
                        <div class="settings-control-list">
                          <For each={activeEntry().controls}>
                            {(control) => (
                              <SettingsControlRow
                                control={control}
                                value={values()[control.id] ?? ""}
                                onAction={() => triggerAction(control)}
                                onChange={(value) =>
                                  updateControl(control, value)
                                }
                              />
                            )}
                          </For>
                        </div>
                      </>
                    }
                  >
                    <ModelAccessPanel
                      agentBridge={props.agentBridge}
                      onCatalogChange={props.onModelCatalogChange}
                    />
                  </Show>
                  <Show when={activeEntry().presets?.length}>
                    <section
                      aria-labelledby="settings-presets-title"
                      class="settings-preset-section"
                    >
                      <div class="settings-preset-section__header">
                        <h3 id="settings-presets-title">内置预设组合技</h3>
                        <p>可同时启用多个预设；当前仅展示 mock 状态。</p>
                      </div>
                      <div class="settings-control-list">
                        <For each={activeEntry().presets ?? []}>
                          {(preset) => (
                            <SettingsPresetRow
                              enabled={values()[preset.id] === true}
                              onChange={(enabled) =>
                                updatePreset(preset, enabled)
                              }
                              preset={preset}
                            />
                          )}
                        </For>
                      </div>
                    </section>
                  </Show>
                  <Show when={activeEntry().sections?.length}>
                    <div class="settings-detail-section-list">
                      <For each={activeEntry().sections ?? []}>
                        {(section) => (
                          <SettingsDetailSection
                            onAction={triggerAction}
                            onChange={updateControl}
                            section={section}
                            values={values()}
                          />
                        )}
                      </For>
                    </div>
                  </Show>
                  <Show when={feedback()}>
                    {(message) => (
                      <p
                        aria-label="Settings feedback"
                        aria-live="polite"
                        class="settings-detail__feedback"
                        role="status"
                      >
                        {message()}
                      </p>
                    )}
                  </Show>
                </>
              )}
            </Show>
          </div>
        </section>
      </div>
    </main>
  );
}
