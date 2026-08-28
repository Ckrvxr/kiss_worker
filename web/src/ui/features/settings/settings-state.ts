import {
  flattenSettingsEntries,
  type SettingsControl,
  type SettingsGroup,
} from "./settings-data";
import type { LocalePreference } from "../../../i18n/i18n";

export type SettingsValue = string | boolean;
export type SettingsValues = Record<string, SettingsValue>;
export const SETTINGS_STORAGE_KEY = "kiss-worker.settings";

export function getPersistedLocalePreference(
  values: unknown,
): LocalePreference | undefined {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    return undefined;
  }
  const language = (values as Record<string, unknown>).language;
  return language === "system" || language === "zh-CN" || language === "en-US"
    ? language
    : undefined;
}

export function defaultControlValue(control: SettingsControl): SettingsValue {
  if (control.kind === "toggle") return control.defaultValue === true;
  if (control.kind === "select") {
    return (control.defaultValue ?? control.options?.[0] ?? "").toString();
  }
  return control.defaultValue?.toString() ?? "";
}

export function createDefaultSettingsValues(
  groups: readonly SettingsGroup[],
): SettingsValues {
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

function isSettingsValue(value: unknown): value is SettingsValue {
  return typeof value === "string" || typeof value === "boolean";
}

function settingsControls(
  groups: readonly SettingsGroup[],
): Map<string, SettingsControl> {
  return new Map(
    flattenSettingsEntries(groups).flatMap((entry) => [
      ...entry.controls.map((control) => [control.id, control] as const),
      ...(entry.sections ?? []).flatMap((section) =>
        section.controls.map((control) => [control.id, control] as const),
      ),
    ]),
  );
}

function isValidControlValue(
  control: SettingsControl,
  value: SettingsValue,
): boolean {
  if (control.kind === "toggle") return typeof value === "boolean";
  if (control.kind === "text") return typeof value === "string";
  if (control.kind === "select") {
    return typeof value === "string" && (control.options ?? []).includes(value);
  }
  return false;
}

export function createSettingsValues(
  groups: readonly SettingsGroup[],
  persisted: unknown,
): SettingsValues {
  const values = createDefaultSettingsValues(groups);
  if (!persisted || typeof persisted !== "object" || Array.isArray(persisted)) {
    return values;
  }

  const controls = settingsControls(groups);
  for (const [id, value] of Object.entries(persisted)) {
    if (!isSettingsValue(value)) continue;
    const control = controls.get(id);
    if (control && isValidControlValue(control, value)) values[id] = value;
    if (!control && id in values && typeof values[id] === typeof value) {
      values[id] = value;
    }
  }
  return values;
}

type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

function browserSettingsStorage(): SettingsStorage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readSettingsFromStorage(
  groups: readonly SettingsGroup[],
  storage: SettingsStorage | undefined = browserSettingsStorage(),
): SettingsValues {
  if (!storage) return createDefaultSettingsValues(groups);
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    return createSettingsValues(groups, raw ? JSON.parse(raw) : undefined);
  } catch {
    return createDefaultSettingsValues(groups);
  }
}

export function writeSettingsToStorage(
  values: SettingsValues,
  storage: SettingsStorage | undefined = browserSettingsStorage(),
): void {
  if (!storage) return;
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(values));
}

export function formatSettingsValue(value: SettingsValue): string {
  return typeof value === "boolean" ? (value ? "已开启" : "已关闭") : value;
}
