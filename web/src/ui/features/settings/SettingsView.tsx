import { For, Show, createSignal, onMount } from "solid-js";
import { Icon } from "../../components/Icon";
import { Button, PageHeader } from "../../components/primitives";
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
import { SettingsThemePicker } from "./SettingsThemePicker";
import { ModelAccessPanel } from "./ModelAccessPanel";
import { AppUpdatePanel } from "./AppUpdatePanel";
import { EnvironmentIntegrityPanel } from "./EnvironmentIntegrityPanel";
import { StorageInfoPanel } from "./StorageInfoPanel";
import { MigrationRepairPanel } from "./MigrationRepairPanel";
import { ReverseProxyPanel } from "./ReverseProxyPanel";
import { FeedbackPanel } from "./FeedbackPanel";
import { RemoteControlPanel } from "./RemoteControlPanel";
import type {
  AgentClient,
  AgentModelCatalog,
} from "../../../client/agent-contract";

export type SettingsViewProps = {
  entryId: string;
  onEntrySelect: (entryId: string) => void;
  agentBridge?: AgentClient;
  onModelCatalogChange?: (catalog: AgentModelCatalog) => void;
  onSettingsChange?: (settings: SettingsValues) => void;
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
    <div
      class="settings-control-row"
      classList={{
        "settings-control-row--theme": props.control.id === "theme",
      }}
    >
      <div class="settings-control-row__copy">
        <strong>{props.control.label}</strong>
        <span>{props.control.description}</span>
      </div>
      <div
        class="settings-control-row__control"
        classList={{
          "settings-control-row__control--theme": props.control.id === "theme",
        }}
      >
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
          <Show when={props.control.id === "theme"}>
            <SettingsThemePicker
              control={props.control}
              value={props.value}
              onChange={props.onChange}
            />
          </Show>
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
          <Button
            class="settings-action"
            size="sm"
            type="button"
            onClick={props.onAction}
          >
            {props.control.actionLabel ?? t("settings.action.default")}
          </Button>
        </Show>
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
      <Show when={props.section.description}>
        <p>{props.section.description}</p>
      </Show>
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

function SettingsDefaultPanel(props: {
  entry: SettingsEntry;
  values: SettingsValues;
  agentBridge?: AgentClient;
  onChange: (control: SettingsControl, value: SettingsValue) => void;
  onAction: (control: SettingsControl) => void;
}) {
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
        <AppUpdatePanel agentBridge={props.agentBridge} />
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
  let settingsSaveChain = Promise.resolve();
  let latestSaveId = 0;
  const filteredGroups = () => filterSettingsGroups(localizedGroups(), query());

  const saveValues = (nextValues: SettingsValues): Promise<void> => {
    const operation = settingsSaveChain.then(async () => {
      const bridge = props.agentBridge;
      if (bridge?.saveSettings) {
        await bridge.saveSettings(nextValues);
      } else {
        writeSettingsToStorage(nextValues);
      }
    });
    settingsSaveChain = operation.catch(() => undefined);
    return operation;
  };

  onMount(() => {
    const bridge = props.agentBridge;
    if (!bridge?.loadSettings) return;
    void bridge
      .loadSettings()
      .then((persisted) => {
        const nextValues = createSettingsValues(settingsGroups, persisted);
        setValues(nextValues);
        props.onSettingsChange?.(nextValues);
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
    const previousValues = values();
    if (control.id === "language") {
      setPreference(value as LocalePreference);
    }
    const nextValues = { ...values(), [control.id]: value };
    setValues(nextValues);
    props.onSettingsChange?.(nextValues);
    setFeedback(
      t("settings.feedbackChanged", {
        label: control.label,
        value: displayValue(control, value),
      }),
    );
    const saveId = ++latestSaveId;
    void saveValues(nextValues).catch(() => {
      if (saveId !== latestSaveId) return;
      setValues(previousValues);
      props.onSettingsChange?.(previousValues);
      if (
        previousValues.language === "system" ||
        previousValues.language === "zh-CN" ||
        previousValues.language === "en-US"
      ) {
        setPreference(previousValues.language);
      }
      setFeedback(t("settings.saveFailed"));
    });
  };

  const triggerAction = (control: SettingsControl) => {
    setFeedback(t("settings.action.completed", { label: control.label }));
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") setQuery("");
  };

  return (
    <main class="settings-view">
      <PageHeader
        class="settings-view__header"
        description={
          entry()?.id === "oauth-api"
            ? t("settings.modelSubtitle")
            : t("settings.subtitle")
        }
        title={t("settings.title")}
      >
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
      </PageHeader>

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
                  <Show when={activeEntry().id === "storage"}>
                    <StorageInfoPanel agentBridge={props.agentBridge} />
                  </Show>
                  <Show when={activeEntry().id === "migration-repair"}>
                    <MigrationRepairPanel agentBridge={props.agentBridge} />
                  </Show>
                  <Show when={activeEntry().id === "reverse-proxy"}>
                    <ReverseProxyPanel agentBridge={props.agentBridge} />
                  </Show>
                  <Show when={activeEntry().id === "feedback"}>
                    <FeedbackPanel agentBridge={props.agentBridge} />
                  </Show>
                  <Show when={activeEntry().id === "remote-control"}>
                    <RemoteControlPanel
                      agentBridge={props.agentBridge}
                      settings={values()}
                    />
                  </Show>
                  <Show
                    when={
                      activeEntry().id !== "oauth-api" &&
                      activeEntry().id !== "integrity" &&
                      activeEntry().id !== "storage" &&
                      activeEntry().id !== "migration-repair" &&
                      activeEntry().id !== "reverse-proxy" &&
                      activeEntry().id !== "feedback" &&
                      activeEntry().id !== "remote-control"
                    }
                  >
                    <SettingsDefaultPanel
                      agentBridge={props.agentBridge}
                      entry={activeEntry()}
                      onAction={triggerAction}
                      onChange={updateControl}
                      values={values()}
                    />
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
              )}
            </Show>
          </div>
        </section>
      </div>
    </main>
  );
}
