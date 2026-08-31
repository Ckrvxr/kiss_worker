import { For, Show, createSignal, onMount } from "solid-js";
import { Icon } from "../../components/Icon";
import { useI18n, type LocalePreference } from "../../../i18n/i18n";
import {
  defaultSettingsEntryId,
  filterSettingsGroups,
  findSettingsEntryIn,
  localizeSettingsGroups,
  settingsGroups,
  type SettingsControl,
  type SettingsEntry,
  type SettingsGroup,
  type SettingsPreset,
  type SettingsSection,
} from "./settings-data";
import {
  createSettingsValues,
  readSettingsFromStorage,
  writeSettingsToStorage,
  type SettingsValue,
  type SettingsValues,
} from "./settings-state";
import { SettingsSelect } from "./SettingsSelect";
import { ModelAccessPanel } from "./ModelAccessPanel";
import { AppUpdatePanel } from "./AppUpdatePanel";
import { EnvironmentIntegrityPanel } from "./EnvironmentIntegrityPanel";
import { SkillManagementPanel } from "./SkillManagementPanel";
import type {
  AgentClient,
  AgentModelCatalog,
} from "../../../client/agent-contract";

export type SettingsViewProps = {
  entryId: string;
  onEntrySelect: (entryId: string) => void;
  agentBridge?: AgentClient;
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
  value: SettingsValue;
  onChange: (value: SettingsValue) => void;
  onAction: () => void;
}) {
  const { t } = useI18n();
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
              placeholder={t("settings.settingsPlaceholder")}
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
            {props.control.actionLabel ?? t("settings.action.default")}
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
  const { t } = useI18n();
  return (
    <div class="settings-control-row settings-preset-row">
      <div class="settings-control-row__copy">
        <strong>{props.preset.label}</strong>
        <span>{props.preset.description}</span>
      </div>
      <div class="settings-control-row__control">
        <label class="settings-toggle">
          <span class="sr-only">
            {t("settings.enablePreset", { label: props.preset.label })}
          </span>
          <input
            aria-label={t("settings.enablePreset", {
              label: props.preset.label,
            })}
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
  values: SettingsValues;
  onChange: (control: SettingsControl, value: SettingsValue) => void;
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

function SettingsDevelopmentPanel() {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="settings-development-title"
      class="settings-development"
    >
      <div aria-hidden="true" class="settings-development__mark">
        …
      </div>
      <div>
        <h3 id="settings-development-title">
          {t("settings.development.title")}
        </h3>
        <p>{t("settings.development.description")}</p>
      </div>
    </section>
  );
}

function SettingsDefaultPanel(props: {
  entry: SettingsEntry;
  values: SettingsValues;
  onChange: (control: SettingsControl, value: SettingsValue) => void;
  onAction: (control: SettingsControl) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <div class="settings-control-list">
        <For each={props.entry.controls}>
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
      <Show when={props.entry.panel === "app-update"}>
        <AppUpdatePanel />
      </Show>
    </>
  );
}

export function SettingsView(props: SettingsViewProps) {
  const { setPreference, t } = useI18n();
  const localizedGroups = () => localizeSettingsGroups(settingsGroups, t);
  const entry = () =>
    findSettingsEntryIn(localizedGroups(), props.entryId) ??
    findSettingsEntryIn(localizedGroups(), defaultSettingsEntryId);
  const [query, setQuery] = createSignal("");
  const [values, setValues] = createSignal<SettingsValues>(
    readSettingsFromStorage(settingsGroups),
  );
  const [feedback, setFeedback] = createSignal<string>();
  const filteredGroups = () => filterSettingsGroups(localizedGroups(), query());

  const saveValues = (nextValues: SettingsValues) => {
    const bridge = props.agentBridge;
    if (bridge?.saveSettings) {
      void bridge.saveSettings(nextValues).catch(() => {
        setFeedback(t("settings.saveFailed"));
      });
      return;
    }
    try {
      writeSettingsToStorage(nextValues);
    } catch {
      setFeedback(t("settings.saveFailed"));
    }
  };

  onMount(() => {
    const bridge = props.agentBridge;
    if (!bridge?.loadSettings) return;
    void bridge
      .loadSettings()
      .then((persisted) => {
        setValues(createSettingsValues(settingsGroups, persisted));
        if (
          persisted.language === "system" ||
          persisted.language === "zh-CN" ||
          persisted.language === "en-US"
        ) {
          setPreference(persisted.language);
        }
      })
      .catch(() => {
        setFeedback(t("settings.loadFailed"));
      });
  });

  const displayValue = (control: SettingsControl, value: SettingsValue) => {
    if (control.id === "language") {
      return t(
        `settings.option.language.${String(value)}`,
        undefined,
        String(value),
      );
    }
    if (typeof value === "boolean") {
      return value ? t("settings.enabled") : t("settings.disabled");
    }
    const optionIndex = control.options?.indexOf(String(value)) ?? -1;
    if (optionIndex >= 0) {
      return control.optionLabels?.[optionIndex] ?? String(value);
    }
    return String(value);
  };

  const updateControl = (control: SettingsControl, value: SettingsValue) => {
    if (control.id === "language") {
      setPreference(value as LocalePreference);
    }
    const nextValues = { ...values(), [control.id]: value };
    setValues(nextValues);
    saveValues(nextValues);
    setFeedback(
      t("settings.feedbackChanged", {
        label: control.label,
        value: displayValue(control, value),
      }),
    );
  };

  const triggerAction = (control: SettingsControl) => {
    setFeedback(t("settings.feedbackTriggered", { label: control.label }));
  };

  const updatePreset = (preset: SettingsPreset, enabled: boolean) => {
    const nextValues = { ...values(), [preset.id]: enabled };
    setValues(nextValues);
    saveValues(nextValues);
    setFeedback(
      t("settings.feedbackChanged", {
        label: preset.label,
        value: enabled ? t("settings.enabled") : t("settings.disabled"),
      }),
    );
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") setQuery("");
  };

  return (
    <main class="settings-view">
      <header class="settings-view__header">
        <div>
          <h1>{t("settings.title")}</h1>
          <Show
            when={entry()?.id === "oauth-api"}
            fallback={
              <p class="settings-view__subtitle">{t("settings.subtitle")}</p>
            }
          >
            <p class="settings-view__subtitle">{t("settings.modelSubtitle")}</p>
          </Show>
        </div>
        <Show when={feedback()}>
          {(message) => (
            <p
              aria-label={t("settings.feedback")}
              aria-live="polite"
              class="settings-view__feedback"
              role="status"
            >
              {message()}
            </p>
          )}
        </Show>
      </header>

      <div class="settings-view__layout">
        <nav aria-label={t("settings.navigation")} class="settings-view__nav">
          <label class="settings-search">
            <Icon name="search" size={18} />
            <span class="sr-only">{t("settings.search")}</span>
            <input
              aria-label={t("settings.search")}
              placeholder={t("settings.search")}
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
              aria-label={t("settings.search")}
              class="settings-search__empty"
              role="status"
            >
              {t("settings.searchEmpty")}
            </p>
          </Show>
        </nav>

        <section
          aria-label={
            entry()?.id === "oauth-api" ? t("modelAccess.aria") : undefined
          }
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
                    <h2 id="settings-detail-title">{activeEntry().label}</h2>
                    <p class="settings-detail__description">
                      {activeEntry().description}
                    </p>
                  </Show>
                  <Show
                    when={activeEntry().status === "development"}
                    fallback={
                      <>
                        <Show when={activeEntry().id === "oauth-api"}>
                          <ModelAccessPanel
                            agentBridge={props.agentBridge}
                            onCatalogChange={props.onModelCatalogChange}
                            onFeedback={setFeedback}
                          />
                        </Show>
                        <Show when={activeEntry().id === "integrity"}>
                          <EnvironmentIntegrityPanel
                            agentBridge={props.agentBridge}
                          />
                        </Show>
                        <Show when={activeEntry().id === "skills"}>
                          <SkillManagementPanel
                            agentBridge={props.agentBridge}
                            onFeedback={setFeedback}
                          />
                        </Show>
                        <Show
                          when={
                            activeEntry().id !== "oauth-api" &&
                            activeEntry().id !== "integrity" &&
                            activeEntry().id !== "skills"
                          }
                        >
                          <SettingsDefaultPanel
                            entry={activeEntry()}
                            onAction={triggerAction}
                            onChange={updateControl}
                            values={values()}
                          />
                        </Show>
                        <Show when={activeEntry().presets?.length}>
                          <section
                            aria-labelledby="settings-presets-title"
                            class="settings-preset-section"
                          >
                            <div class="settings-preset-section__header">
                              <h3 id="settings-presets-title">
                                {t("settings.presetsTitle")}
                              </h3>
                              <p>{t("settings.presetsDescription")}</p>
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
                      </>
                    }
                  >
                    <SettingsDevelopmentPanel />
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
