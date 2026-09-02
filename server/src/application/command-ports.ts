import type {
  CommandEnvelope,
  CommandReceipt,
  CommandResult,
  OfficialCommand,
} from "@kiss-worker/protocol";

export type CommandStatus = "accepted" | "succeeded" | "failed" | "unknown";

export type SessionCommand = Extract<
  OfficialCommand,
  { type: `session.${string}` }
>;

export type SettingsCommand = Extract<
  OfficialCommand,
  { type: "settings.update" | "skill.set-enabled" }
>;

export type ScheduledCommand = Extract<
  OfficialCommand,
  { type: `scheduled-task.${string}` }
>;

export type SystemCommand = Extract<
  OfficialCommand,
  { type: `system.${string}` }
>;

export type RemoteCommand = Extract<
  OfficialCommand,
  { type: `remote.${string}` }
>;

export type ContextCommand = Extract<
  OfficialCommand,
  { type: `context.${string}` }
>;

export type ModelCommand = Extract<
  OfficialCommand,
  { type: `model.${string}` }
>;

export type McpCommand = Extract<OfficialCommand, { type: `mcp.${string}` }>;

export type CommandClaimResult =
  | { kind: "claimed" | "duplicate"; status: CommandStatus }
  | { kind: "conflict" };

export interface StoredCommandReceipt {
  status: CommandStatus;
  payloadHash: string;
  resultJson: string | null;
}

export interface CommandReceiptStore {
  claimCommand(
    commandId: string,
    payloadHash: string,
    createdAt: string,
  ): CommandClaimResult;
  getCommandReceipt(commandId: string): StoredCommandReceipt | undefined;
  completeCommand(
    commandId: string,
    status: Exclude<CommandStatus, "accepted">,
    result: unknown,
    updatedAt: string,
  ): void;
}

export type VolatileCommandResult<T> = {
  kind: "volatile";
  value: T;
};

export type CommandDispatchResult<C extends OfficialCommand> =
  CommandResult<C> | VolatileCommandResult<CommandResult<C>>;

export interface CommandDispatchPort {
  dispatch(
    command: OfficialCommand,
  ): Promise<CommandDispatchResult<OfficialCommand>>;
}

export interface SessionCommandPort {
  dispatch(
    command: SessionCommand,
  ): Promise<CommandDispatchResult<SessionCommand>>;
}

export interface SettingsCommandPort {
  dispatch(
    command: SettingsCommand,
  ): Promise<CommandDispatchResult<SettingsCommand>>;
}

export interface ScheduledCommandPort {
  dispatch(
    command: ScheduledCommand,
  ): Promise<CommandDispatchResult<ScheduledCommand>>;
}

export interface SystemCommandPort {
  dispatch(
    command: SystemCommand,
  ): Promise<CommandDispatchResult<SystemCommand>>;
}

export interface RemoteCommandPort {
  dispatch(
    command: RemoteCommand,
  ): Promise<CommandDispatchResult<RemoteCommand>>;
}

export interface ContextCommandPort {
  dispatch(
    command: ContextCommand,
  ): Promise<CommandDispatchResult<ContextCommand>>;
}

export interface ModelCommandPort {
  dispatch(command: ModelCommand): Promise<CommandDispatchResult<ModelCommand>>;
}

export interface McpCommandPort {
  dispatch(command: McpCommand): Promise<CommandDispatchResult<McpCommand>>;
}

export interface CommandExecutionPort {
  execute(envelope: CommandEnvelope): Promise<CommandReceipt>;
  getReceipt(clientCommandId: string): CommandReceipt | undefined;
}

export interface CommandRevisionSource {
  readonly stateRevision: number;
}
