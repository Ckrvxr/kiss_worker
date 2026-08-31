import type { OfficialCommand } from "@kiss-worker/protocol";
import type {
  CommandDispatchPort,
  ModelCommand,
  ModelCommandPort,
  SettingsCommand,
  SettingsCommandPort,
  SessionCommand,
  SessionCommandPort,
} from "./command-ports.js";

export class CommandDispatcher implements CommandDispatchPort {
  readonly #sessionCommands: SessionCommandPort;
  readonly #settingsCommands: SettingsCommandPort;
  readonly #modelCommands: ModelCommandPort;

  constructor(
    sessionCommands: SessionCommandPort,
    settingsCommands: SettingsCommandPort,
    modelCommands: ModelCommandPort,
  ) {
    this.#sessionCommands = sessionCommands;
    this.#settingsCommands = settingsCommands;
    this.#modelCommands = modelCommands;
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
    throw new Error(`Unknown command type: ${command.type}`);
  }
}
