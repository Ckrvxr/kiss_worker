import type { SettingsCommand, SettingsCommandPort } from "./command-ports.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { SessionSettingsTarget } from "./session-ports.js";
import type { SkillCatalogService } from "./skill-catalog-service.js";
import type { SettingsStore } from "./storage-ports.js";

export class SettingsCommandHandler implements SettingsCommandPort {
  readonly #settings: SettingsStore;
  readonly #sessionService: SessionSettingsTarget;
  readonly #broadcaster: EventBroadcaster;
  readonly #skillCatalogService: SkillCatalogService | undefined;

  constructor(
    settings: SettingsStore,
    sessionService: SessionSettingsTarget,
    broadcaster: EventBroadcaster,
    skillCatalogService?: SkillCatalogService,
  ) {
    this.#settings = settings;
    this.#sessionService = sessionService;
    this.#broadcaster = broadcaster;
    this.#skillCatalogService = skillCatalogService;
  }

  async dispatch(command: SettingsCommand): Promise<unknown> {
    switch (command.type) {
      case "settings.update":
        return this.#updateSettings(command.settings);
      case "skill.set-enabled":
        return await this.#setSkillEnabled(command.skillId, command.enabled);
      default:
        throw new Error("Unknown settings command");
    }
  }

  #updateSettings(settings: Record<string, string | boolean>): { ok: true } {
    const now = new Date().toISOString();
    for (const [key, value] of Object.entries(settings)) {
      this.#settings.setSetting(key, value, now);
    }
    const storedSettings = this.#settings.getAllSettings();
    this.#sessionService.updateBuiltinTools(storedSettings);
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "settings.updated",
      payload: storedSettings,
    });
    return { ok: true };
  }

  async #setSkillEnabled(skillId: string, enabled: boolean): Promise<unknown> {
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
