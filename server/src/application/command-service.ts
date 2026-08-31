import { createHash } from "node:crypto";
import type { CommandEnvelope, CommandReceipt } from "@kiss-worker/protocol";
import type {
  CommandDispatchPort,
  CommandExecutionPort,
  CommandReceiptStore,
  CommandRevisionSource,
} from "./command-ports.js";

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

export class CommandService implements CommandExecutionPort {
  readonly #receipts: CommandReceiptStore;
  readonly #dispatcher: CommandDispatchPort;
  readonly #revisionSource: CommandRevisionSource;

  constructor(
    receipts: CommandReceiptStore,
    dispatcher: CommandDispatchPort,
    revisionSource: CommandRevisionSource,
  ) {
    this.#receipts = receipts;
    this.#dispatcher = dispatcher;
    this.#revisionSource = revisionSource;
  }

  async execute(envelope: CommandEnvelope): Promise<CommandReceipt> {
    const { clientCommandId, command } = envelope;
    const now = new Date().toISOString();
    const payloadHash = hashPayload(command);

    const claim = this.#receipts.claimCommand(
      clientCommandId,
      payloadHash,
      now,
    );
    if (claim.kind === "conflict") {
      return {
        clientCommandId,
        state: "failed",
        acceptedRevision: this.#revisionSource.stateRevision,
        error: {
          code: "CONFLICT",
          message: "clientCommandId reuse with differing command payload",
        },
      };
    }

    if (claim.kind === "duplicate") {
      const stored = this.#receipts.getCommandReceipt(clientCommandId);
      if (stored?.status === "succeeded") {
        if (command.type === "model.provider.get_api_key") {
          return {
            clientCommandId,
            state: "failed",
            acceptedRevision: this.#revisionSource.stateRevision,
            error: {
              code: "COMMAND_FAILED",
              message: "读取 API Key 的请求已失效，请重新请求。",
            },
          };
        }
        return {
          clientCommandId,
          state: "succeeded",
          acceptedRevision: this.#revisionSource.stateRevision,
          result: stored.resultJson ? JSON.parse(stored.resultJson) : undefined,
        };
      }
      if (stored?.status === "failed") {
        return {
          clientCommandId,
          state: "failed",
          acceptedRevision: this.#revisionSource.stateRevision,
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
          acceptedRevision: this.#revisionSource.stateRevision,
          error: {
            code: "COMMAND_INDETERMINATE",
            message: "Command execution state cannot be proven",
          },
        };
      }
      return {
        clientCommandId,
        state: "accepted",
        acceptedRevision: this.#revisionSource.stateRevision,
      };
    }

    try {
      const dispatched = await this.#dispatcher.dispatch(command);
      const volatile = isVolatileCommandResult(dispatched);
      const result = volatile ? dispatched.value : dispatched;
      this.#receipts.completeCommand(
        clientCommandId,
        "succeeded",
        volatile ? undefined : result,
        new Date().toISOString(),
      );
      return {
        clientCommandId,
        state: "succeeded",
        acceptedRevision: this.#revisionSource.stateRevision,
        result,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#receipts.completeCommand(
        clientCommandId,
        "failed",
        { error: message },
        new Date().toISOString(),
      );
      return {
        clientCommandId,
        state: "failed",
        acceptedRevision: this.#revisionSource.stateRevision,
        error: {
          code: "EXECUTION_ERROR",
          message,
        },
      };
    }
  }
}
