import { For, Show } from "solid-js";
import { Icon, type IconName } from "./Icon";
import { useI18n } from "../../i18n/i18n";

export type Capability = {
  id: string;
  label: string;
  description: string;
  icon: IconName;
};

export const capabilities: Capability[] = [
  {
    id: "build",
    label: "代码协作",
    description: "编写和修改本地项目",
    icon: "code",
  },
  {
    id: "research",
    label: "研究整理",
    description: "梳理资料并形成结论",
    icon: "spark",
  },
  {
    id: "study",
    label: "学习拆解",
    description: "把难题拆成可执行步骤",
    icon: "study",
  },
];

export type ComposerToolsProps = {
  isOpen: boolean;
  query: string;
  selectedCapabilities: Capability[];
  contextFileCount: number;
  onQueryChange: (query: string) => void;
  onAddContext: () => void;
  onChooseCapability: (capability: Capability) => void;
  onEscape: () => void;
};

export function ComposerTools(props: ComposerToolsProps) {
  const { t } = useI18n();
  const capabilityLabel = (capability: Capability) =>
    t(`capability.${capability.id}.label`, undefined, capability.label);
  const capabilityDescription = (capability: Capability) =>
    t(
      `capability.${capability.id}.description`,
      undefined,
      capability.description,
    );
  const filteredCapabilities = () => {
    const query = props.query.trim().toLowerCase();
    if (!query) return capabilities;

    return capabilities.filter((capability) =>
      `${capabilityLabel(capability)} ${capabilityDescription(capability)}`
        .toLowerCase()
        .includes(query),
    );
  };

  const isCapabilitySelected = (capability: Capability) =>
    props.selectedCapabilities.some(({ id }) => id === capability.id);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") props.onEscape();
    if (event.key === "Enter") event.preventDefault();
  };

  return (
    <Show when={props.isOpen}>
      <div
        aria-label={t("composer.openTools")}
        class="tool-popover"
        id="composer-tools-menu"
        role="dialog"
      >
        <div class="tool-popover__search">
          <Icon name="search" size={17} />
          <input
            aria-label={t("composer.searchCapabilities")}
            placeholder={t("composer.searchCapabilities")}
            type="search"
            value={props.query}
            onInput={(event) => props.onQueryChange(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        <button
          aria-label={t("composer.addContext")}
          class="tool-action"
          type="button"
          onClick={props.onAddContext}
        >
          <span class="tool-action__icon tool-action__icon--context">
            <Icon name="message" size={17} />
          </span>
          <span class="tool-action__copy">
            <strong>{t("composer.addContext")}</strong>
            <small>{t("composer.contextDescription")}</small>
          </span>
          <Show when={props.contextFileCount > 0}>
            <span class="tool-action__count">{props.contextFileCount}</span>
          </Show>
        </button>

        <div class="tool-popover__label">{t("composer.capabilities")}</div>
        <div class="capability-list">
          <For each={filteredCapabilities()}>
            {(capability) => (
              <button
                aria-label={t("composer.chooseCapability", {
                  label: capabilityLabel(capability),
                })}
                class={`capability-option ${
                  isCapabilitySelected(capability)
                    ? "capability-option--selected"
                    : ""
                }`}
                type="button"
                onClick={() => props.onChooseCapability(capability)}
              >
                <span class="capability-option__icon">
                  <Icon name={capability.icon} size={17} />
                </span>
                <span class="capability-option__copy">
                  <strong>{capabilityLabel(capability)}</strong>
                  <small>{capabilityDescription(capability)}</small>
                </span>
                <Show when={isCapabilitySelected(capability)}>
                  <span class="capability-option__check">✓</span>
                </Show>
              </button>
            )}
          </For>
          <Show when={filteredCapabilities().length === 0}>
            <p class="tool-popover__empty" role="status">
              {t("composer.noMatchingCapabilities")}
            </p>
          </Show>
        </div>
      </div>
    </Show>
  );
}
