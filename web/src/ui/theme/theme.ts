export const THEME_PALETTES = [
  "gray",
  "blue",
  "red",
  "amber",
  "green",
  "teal",
  "purple",
  "pink",
] as const;

export type ThemePalette = (typeof THEME_PALETTES)[number];
export type ThemeMode = "light" | "dark";
export type ThemePresetId = `${ThemePalette}-${ThemeMode}`;
export type ThemeSelection = ThemePresetId | "system" | "creamGreen";

export const THEME_PRESET_IDS: readonly ThemePresetId[] =
  THEME_PALETTES.flatMap((palette) => [
    `${palette}-light` as ThemePresetId,
    `${palette}-dark` as ThemePresetId,
  ]);

/**
 * `creamGreen` is the existing default setting value. It remains an alias
 * for the new green light preset while the visible list exposes all 16
 * explicit palette/mode combinations.
 */
export const THEME_SETTING_OPTIONS: readonly ThemeSelection[] = [
  "creamGreen",
  ...THEME_PRESET_IDS.filter((id) => id !== "green-light"),
  "system",
];

export type ResolvedTheme = {
  palette: ThemePalette;
  mode: ThemeMode;
};

export function isThemePresetId(value: unknown): value is ThemePresetId {
  return (
    typeof value === "string" &&
    THEME_PRESET_IDS.includes(value as ThemePresetId)
  );
}

export function resolveThemeSelection(
  selection: unknown,
  prefersDark = false,
): ResolvedTheme {
  if (selection === "system") {
    return { palette: "green", mode: prefersDark ? "dark" : "light" };
  }

  if (selection === "creamGreen") {
    return { palette: "green", mode: "light" };
  }

  if (isThemePresetId(selection)) {
    const [palette, mode] = selection.split("-") as [ThemePalette, ThemeMode];
    return { palette, mode };
  }

  return { palette: "green", mode: "light" };
}
