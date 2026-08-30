import { describe, expect, it } from "vitest";
import {
  defaultSettingsEntryId,
  filterSettingsGroups,
  flattenSettingsEntries,
  findSettingsEntry,
  getVisiblePiBuiltinTools,
  settingsGroups,
} from "../src/ui/features/settings/settings-data";
import {
  createDefaultSettingsValues,
  createSettingsValues,
  getPersistedLocalePreference,
  getStartupSessionPreference,
  getStartupWindowModePreference,
  resolveStartupRoute,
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
        "combos",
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

  it("filters entries by group and entry without turning 连招 presets into navigation", () => {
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

  it("keeps only the planned general and appearance controls", () => {
    const uiEntries = settingsGroups.find(
      (group) => group.id === "ui",
    )?.entries;
    const general = uiEntries?.find((entry) => entry.id === "general");
    const appearance = uiEntries?.find((entry) => entry.id === "appearance");

    expect(general?.controls.map((control) => control.id)).toEqual([
      "language",
      "startup-window-mode",
      "startup-session",
    ]);
    expect(general?.panel).toBe("app-update");
    expect(appearance?.controls.map((control) => control.id)).toEqual([
      "theme",
      "show-tips",
    ]);
    expect(
      appearance?.sections?.flatMap((section) =>
        section.controls.map((control) => control.id),
      ),
    ).toEqual(["message-density"]);
  });

  it("marks deferred settings entries as development placeholders", () => {
    const deferredIds = [
      "behavior",
      "tray",
      "reverse-proxy",
      "prompts",
      "analysis",
      "migration-repair",
      "feedback",
    ];

    for (const id of deferredIds) {
      expect(findSettingsEntry(id)).toEqual(
        expect.objectContaining({ status: "development" }),
      );
    }
  });

  it("keeps 连招 presets on the 连招 page instead of the navigation tree", () => {
    const combos = settingsGroups
      .find((group) => group.id === "power")
      ?.entries.find((entry) => entry.id === "combos");

    expect(combos?.children).toBeUndefined();
    expect(combos?.controls).toEqual([]);
    expect(combos?.presets?.map((preset) => preset.id)).toEqual([
      "browser-use",
      "computer-use",
      "web-search",
      "paper-search",
      "ast-grep",
    ]);
  });

  it("lists every Pi built-in tool with Pi's default enabled state", () => {
    const tools = findSettingsEntry("mcp");

    expect(tools?.controls.map((control) => control.id)).toEqual([
      "pi-tool-read",
      "pi-tool-write",
      "pi-tool-edit",
      "pi-tool-bash",
      "pi-tool-ls",
      "pi-tool-grep",
      "pi-tool-find",
      "pi-tool-powershell",
    ]);

    const defaults = createDefaultSettingsValues(settingsGroups);
    expect(tools?.controls.map((control) => defaults[control.id])).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it("hides PowerShell from the tools page on macOS", () => {
    expect(
      getVisiblePiBuiltinTools("MacIntel Macintosh").map((tool) => tool.name),
    ).toEqual(["read", "write", "edit", "bash", "ls", "grep", "find"]);
    expect(
      getVisiblePiBuiltinTools("Linux x86_64").map((tool) => tool.name),
    ).toContain("powershell");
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

  it("restores legacy string booleans for toggle controls", () => {
    const values = createSettingsValues(settingsGroups, {
      "pi-tool-grep": "true",
      "pi-tool-bash": "false",
    });

    expect(values["pi-tool-grep"]).toBe(true);
    expect(values["pi-tool-bash"]).toBe(false);
  });

  it("extracts the saved language for app startup", () => {
    expect(getPersistedLocalePreference({ language: "en-US" })).toBe("en-US");
    expect(getPersistedLocalePreference({ language: "system" })).toBe("system");
    expect(getPersistedLocalePreference({ language: "not-a-locale" })).toBe(
      undefined,
    );
    expect(getPersistedLocalePreference(undefined)).toBeUndefined();
  });

  it("uses safe cold-start defaults and resolves the last session to Home when needed", () => {
    const defaults = createDefaultSettingsValues(settingsGroups);

    expect(defaults["startup-window-mode"]).toBe("default");
    expect(defaults["startup-session"]).toBe("new-session");
    expect(getStartupWindowModePreference(defaults)).toBe("default");
    expect(getStartupWindowModePreference({})).toBe("default");
    expect(
      getStartupWindowModePreference({ "startup-window-mode": "bad" }),
    ).toBe("default");
    expect(
      getStartupSessionPreference({ "startup-session": "last-session" }),
    ).toBe("last-session");
    expect(getStartupSessionPreference({})).toBe("new-session");

    expect(
      resolveStartupRoute("last-session", [{ id: "recent-session" }]),
    ).toEqual({ name: "conversation", sessionId: "recent-session" });
    expect(resolveStartupRoute("last-session", [])).toEqual({ name: "home" });
    expect(
      resolveStartupRoute("new-session", [{ id: "recent-session" }]),
    ).toEqual({ name: "home" });
  });
});
