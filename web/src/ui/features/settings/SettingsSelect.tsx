import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { Icon } from "../../components/Icon";
import type { SettingsControl } from "./settings-data";
import type { SettingsValue } from "./settings-state";

export type SettingsSelectProps = {
  control: SettingsControl;
  value: SettingsValue;
  onChange: (value: SettingsValue) => void;
};

export function SettingsSelect(props: SettingsSelectProps) {
  const options = () => props.control.options ?? [];
  const [selected, setSelected] = createSignal(String(props.value));
  const selectedValue = () => selected();
  const selectedIndex = () => {
    const index = options().indexOf(selectedValue());
    return index >= 0 ? index : 0;
  };
  const listboxId = `settings-select-${props.control.id}`;
  const optionId = (index: number) => `${listboxId}-option-${index}`;
  const optionLabel = (index: number) =>
    props.control.optionLabels?.[index] ?? options()[index] ?? "";
  const [isOpen, setIsOpen] = createSignal(false);
  const [highlightedIndex, setHighlightedIndex] = createSignal(0);
  let root: HTMLDivElement | undefined;
  let trigger: HTMLButtonElement | undefined;

  createEffect(() => {
    setSelected(String(props.value));
  });

  const close = () => {
    setIsOpen(false);
    setHighlightedIndex(selectedIndex());
  };

  const open = () => {
    setHighlightedIndex(selectedIndex());
    setIsOpen(true);
  };

  const moveHighlight = (offset: number) => {
    if (!isOpen()) open();
    setHighlightedIndex((current) => {
      const count = options().length;
      return count === 0 ? 0 : (current + offset + count) % count;
    });
  };

  const selectOption = (index: number) => {
    const option = options()[index];
    if (option === undefined) return;
    setSelected(option);
    close();
    trigger?.focus();
    props.onChange(option);
  };

  const handleTriggerKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        moveHighlight(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        moveHighlight(-1);
        break;
      case "Home":
        if (isOpen()) {
          event.preventDefault();
          setHighlightedIndex(0);
        }
        break;
      case "End":
        if (isOpen()) {
          event.preventDefault();
          setHighlightedIndex(Math.max(options().length - 1, 0));
        }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (isOpen()) {
          selectOption(highlightedIndex());
        } else {
          open();
        }
        break;
      case "Escape":
        if (isOpen()) {
          event.preventDefault();
          close();
        }
        break;
    }
  };

  const handleOptionKeyDown = (event: KeyboardEvent, index: number) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setHighlightedIndex((current) =>
          options().length === 0 ? 0 : (current + 1) % options().length,
        );
        break;
      case "ArrowUp":
        event.preventDefault();
        setHighlightedIndex((current) =>
          options().length === 0
            ? 0
            : (current - 1 + options().length) % options().length,
        );
        break;
      case "Escape":
        event.preventDefault();
        close();
        trigger?.focus();
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        selectOption(index);
        break;
    }
  };

  const handleFocusOut = (event: FocusEvent) => {
    const nextTarget = event.relatedTarget;
    if (isOpen() && (!nextTarget || !root?.contains(nextTarget as Node))) {
      close();
    }
  };

  const handleDocumentPointerDown = (event: PointerEvent) => {
    if (isOpen() && root && !root.contains(event.target as Node)) close();
  };

  onMount(() => {
    document.addEventListener("pointerdown", handleDocumentPointerDown);
  });

  onCleanup(() => {
    document.removeEventListener("pointerdown", handleDocumentPointerDown);
  });

  return (
    <div
      class="settings-select"
      onFocusOut={handleFocusOut}
      ref={(element) => {
        root = element;
      }}
    >
      <button
        aria-activedescendant={
          isOpen() ? optionId(highlightedIndex()) : undefined
        }
        aria-controls={listboxId}
        aria-expanded={isOpen()}
        aria-haspopup="listbox"
        aria-label={props.control.label}
        class="settings-select__trigger"
        ref={(element) => {
          trigger = element;
        }}
        role="combobox"
        type="button"
        onClick={() => (isOpen() ? close() : open())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{optionLabel(selectedIndex())}</span>
        <Icon name="chevron-down" size={16} />
      </button>
      <Show when={isOpen()}>
        <div
          aria-label={props.control.label}
          class="settings-select__menu"
          id={listboxId}
          role="listbox"
        >
          <For each={options()}>
            {(option, index) => (
              <button
                aria-selected={selectedValue() === option}
                class={`settings-select__option ${
                  highlightedIndex() === index()
                    ? "settings-select__option--highlighted"
                    : ""
                }`}
                id={optionId(index())}
                role="option"
                tabIndex={-1}
                type="button"
                onClick={() => selectOption(index())}
                onKeyDown={(event) => handleOptionKeyDown(event, index())}
                onMouseEnter={() => setHighlightedIndex(index())}
              >
                <span>{optionLabel(index())}</span>
                <Show when={selectedValue() === option}>
                  <span aria-hidden="true" class="settings-select__check">
                    ✓
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
