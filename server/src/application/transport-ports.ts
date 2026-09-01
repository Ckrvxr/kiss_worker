import type {
  AppSnapshot,
  EnvironmentIntegrityResponse,
  McpSnapshot,
  PaginatedSessionSummary,
  ServerEvent,
  SkillCatalog,
  StorageInfoResponse,
  ScheduledTasksResponse,
  StatisticsResponse,
  EnvironmentMaintenanceStatus,
  ReverseProxyStatus,
  UpdateStatus,
  SystemDirectoryResponse,
  SystemFileResponse,
  SystemStatus,
} from "@kiss-worker/protocol";

import type { SessionApplicationPort } from "./session-ports.js";
import type { ContextManagementPort } from "./context-service.js";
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

export interface StatisticsQueryPort {
  getStatistics(): StatisticsResponse;
}

export interface EnvironmentIntegrityPort {
  check(): Promise<EnvironmentIntegrityResponse>;
}

export interface StorageInfoPort {
  getInfo(): Promise<StorageInfoResponse>;
}

export interface ScheduledTaskManagementPort {
  snapshot(): ScheduledTasksResponse;
}

export interface UpdateStatusPort {
  check(): Promise<UpdateStatus>;
}

export interface EnvironmentMaintenancePort {
  check(): EnvironmentMaintenanceStatus;
  repair(): EnvironmentMaintenanceStatus;
}

export interface ReverseProxyStatusPort {
  status(): ReverseProxyStatus;
}

export interface SystemOperationsPort {
  status(): SystemStatus;
  listDirectory(path: string, limit?: number): Promise<SystemDirectoryResponse>;
  readFile(path: string, maxBytes?: number): Promise<SystemFileResponse>;
  execute(input: {
    executable: string;
    args: readonly string[];
    cwd?: string;
    timeoutMs?: number;
    maxOutputBytes?: number;
  }): Promise<import("@kiss-worker/protocol").SystemCommandResult>;
  writeFile(path: string, content: string): Promise<void>;
  open(
    target: string,
  ): Promise<import("@kiss-worker/protocol").SystemCommandResult>;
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
  readonly storage: StorageInfoPort;
  readonly scheduled: ScheduledTaskManagementPort;
  readonly updates: UpdateStatusPort;
  readonly maintenance: EnvironmentMaintenancePort;
  readonly reverseProxy: ReverseProxyStatusPort;
  readonly system: SystemOperationsPort;
  readonly events: EventStreamPort;
  readonly sessions: SessionApplicationPort;
  readonly sessionQuery: SessionQueryPort;
  readonly skills: SkillCatalogQueryPort;
  readonly statistics: StatisticsQueryPort;
  readonly snapshot: SnapshotQueryPort;
  readonly context: ContextManagementPort;
  readonly mcp?: McpManagementPort;
}
