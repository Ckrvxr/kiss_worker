import type {
  CommandDispatchResult,
  SessionCommand,
  SessionCommandPort,
} from "./command-ports.js";
import type { SessionCommandTarget } from "./session-ports.js";

export class SessionCommandHandler implements SessionCommandPort {
  readonly #sessionService: SessionCommandTarget;

  constructor(sessionService: SessionCommandTarget) {
    this.#sessionService = sessionService;
  }

  async dispatch(
    command: SessionCommand,
  ): Promise<CommandDispatchResult<SessionCommand>> {
    switch (command.type) {
      case "session.create":
        return await this.#sessionService.createSession({
          sessionId: command.sessionId,
          title: command.title,
          cwd: command.cwd,
          prompt: command.prompt,
          provider: command.provider,
          model: command.model,
          thinkingLevel: command.thinkingLevel,
        });
      case "session.open":
        return await this.#sessionService.openSession({
          sessionId: command.sessionId,
          cwd: command.cwd,
          provider: command.provider,
          model: command.model,
          thinkingLevel: command.thinkingLevel,
        });
      case "session.prompt.enqueue":
        return {
          ok: true,
          dispatch: await this.#sessionService.prompt(
            command.sessionId,
            command.turnId,
            command.message,
            command.mode,
          ),
        };
      case "session.prompt.delete":
        await this.#sessionService.deletePrompt(
          command.sessionId,
          command.turnId,
        );
        return { ok: true };
      case "session.abort":
        await this.#sessionService.abort(command.sessionId);
        return { ok: true };
      case "session.mark-read":
        await this.#sessionService.markRead(command.sessionId, command.turnId);
        return { ok: true };
      case "session.delete":
        await this.#sessionService.deleteSession(command.sessionId);
        return { ok: true };
      case "session.runtime.update":
        await this.#sessionService.updateRuntime(
          command.sessionId,
          command.provider,
          command.model,
          command.thinkingLevel,
        );
        return { ok: true };
      default:
        throw new Error("Unknown session command");
    }
  }
}
