import type { OfficialCommand } from "@kiss-worker/protocol";
import type {
  CommandDispatchPort,
  ModelCommand,
  ModelCommandPort,
  McpCommand,
  McpCommandPort,
  SettingsCommand,
  SettingsCommandPort,
  SessionCommand,
  SessionCommandPort,
} from "./command-ports.js";

export class CommandDispatcher implements CommandDispatchPort {
  readonly #sessionCommands: SessionCommandPort;
  readonly #settingsCommands: SettingsCommandPort;
  readonly #modelCommands: ModelCommandPort;
  readonly #mcpCommands: McpCommandPort | undefined;

  constructor(
    sessionCommands: SessionCommandPort,
    settingsCommands: SettingsCommandPort,
    modelCommands: ModelCommandPort,
    mcpCommands?: McpCommandPort,
  ) {
    this.#sessionCommands = sessionCommands;
    this.#settingsCommands = settingsCommands;
    this.#modelCommands = modelCommands;
    this.#mcpCommands = mcpCommands;
  }

  dispatch(command: OfficialCommand): Promise<unknown> {
    if (command.type.startsWith("session.")) {
      return this.#sessionCommands.dispatch(command as SessionCommand);
    }
    if (
      command.type === "settings.update" ||
      command.type === "skill.set-enabled"
    ) {
      return this.#settingsCommands.dispatch(command as SettingsCommand);
    }
    if (command.type.startsWith("model.")) {
      return this.#modelCommands.dispatch(command as ModelCommand);
    }
    if (command.type.startsWith("mcp.")) {
      if (!this.#mcpCommands) throw new Error("MCP management unavailable");
      return this.#mcpCommands.dispatch(command as McpCommand);
    }
    throw new Error(`Unknown command type: ${command.type}`);
  }
}
