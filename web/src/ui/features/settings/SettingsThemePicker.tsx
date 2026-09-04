import { For } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import { Button } from "../../components/primitives";
import {
  THEME_PRESET_IDS,
  resolveThemeSelection,
  type ThemePresetId,
} from "../../theme/theme";
import type { SettingsControl } from "./settings-data";
import type { SettingsValue } from "./settings-state";

export function SettingsThemePicker(props: {
  control: SettingsControl;
  value: SettingsValue;
  onChange: (value: SettingsValue) => void;
}) {
  const { t } = useI18n();
  const storageValue = (preset: ThemePresetId) =>
    preset === "green-light" ? "creamGreen" : preset;
  const labelFor = (preset: ThemePresetId) => {
    if (preset === "green-light") return t("settings.option.greenLight");
    const value = storageValue(preset);
    const index = props.control.options?.indexOf(value) ?? -1;
    return props.control.optionLabels?.[index] ?? preset;
  };

  return (
    <div
      aria-label={t("settings.themePresets")}
      class="settings-theme-picker"
      role="group"
    >
      <For each={THEME_PRESET_IDS}>
        {(preset) => {
          const resolved = resolveThemeSelection(preset);
          const value = storageValue(preset);
          return (
            <Button
              aria-pressed={String(props.value) === value}
              class="settings-theme-picker__button"
              data-color-mode={resolved.mode}
              data-palette={resolved.palette}
              title={labelFor(preset)}
              type="button"
              variant="quiet"
              onClick={() => props.onChange(value)}
            >
              <span aria-hidden="true" class="settings-theme-picker__swatch" />
              <span class="settings-theme-picker__label">
                {labelFor(preset)}
              </span>
            </Button>
          );
        }}
      </For>
    </div>
  );
}
