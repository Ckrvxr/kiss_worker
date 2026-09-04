import { describe, expect, it } from "vitest";
import {
  THEME_PRESET_IDS,
  THEME_SETTING_OPTIONS,
  resolveThemeSelection,
  type ThemePalette,
} from "../src/ui/theme/theme";

describe("Kiss theme system", () => {
  it("exposes eight Geist palettes with an explicit light and dark preset", () => {
    expect(THEME_PRESET_IDS).toHaveLength(16);
    expect(THEME_PRESET_IDS).toEqual(
      expect.arrayContaining([
        "gray-light",
        "gray-dark",
        "blue-light",
        "blue-dark",
        "red-light",
        "red-dark",
        "amber-light",
        "amber-dark",
        "green-light",
        "green-dark",
        "teal-light",
        "teal-dark",
        "purple-light",
        "purple-dark",
        "pink-light",
        "pink-dark",
      ]),
    );
    expect(THEME_SETTING_OPTIONS).toContain("system");
    expect(THEME_SETTING_OPTIONS).toContain("creamGreen");
  });

  it("resolves explicit presets without coupling pages to color values", () => {
    expect(resolveThemeSelection("blue-dark")).toEqual({
      palette: "blue",
      mode: "dark",
    });
    expect(resolveThemeSelection("creamGreen")).toEqual({
      palette: "green",
      mode: "light",
    });
  });

  it("resolves system mode using the requested OS preference", () => {
    expect(resolveThemeSelection("system", false)).toEqual({
      palette: "green",
      mode: "light",
    });
    expect(resolveThemeSelection("system", true)).toEqual({
      palette: "green",
      mode: "dark",
    });
  });

  it("falls back to the default green light preset for unknown values", () => {
    expect(resolveThemeSelection("not-a-theme")).toEqual({
      palette: "green" satisfies ThemePalette,
      mode: "light",
    });
  });
});
