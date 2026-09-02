import type { OfficialCommand } from "@kiss-worker/protocol";
import type {
  CommandDispatchPort,
  CommandDispatchResult,
  ContextCommand,
  ContextCommandPort,
  ModelCommand,
  ModelCommandPort,
  McpCommand,
  McpCommandPort,
  SettingsCommand,
  SettingsCommandPort,
  ScheduledCommand,
  ScheduledCommandPort,
  RemoteCommand,
  RemoteCommandPort,
  SystemCommand,
  SystemCommandPort,
  SessionCommand,
  SessionCommandPort,
} from "./command-ports.js";

export class CommandDispatcher implements CommandDispatchPort {
  readonly #sessionCommands: SessionCommandPort;
  readonly #settingsCommands: SettingsCommandPort;
  readonly #scheduledCommands: ScheduledCommandPort | undefined;
  readonly #systemCommands: SystemCommandPort | undefined;
  readonly #remoteCommands: RemoteCommandPort | undefined;
  readonly #modelCommands: ModelCommandPort;
  readonly #mcpCommands: McpCommandPort | undefined;
  readonly #contextCommands: ContextCommandPort | undefined;

  constructor(
    sessionCommands: SessionCommandPort,
    settingsCommands: SettingsCommandPort,
    modelCommands: ModelCommandPort,
    mcpCommands?: McpCommandPort,
    contextCommands?: ContextCommandPort,
    scheduledCommands?: ScheduledCommandPort,
    systemCommands?: SystemCommandPort,
    remoteCommands?: RemoteCommandPort,
  ) {
    this.#sessionCommands = sessionCommands;
    this.#settingsCommands = settingsCommands;
    this.#modelCommands = modelCommands;
    this.#mcpCommands = mcpCommands;
    this.#contextCommands = contextCommands;
    this.#scheduledCommands = scheduledCommands;
    this.#systemCommands = systemCommands;
    this.#remoteCommands = remoteCommands;
  }

  dispatch(
    command: OfficialCommand,
  ): Promise<CommandDispatchResult<OfficialCommand>> {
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
    if (command.type.startsWith("scheduled-task.")) {
      if (!this.#scheduledCommands)
        throw new Error("Scheduled task management unavailable");
      return this.#scheduledCommands.dispatch(command as ScheduledCommand);
    }
    if (command.type.startsWith("system.")) {
      if (!this.#systemCommands)
        throw new Error("System operations unavailable");
      return this.#systemCommands.dispatch(command as SystemCommand);
    }
    if (command.type.startsWith("remote.")) {
      if (!this.#remoteCommands)
        throw new Error("Remote device management unavailable");
      return this.#remoteCommands.dispatch(command as RemoteCommand);
    }
    if (command.type.startsWith("mcp.")) {
      if (!this.#mcpCommands) throw new Error("MCP management unavailable");
      return this.#mcpCommands.dispatch(command as McpCommand);
    }
    if (command.type.startsWith("context.")) {
      if (!this.#contextCommands)
        throw new Error("Context management unavailable");
      return this.#contextCommands.dispatch(command as ContextCommand);
    }
    throw new Error(`Unknown command type: ${command.type}`);
  }
}
