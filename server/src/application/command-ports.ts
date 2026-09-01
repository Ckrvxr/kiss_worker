import type {
  CommandEnvelope,
  CommandReceipt,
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

export interface CommandDispatchPort {
  dispatch(command: OfficialCommand): Promise<unknown>;
}

export interface SessionCommandPort {
  dispatch(command: SessionCommand): Promise<unknown>;
}

export interface SettingsCommandPort {
  dispatch(command: SettingsCommand): Promise<unknown>;
}

export interface ScheduledCommandPort {
  dispatch(command: ScheduledCommand): Promise<unknown>;
}

export interface SystemCommandPort {
  dispatch(command: SystemCommand): Promise<unknown>;
}

export interface RemoteCommandPort {
  dispatch(command: RemoteCommand): Promise<unknown>;
}

export interface ContextCommandPort {
  dispatch(command: ContextCommand): Promise<unknown>;
}

export interface ModelCommandPort {
  dispatch(command: ModelCommand): Promise<unknown>;
}

export interface McpCommandPort {
  dispatch(command: McpCommand): Promise<unknown>;
}

export interface CommandExecutionPort {
  execute(envelope: CommandEnvelope): Promise<CommandReceipt>;
}

export interface CommandRevisionSource {
  readonly stateRevision: number;
}
