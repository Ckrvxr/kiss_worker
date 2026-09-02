import type { AgentModelCatalog } from "@kiss-worker/protocol";
import type {
  CommandDispatchResult,
  ModelCommand,
  ModelCommandPort,
  VolatileCommandResult,
} from "./command-ports.js";
import type { EventBroadcaster } from "./event-broadcaster.js";
import type {
  ModelManagementPort,
  ProviderAuthPrompt,
} from "./model-management-port.js";

export class ModelCommandHandler implements ModelCommandPort {
  readonly #modelAccess: ModelManagementPort | undefined;
  readonly #broadcaster: EventBroadcaster;
  readonly #pendingPrompts = new Map<
    string,
    { resolve: (value: string) => void; reject: (error: Error) => void }
  >();

  constructor(
    modelAccess: ModelManagementPort | undefined,
    broadcaster: EventBroadcaster,
  ) {
    this.#broadcaster = broadcaster;
    this.#modelAccess = modelAccess;
  }

  async dispatch(
    command: ModelCommand,
  ): Promise<CommandDispatchResult<ModelCommand>> {
    switch (command.type) {
      case "model.catalog.refresh":
        return this.#broadcastCatalog(
          await this.#controller().refresh(command.providerId),
        );
      case "model.provider.add_builtin":
        return this.#broadcastCatalog(
          await this.#controller().addBuiltinProvider(command.providerId),
        );
      case "model.provider.delete_builtin":
        return this.#broadcastCatalog(
          await this.#controller().deleteBuiltinProvider(command.providerId),
        );
      case "model.provider.set_api_key":
        return this.#broadcastCatalog(
          await this.#controller().setProviderApiKey(
            command.providerId,
            command.apiKey,
          ),
        );
      case "model.provider.get_api_key":
        return {
          kind: "volatile",
          value: await this.#controller().getProviderApiKey(command.providerId),
        } satisfies VolatileCommandResult<string | undefined>;
      case "model.provider.get_api_key_length":
        return await this.#controller().getProviderApiKeyLength(
          command.providerId,
        );
      case "model.provider.login":
        return this.#broadcastCatalog(
          await this.#controller().loginProvider(
            command.providerId,
            (promptValue) =>
              this.#waitForAuthPrompt(command.providerId, promptValue),
            (event) => {
              this.#broadcaster.broadcast({
                type: "model.auth_event",
                payload: {
                  requestId: command.providerId,
                  event,
                },
              });
            },
          ),
        );
      case "model.provider.logout":
        return this.#broadcastCatalog(
          await this.#controller().logoutProvider(command.providerId),
        );
      case "model.provider.save_custom":
        return this.#broadcastCatalog(
          await this.#controller().saveCustomProvider(command.config),
        );
      case "model.provider.delete_custom":
        return this.#broadcastCatalog(
          await this.#controller().deleteCustomProvider(command.providerId),
        );
      case "model.provider.set_enabled":
        return this.#broadcastCatalog(
          await this.#controller().setProviderEnabled(
            command.providerId,
            command.enabled,
          ),
        );
      case "model.provider.set_order":
        return this.#broadcastCatalog(
          await this.#controller().setProviderOrder(command.providerIds),
        );
      case "model.provider.set_model_order":
        return this.#broadcastCatalog(
          await this.#controller().setModelOrder(
            command.providerId,
            command.mode,
            command.manual,
            command.automatic,
          ),
        );
      case "model.save_model":
        return this.#broadcastCatalog(
          await this.#controller().saveModel(command.config),
        );
      case "model.delete_model":
        return this.#broadcastCatalog(
          await this.#controller().deleteModel(
            command.providerId,
            command.modelId,
          ),
        );
      case "model.set_model_enabled":
        return this.#broadcastCatalog(
          await this.#controller().setModelEnabled(
            command.providerId,
            command.modelId,
            command.enabled,
          ),
        );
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
        throw new Error("Unknown model command");
    }
  }

  #controller(): ModelManagementPort {
    if (!this.#modelAccess) throw new Error("Model access unavailable");
    return this.#modelAccess;
  }

  #broadcastCatalog(catalog: AgentModelCatalog): AgentModelCatalog {
    this.#broadcaster.broadcast({
      type: "model.catalog.updated",
      payload: catalog,
    });
    return catalog;
  }

  #waitForAuthPrompt(
    requestId: string,
    prompt: ProviderAuthPrompt,
  ): Promise<string> {
    const promptId = `prompt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.#broadcaster.broadcast({
      type: "model.auth_prompt",
      payload: {
        requestId,
        promptId,
        prompt,
      },
    });
    return new Promise<string>((resolve, reject) => {
      this.#pendingPrompts.set(promptId, { resolve, reject });
    });
  }
}
