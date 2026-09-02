import type {
  CommandDispatchResult,
  SettingsCommand,
  SettingsCommandPort,
} from "./command-ports.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { SessionSettingsTarget } from "./session-ports.js";
import type { SkillCatalogService } from "./skill-catalog-service.js";
import type { SettingsStore } from "./storage-ports.js";
import type { SkillCatalog } from "@kiss-worker/protocol";

type SettingValidator = (value: string | boolean) => boolean;

const oneOf =
  (values: readonly string[]): SettingValidator =>
  (value): boolean =>
    typeof value === "string" && values.includes(value);

const booleanOnly: SettingValidator = (value) => typeof value === "boolean";

const knownSettingValidators: Readonly<Record<string, SettingValidator>> = {
  language: oneOf(["system", "zh-CN", "en-US"]),
  "startup-window-mode": oneOf(["restore-last", "default"]),
  "startup-session": oneOf(["new-session", "last-session"]),
  "launch-at-login": booleanOnly,
  "smart-suggestions": booleanOnly,
  animations: booleanOnly,
  theme: oneOf(["creamGreen", "system", "奶油绿", "跟随系统", "dark"]),
  "show-tips": booleanOnly,
  "start-page": oneOf(["home", "last-session"]),
  "welcome-message": booleanOnly,
  "sidebar-width": oneOf(["compact", "default", "wide"]),
  "sidebar-search": booleanOnly,
  "message-density": oneOf(["comfortable", "compact", "舒适", "紧凑"]),
  "auto-scroll": booleanOnly,
  "show-execution": booleanOnly,
  "tray-icon": booleanOnly,
  "tray-preview": booleanOnly,
  "proxy-url": (value) =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 2048,
  "proxy-enabled": booleanOnly,
  "remote-enabled": booleanOnly,
  "easytier-ip": (value) => typeof value === "string" && value.length <= 64,
  "easytier-network-name": (value) =>
    typeof value === "string" && value.trim().length <= 128,
  "easytier-peers": (value) =>
    typeof value === "string" && value.length <= 16_384,
  "remote-port": (value) =>
    typeof value === "string" &&
    /^\d{1,5}$/.test(value) &&
    Number(value) >= 1 &&
    Number(value) <= 65_535,
  "log-level": oneOf(["standard", "verbose", "标准", "详细"]),
  "debug-mode": booleanOnly,
};

export class SettingsCommandHandler implements SettingsCommandPort {
  readonly #settings: SettingsStore;
  readonly #sessionService: SessionSettingsTarget;
  readonly #broadcaster: EventBroadcaster;
  readonly #skillCatalogService: SkillCatalogService | undefined;
  readonly #onSettingsUpdated: (() => void | Promise<void>) | undefined;

  constructor(
    settings: SettingsStore,
    sessionService: SessionSettingsTarget,
    broadcaster: EventBroadcaster,
    skillCatalogService?: SkillCatalogService,
    onSettingsUpdated?: () => void | Promise<void>,
  ) {
    this.#settings = settings;
    this.#sessionService = sessionService;
    this.#broadcaster = broadcaster;
    this.#skillCatalogService = skillCatalogService;
    this.#onSettingsUpdated = onSettingsUpdated;
  }

  async dispatch(
    command: SettingsCommand,
  ): Promise<CommandDispatchResult<SettingsCommand>> {
    switch (command.type) {
      case "settings.update":
        return await this.#updateSettings(command.settings);
      case "skill.set-enabled":
        return await this.#setSkillEnabled(command.skillId, command.enabled);
      default:
        throw new Error("Unknown settings command");
    }
  }

  async #updateSettings(
    settings: Record<string, string | boolean>,
  ): Promise<{ ok: true }> {
    const now = new Date().toISOString();
    for (const [key, value] of Object.entries(settings)) {
      const validator = knownSettingValidators[key];
      if (validator && !validator(value)) continue;
      this.#settings.setSetting(key, value, now);
    }
    const storedSettings = this.#settings.getAllSettings();
    this.#sessionService.updateBuiltinTools(storedSettings);
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "settings.updated",
      payload: storedSettings,
    });
    await this.#onSettingsUpdated?.();
    return { ok: true };
  }

  async #setSkillEnabled(
    skillId: string,
    enabled: boolean,
  ): Promise<SkillCatalog> {
    if (!this.#skillCatalogService)
      throw new Error("Skill management unavailable");
    const previousEnabled = this.#skillCatalogService.getEnabled(skillId);
    this.#skillCatalogService.setEnabled(skillId, enabled);
    try {
      await this.#sessionService.reloadSkills();
    } catch (error) {
      this.#skillCatalogService.setEnabled(skillId, previousEnabled);
      throw error;
    }
    const catalog = this.#skillCatalogService.catalog();
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "skills.updated",
      payload: catalog,
    });
    return catalog;
  }
}
