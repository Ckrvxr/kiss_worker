import {
  flattenSettingsEntries,
  type SettingsControl,
  type SettingsGroup,
} from "./settings-data";

export type MockSettingsValue = string | boolean;

export function defaultControlValue(
  control: SettingsControl,
): MockSettingsValue {
  if (control.kind === "toggle") return control.defaultValue === true;
  if (control.kind === "select") {
    return (
      control.defaultValue ??
      control.options?.[0] ??
      "演示状态"
    ).toString();
  }
  return control.defaultValue?.toString() ?? "";
}

export function createMockSettingsValues(
  groups: readonly SettingsGroup[],
): Record<string, MockSettingsValue> {
  const entries = flattenSettingsEntries(groups);
  return Object.fromEntries(
    entries.flatMap((entry) => [
      ...entry.controls
        .filter((control) => control.kind !== "action")
        .map((control) => [control.id, defaultControlValue(control)] as const),
      ...(entry.presets ?? []).map(
        (preset) => [preset.id, preset.defaultEnabled === true] as const,
      ),
      ...(entry.sections ?? []).flatMap((section) =>
        section.controls
          .filter((control) => control.kind !== "action")
          .map(
            (control) => [control.id, defaultControlValue(control)] as const,
          ),
      ),
    ]),
  );
}

export function formatMockValue(value: MockSettingsValue): string {
  return typeof value === "boolean" ? (value ? "已开启" : "已关闭") : value;
}
