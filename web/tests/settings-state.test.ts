import { describe, expect, it } from "vitest";
import {
  defaultSettingsEntryId,
  filterSettingsGroups,
  flattenSettingsEntries,
  findSettingsEntry,
  settingsGroups,
} from "../src/ui/features/settings/settings-data";
import {
  createDefaultSettingsValues,
  createSettingsValues,
  getPersistedLocalePreference,
} from "../src/ui/features/settings/settings-state";

describe("settings data", () => {
  it("keeps the default entry and every navigation item addressable", () => {
    const entries = flattenSettingsEntries(settingsGroups);

    expect(defaultSettingsEntryId).toBe("general");
    expect(entries.map((entry) => entry.id)).toEqual(
      expect.arrayContaining([
        "general",
        "appearance",
        "oauth-api",
        "reverse-proxy",
        "prompts",
        "pack",
        "mcp",
        "skills",
        "commands",
        "analysis",
        "storage",
        "integrity",
        "migration-repair",
        "debug",
        "feedback",
      ]),
    );
    expect(entries.map((entry) => entry.id)).not.toEqual(
      expect.arrayContaining([
        "home",
        "sidebar",
        "conversation",
        "browser-use",
        "computer-use",
        "web-search",
        "paper-search",
        "ast-grep",
      ]),
    );
  });

  it("filters entries by group and entry without turning 组合技 presets into navigation", () => {
    expect(filterSettingsGroups(settingsGroups, "模型")).toHaveLength(1);
    expect(filterSettingsGroups(settingsGroups, "模型")[0]?.entries).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "oauth-api" })]),
    );

    expect(filterSettingsGroups(settingsGroups, "browser use")).toEqual([]);
  });

  it("maps the former API and OAuth routes to the combined entry", () => {
    expect(findSettingsEntry("api")?.id).toBe("oauth-api");
    expect(findSettingsEntry("oauth")?.id).toBe("oauth-api");
  });

  it("keeps home, sidebar, and conversation as appearance detail sections", () => {
    const appearance = settingsGroups
      .find((group) => group.id === "ui")
      ?.entries.find((entry) => entry.id === "appearance");
    const uiEntries = settingsGroups.find(
      (group) => group.id === "ui",
    )?.entries;

    expect(appearance?.sections?.map((section) => section.id)).toEqual([
      "home",
      "sidebar",
      "conversation",
    ]);
    expect(uiEntries?.map((entry) => entry.id)).not.toEqual(
      expect.arrayContaining(["home", "sidebar", "conversation"]),
    );
    expect(appearance?.children).toBeUndefined();
  });

  it("keeps 组合技 presets on the 组合技 page instead of the navigation tree", () => {
    const pack = settingsGroups
      .find((group) => group.id === "power")
      ?.entries.find((entry) => entry.id === "pack");

    expect(pack?.children).toBeUndefined();
    expect(pack?.controls).toEqual([]);
    expect(pack?.presets?.map((preset) => preset.id)).toEqual([
      "browser-use",
      "computer-use",
      "web-search",
      "paper-search",
      "ast-grep",
    ]);
  });

  it("returns all groups and entries for an empty query", () => {
    expect(filterSettingsGroups(settingsGroups, "")).toEqual(settingsGroups);
  });

  it("restores saved scalar values over defaults and ignores invalid entries", () => {
    const defaults = createDefaultSettingsValues(settingsGroups);
    const values = createSettingsValues(settingsGroups, {
      "show-tips": false,
      theme: "奶油绿",
      "browser-use": true,
      "unknown-setting": "不要保存",
      "debug-mode": { enabled: true },
    });

    expect(defaults["show-tips"]).toBe(true);
    expect(values["show-tips"]).toBe(false);
    expect(values.theme).toBe("奶油绿");
    expect(values["browser-use"]).toBe(true);
    expect(values["unknown-setting"]).toBeUndefined();
    expect(values["debug-mode"]).toBe(false);
  });

  it("extracts the saved language for app startup", () => {
    expect(getPersistedLocalePreference({ language: "en-US" })).toBe("en-US");
    expect(getPersistedLocalePreference({ language: "system" })).toBe("system");
    expect(getPersistedLocalePreference({ language: "not-a-locale" })).toBe(
      undefined,
    );
    expect(getPersistedLocalePreference(undefined)).toBeUndefined();
  });
});
