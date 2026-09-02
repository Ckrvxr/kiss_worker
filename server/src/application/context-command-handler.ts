import type {
  CommandDispatchResult,
  ContextCommand,
  ContextCommandPort,
} from "./command-ports.js";
import type { ContextManagementPort } from "./context-service.js";

export class ContextCommandHandler implements ContextCommandPort {
  readonly #context: ContextManagementPort;

  constructor(context: ContextManagementPort) {
    this.#context = context;
  }

  async dispatch(
    command: ContextCommand,
  ): Promise<CommandDispatchResult<ContextCommand>> {
    switch (command.type) {
      case "context.update-agents":
        await this.#context.updateAgents(command.content);
        break;
      case "context.update-system-prompt":
        await this.#context.updateSystemPrompt(command.content);
        break;
      case "context.update-prompt-module":
        await this.#context.updatePromptModule(
          command.moduleId,
          command.content,
        );
        break;
      case "context.restore-prompt-module":
        await this.#context.restorePromptModule(command.moduleId);
        break;
      case "context.restore-all-prompt-modules":
        await this.#context.restoreAllPromptModules();
        break;
      default:
        throw new Error("Unknown context command");
    }
    return { kind: "volatile", value: { ok: true } };
  }
}
