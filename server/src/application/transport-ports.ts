import type {
  AppSnapshot,
  EnvironmentIntegrityResponse,
  McpSnapshot,
  PaginatedSessionSummary,
  ServerEvent,
  SkillCatalog,
} from "@kiss-worker/protocol";

import type { SessionApplicationPort } from "./session-ports.js";
import type {
  CommandExecutionPort,
  CommandRevisionSource,
} from "./command-ports.js";

export interface SnapshotQueryPort {
  current(): Promise<AppSnapshot>;
}

export interface SessionListQuery {
  cursor?: string;
  pageSize?: number;
}

export interface SessionQueryPort {
  list(query?: SessionListQuery): PaginatedSessionSummary;
}

export interface SkillCatalogQueryPort {
  catalog(): SkillCatalog;
}

export interface EnvironmentIntegrityPort {
  check(): Promise<EnvironmentIntegrityResponse>;
}

export interface McpManagementPort {
  snapshot(): Promise<McpSnapshot>;
}

export interface EventStreamPort extends CommandRevisionSource {
  readonly serverInstanceId: ServerEvent["serverInstanceId"];
  readonly sequence: number;
  subscribe(subscriber: (eventJson: string) => void): () => void;
  canReplaySince(sequence: number): boolean;
  getRecentEventsSince(sequence: number): ServerEvent[];
}

export interface HttpServerApplicationPorts {
  readonly commands: CommandExecutionPort;
  readonly environment: EnvironmentIntegrityPort;
  readonly events: EventStreamPort;
  readonly sessions: SessionApplicationPort;
  readonly sessionQuery: SessionQueryPort;
  readonly skills: SkillCatalogQueryPort;
  readonly snapshot: SnapshotQueryPort;
  readonly mcp?: McpManagementPort;
}
