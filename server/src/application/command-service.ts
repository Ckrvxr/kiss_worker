import { createHash } from "node:crypto";
import type {
  CommandEnvelope,
  CommandReceipt,
  OfficialCommand,
} from "@kiss-worker/protocol";
import type { AppDatabase } from "../storage/database.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type { SessionService } from "./session-service.js";
import type { ModelController } from "../pi/model-controller.js";
import type { SkillCatalogService } from "./skill-catalog-service.js";

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

type VolatileCommandResult = {
  kind: "volatile";
  value: unknown;
};

function isVolatileCommandResult(
  value: unknown,
): value is VolatileCommandResult {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as VolatileCommandResult).kind === "volatile"
  );
}

export class CommandService {
  readonly #database: AppDatabase;
  readonly #sessionService: SessionService;
  readonly #modelController: ModelController | undefined;
  readonly #skillCatalogService: SkillCatalogService | undefined;
  readonly #broadcaster: EventBroadcaster;
  readonly #pendingPrompts = new Map<
    string,
    { resolve: (val: string) => void; reject: (err: Error) => void }
  >();

  constructor(
    database: AppDatabase,
    sessionService: SessionService,
    broadcaster: EventBroadcaster,
    modelController?: ModelController,
    skillCatalogService?: SkillCatalogService,
  ) {
    this.#database = database;
    this.#sessionService = sessionService;
    this.#broadcaster = broadcaster;
    this.#modelController = modelController;
    this.#skillCatalogService = skillCatalogService;
  }

  async execute(envelope: CommandEnvelope): Promise<CommandReceipt> {
    const { clientCommandId, command } = envelope;
    const now = new Date().toISOString();
    const payloadHash = hashPayload(command);

    const claim = this.#database.claimCommand(
      clientCommandId,
      payloadHash,
      now,
    );
    if (claim.kind === "conflict") {
      return {
        clientCommandId,
        state: "failed",
        acceptedRevision: this.#broadcaster.stateRevision,
        error: {
          code: "CONFLICT",
          message: "clientCommandId reuse with differing command payload",
        },
      };
    }

    if (claim.kind === "duplicate") {
      const stored = this.#database.getCommandReceipt(clientCommandId);
      if (stored?.status === "succeeded") {
        if (command.type === "model.provider.get_api_key") {
          return {
            clientCommandId,
            state: "failed",
            acceptedRevision: this.#broadcaster.stateRevision,
            error: {
              code: "COMMAND_FAILED",
              message: "读取 API Key 的请求已失效，请重新请求。",
            },
          };
        }
        return {
          clientCommandId,
          state: "succeeded",
          acceptedRevision: this.#broadcaster.stateRevision,
          result: stored.resultJson ? JSON.parse(stored.resultJson) : undefined,
        };
      }
      if (stored?.status === "failed") {
        return {
          clientCommandId,
          state: "failed",
          acceptedRevision: this.#broadcaster.stateRevision,
          error: {
            code: "COMMAND_FAILED",
            message: "Previous command execution failed",
          },
        };
      }
      if (stored?.status === "unknown") {
        return {
          clientCommandId,
          state: "unknown",
          acceptedRevision: this.#broadcaster.stateRevision,
          error: {
            code: "COMMAND_INDETERMINATE",
            message: "Command execution state cannot be proven",
          },
        };
      }
      return {
        clientCommandId,
        state: "accepted",
        acceptedRevision: this.#broadcaster.stateRevision,
      };
    }

    try {
      const dispatched = await this.#dispatch(command);
      const volatile = isVolatileCommandResult(dispatched);
      const result = volatile ? dispatched.value : dispatched;
      this.#database.completeCommand(
        clientCommandId,
        "succeeded",
        volatile ? undefined : result,
        new Date().toISOString(),
      );
      return {
        clientCommandId,
        state: "succeeded",
        acceptedRevision: this.#broadcaster.stateRevision,
        result,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#database.completeCommand(
        clientCommandId,
        "failed",
        { error: message },
        new Date().toISOString(),
      );
      return {
        clientCommandId,
        state: "failed",
        acceptedRevision: this.#broadcaster.stateRevision,
        error: {
          code: "EXECUTION_ERROR",
          message,
        },
      };
    }
  }

  async #dispatch(command: OfficialCommand): Promise<unknown> {
    switch (command.type) {
      case "session.create": {
        return await this.#sessionService.createSession({
          sessionId: command.sessionId,
          title: command.title,
          cwd: command.cwd,
          prompt: command.prompt,
          provider: command.provider,
          model: command.model,
          thinkingLevel: command.thinkingLevel,
        });
      }
      case "session.open": {
        return await this.#sessionService.openSession({
          sessionId: command.sessionId,
          cwd: command.cwd,
          provider: command.provider,
          model: command.model,
          thinkingLevel: command.thinkingLevel,
        });
      }
      case "session.prompt.enqueue": {
        await this.#sessionService.prompt(
          command.sessionId,
          command.turnId,
          command.message,
        );
        return { ok: true };
      }
      case "session.abort": {
        await this.#sessionService.abort(command.sessionId);
        return { ok: true };
      }
      case "session.mark-read": {
        await this.#sessionService.markRead(command.sessionId, command.turnId);
        return { ok: true };
      }
      case "session.delete": {
        await this.#sessionService.deleteSession(command.sessionId);
        return { ok: true };
      }
      case "session.runtime.update": {
        await this.#sessionService.updateRuntime(
          command.sessionId,
          command.provider,
          command.model,
          command.thinkingLevel,
        );
        return { ok: true };
      }
      case "settings.update": {
        const now = new Date().toISOString();
        for (const [key, value] of Object.entries(command.settings)) {
          this.#database.setSetting(key, value, now);
        }
        const settings = this.#database.getAllSettings();
        this.#sessionService.updateBuiltinTools(settings);
        this.#broadcaster.incrementRevision();
        this.#broadcaster.broadcast({
          type: "settings.updated",
          payload: settings,
        });
        return { ok: true };
      }
      case "skill.set-enabled": {
        if (!this.#skillCatalogService)
          throw new Error("Skill management unavailable");
        const previousEnabled = this.#skillCatalogService.getEnabled(
          command.skillId,
        );
        this.#skillCatalogService.setEnabled(command.skillId, command.enabled);
        try {
          await this.#sessionService.reloadSkills();
        } catch (error) {
          this.#skillCatalogService.setEnabled(
            command.skillId,
            previousEnabled,
          );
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
      case "model.catalog.refresh": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.refresh(command.providerId);
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.add_builtin": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.addBuiltinProvider(
          command.providerId,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.delete_builtin": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.deleteBuiltinProvider(
          command.providerId,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.set_api_key": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.setProviderApiKey(
          command.providerId,
          command.apiKey,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.get_api_key": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        return {
          kind: "volatile",
          value: await this.#modelController.getProviderApiKey(
            command.providerId,
          ),
        } satisfies VolatileCommandResult;
      }
      case "model.provider.get_api_key_length": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        return await this.#modelController.getProviderApiKeyLength(
          command.providerId,
        );
      }
      case "model.provider.login": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.loginProvider(
          command.providerId,
          (promptValue) => {
            const promptId = `prompt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            this.#broadcaster.broadcast({
              type: "model.auth_prompt",
              payload: {
                requestId: command.providerId,
                promptId,
                prompt: promptValue,
              },
            });
            return new Promise<string>((resolve, reject) => {
              this.#pendingPrompts.set(promptId, { resolve, reject });
            });
          },
          (event) => {
            this.#broadcaster.broadcast({
              type: "model.auth_event",
              payload: {
                requestId: command.providerId,
                event,
              },
            });
          },
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.logout": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.logoutProvider(
          command.providerId,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.save_custom": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.saveCustomProvider(
          command.config,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.delete_custom": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.deleteCustomProvider(
          command.providerId,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.set_enabled": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.setProviderEnabled(
          command.providerId,
          command.enabled,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.set_order": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.setProviderOrder(
          command.providerIds,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.provider.set_model_order": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.setModelOrder(
          command.providerId,
          command.mode,
          command.manual,
          command.automatic,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.save_model": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.saveModel(command.config);
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.delete_model": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.deleteModel(
          command.providerId,
          command.modelId,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.set_model_enabled": {
        if (!this.#modelController) throw new Error("Model access unavailable");
        const catalog = await this.#modelController.setModelEnabled(
          command.providerId,
          command.modelId,
          command.enabled,
        );
        this.#broadcaster.broadcast({
          type: "model.catalog.updated",
          payload: catalog,
        });
        return catalog;
      }
      case "model.auth_prompt_response": {
        const pending = this.#pendingPrompts.get(command.promptId);
        if (pending) {
          this.#pendingPrompts.delete(command.promptId);
          if (command.cancelled) pending.reject(new Error("Prompt cancelled"));
          else pending.resolve(command.value ?? "");
        }
        return { ok: true };
      }
      default:
        throw new Error(`Unknown command type: ${(command as any).type}`);
    }
  }
}
