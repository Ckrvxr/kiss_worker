import { createHash } from "node:crypto";
import type {
  CommandEnvelope,
  CommandReceipt,
  OfficialCommand,
} from "@kiss-worker/protocol";
import { AppError } from "../errors.js";
import type {
  CommandDispatchPort,
  CommandDispatchResult,
  CommandExecutionPort,
  CommandReceiptStore,
  CommandRevisionSource,
} from "./command-ports.js";

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

type DispatchResult = CommandDispatchResult<OfficialCommand>;

type VolatileDispatchResult = Extract<DispatchResult, { kind: "volatile" }>;

function isVolatileCommandResult(
  value: DispatchResult,
): value is VolatileDispatchResult {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    "kind" in value &&
    value.kind === "volatile"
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

  getReceipt(clientCommandId: string): CommandReceipt | undefined {
    const stored = this.#receipts.getCommandReceipt(clientCommandId);
    if (!stored) return undefined;

    const stateRevision = this.#revisionSource.stateRevision;
    if (stored.status === "accepted") {
      return { clientCommandId, status: "accepted", stateRevision };
    }
    if (stored.status === "succeeded") {
      return {
        clientCommandId,
        status: "succeeded",
        stateRevision,
        ...(stored.resultJson ? { result: JSON.parse(stored.resultJson) } : {}),
      };
    }
    if (stored.status === "unknown") {
      return {
        clientCommandId,
        status: "unknown",
        stateRevision,
        error: {
          code: "COMMAND_INDETERMINATE",
          message: "Command execution state cannot be proven",
        },
      };
    }
    return {
      clientCommandId,
      status: "failed",
      stateRevision,
      error: {
        code: "COMMAND_FAILED",
        message: "Command execution failed",
      },
    };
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
        status: "failed",
        stateRevision: this.#revisionSource.stateRevision,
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
            status: "failed",
            stateRevision: this.#revisionSource.stateRevision,
            error: {
              code: "COMMAND_FAILED",
              message: "读取 API Key 的请求已失效，请重新请求。",
            },
          };
        }
        return {
          clientCommandId,
          status: "succeeded",
          stateRevision: this.#revisionSource.stateRevision,
          result: stored.resultJson ? JSON.parse(stored.resultJson) : undefined,
        };
      }
      if (stored?.status === "failed") {
        return {
          clientCommandId,
          status: "failed",
          stateRevision: this.#revisionSource.stateRevision,
          error: {
            code: "COMMAND_FAILED",
            message: "Previous command execution failed",
          },
        };
      }
      if (stored?.status === "unknown") {
        return {
          clientCommandId,
          status: "unknown",
          stateRevision: this.#revisionSource.stateRevision,
          error: {
            code: "COMMAND_INDETERMINATE",
            message: "Command execution state cannot be proven",
          },
        };
      }
      return {
        clientCommandId,
        status: "accepted",
        stateRevision: this.#revisionSource.stateRevision,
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
        status: "succeeded",
        stateRevision: this.#revisionSource.stateRevision,
        result,
      };
    } catch (error) {
      const publicError =
        error instanceof AppError
          ? { code: error.code, message: error.message }
          : { code: "INTERNAL_ERROR", message: "Command failed" };
      this.#receipts.completeCommand(
        clientCommandId,
        "failed",
        { error: publicError.message },
        new Date().toISOString(),
      );
      return {
        clientCommandId,
        status: "failed",
        stateRevision: this.#revisionSource.stateRevision,
        error: publicError,
      };
    }
  }
}
