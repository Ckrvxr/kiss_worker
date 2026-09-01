import {
  flattenSettingsEntries,
  type SettingsControl,
  type SettingsGroup,
} from "./settings-data";
import type { LocalePreference } from "../../../i18n/i18n";

export type SettingsValue = string | boolean;
export type SettingsValues = Record<string, SettingsValue>;
export type StartupWindowMode = "restore-last" | "default";
export type StartupSessionPreference = "new-session" | "last-session";
export const SETTINGS_STORAGE_KEY = "kiss-worker.settings";

export type StartupRoute =
  { name: "home" } | { name: "conversation"; sessionId: string };

export function getStartupWindowModePreference(
  values: unknown,
): StartupWindowMode {
  if (values && typeof values === "object" && !Array.isArray(values)) {
    const mode = (values as Record<string, unknown>)["startup-window-mode"];
    if (mode === "restore-last" || mode === "default") return mode;
  }
  return "default";
}

export function getStartupSessionPreference(
  values: unknown,
): StartupSessionPreference {
  if (values && typeof values === "object" && !Array.isArray(values)) {
    const settings = values as Record<string, unknown>;
    const startPage = settings["start-page"];
    if (startPage === "home") return "new-session";
    if (startPage === "last-session") return "last-session";

    // Accept the former key when opening a profile written by an earlier
    // build. The UI now exposes one startup choice so it cannot drift.
    const preference = settings["startup-session"];
    if (preference === "new-session" || preference === "last-session") {
      return preference;
    }
  }
  return "new-session";
}

export function resolveStartupRoute(
  preference: StartupSessionPreference,
  sessions: readonly { id: string }[],
): StartupRoute {
  if (preference === "last-session" && sessions[0]?.id) {
    return { name: "conversation", sessionId: sessions[0].id };
  }
  return { name: "home" };
}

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

function normalizePersistedValue(
  control: SettingsControl,
  value: SettingsValue,
): SettingsValue {
  if (control.kind === "toggle") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return value;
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
    const normalizedValue = control
      ? normalizePersistedValue(control, value)
      : value;
    if (control && isValidControlValue(control, normalizedValue)) {
      values[id] = normalizedValue;
    }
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
