import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  DatabaseSync,
  type SQLInputValue,
  type StatementSync,
} from "node:sqlite";
import type {
  SessionAttentionState,
  SessionExecutionState,
  SessionLiveTurn,
  SessionPromptMode,
  SessionPromptQueueItem,
  SessionPromptQueueStatus,
  ScheduledExecution,
  ScheduledExecutionStatus,
  ScheduledTask,
} from "@kiss-worker/protocol";
import type {
  CommandClaimResult,
  CommandStatus,
  StoredCommandReceipt,
} from "../application/command-ports.js";
import type {
  SessionRuntimeRecord,
  SessionRuntimeStore,
  SessionPromptQueueInput,
  SessionPromptQueueStore,
  SessionDeletionStore,
  SkillPreferenceStore,
  SettingsStore,
  SessionTaskStore,
  TaskPage,
  TaskPageQuery,
  TaskRecord,
  ContextSettingsStore,
  ScheduledTaskStore,
  RemoteDeviceRecord,
  RemotePairingRecord,
  RemoteDeviceStore,
} from "../application/storage-ports.js";
import {
  CONTEXT_PROMPT_APPEND_SETTING_KEY,
  CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY,
  CONTEXT_PROMPT_IDENTITY_SETTING_KEY,
  CONTEXT_SYSTEM_PROMPT_SETTING_KEY,
} from "../application/storage-ports.js";
export type {
  SessionRuntimeRecord,
  TaskPage,
  TaskPageQuery,
  TaskRecord,
} from "../application/storage-ports.js";
import { InvalidCursorError } from "../errors.js";

export const APPLICATION_SCHEMA_VERSION = 2;
const DATABASE_TIMEOUT_MS = 5_000;
const REQUIRED_TABLES = [
  "app_schema",
  "command_receipts",
  "settings",
  "session_runtime",
  "session_prompt_queue",
  "tasks",
  "scheduled_tasks",
  "scheduled_executions",
  "remote_devices",
  "remote_pairings",
] as const;
const SENSITIVE_SETTING_KEY =
  /(?:api.?key|credential|oauth|password|secret|token)/i;
const SKILL_PREFERENCES_SETTING_KEY = "skills.enabled";
const PRIVATE_CONTEXT_SETTING_KEYS = new Set([
  CONTEXT_SYSTEM_PROMPT_SETTING_KEY,
  CONTEXT_PROMPT_IDENTITY_SETTING_KEY,
  CONTEXT_PROMPT_DOCUMENTATION_SETTING_KEY,
  CONTEXT_PROMPT_APPEND_SETTING_KEY,
]);

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== "string")
    throw new Error(`Invalid ${key} in application database`);
  return value;
}

function optionalString(
  row: Record<string, unknown>,
  key: string,
): string | null {
  const value = row[key];
  if (value === null) return null;
  if (typeof value !== "string")
    throw new Error(`Invalid ${key} in application database`);
  return value;
}

function changedOne(
  statement: StatementSync,
  ...values: SQLInputValue[]
): boolean {
  const { changes } = statement.run(...values);
  return changes === 1 || changes === 1n;
}

function taskFromRow(row: Record<string, unknown>): TaskRecord {
  return {
    id: requiredString(row, "id"),
    title: requiredString(row, "title"),
    cwd: requiredString(row, "cwd"),
    piSessionFile: optionalString(row, "pi_session_file"),
    createdAt: requiredString(row, "created_at"),
    updatedAt: requiredString(row, "updated_at"),
  };
}

function scheduledTaskFromRow(row: Record<string, unknown>): ScheduledTask {
  const lastExecutionStatus = optionalString(row, "last_execution_status");
  const lastError = optionalString(row, "last_error");
  return {
    id: requiredString(row, "id") as ScheduledTask["id"],
    title: requiredString(row, "title"),
    instruction: requiredString(row, "instruction"),
    cwd: requiredString(row, "cwd"),
    schedule: JSON.parse(
      requiredString(row, "schedule_json"),
    ) as ScheduledTask["schedule"],
    status: requiredString(row, "status") as ScheduledTask["status"],
    nextRunAt: optionalString(row, "next_run_at"),
    lastRunAt: optionalString(row, "last_run_at"),
    ...(lastExecutionStatus
      ? {
          lastExecutionStatus: lastExecutionStatus as NonNullable<
            ScheduledTask["lastExecutionStatus"]
          >,
        }
      : {}),
    ...(lastError ? { lastError } : {}),
    createdAt: requiredString(row, "created_at"),
    updatedAt: requiredString(row, "updated_at"),
  };
}

function scheduledExecutionFromRow(
  row: Record<string, unknown>,
): ScheduledExecution {
  const finishedAt = optionalString(row, "finished_at");
  const sessionId = optionalString(row, "session_id");
  const error = optionalString(row, "error_message");
  return {
    id: requiredString(row, "id") as ScheduledExecution["id"],
    taskId: requiredString(row, "task_id") as ScheduledExecution["taskId"],
    status: requiredString(row, "status") as ScheduledExecution["status"],
    startedAt: requiredString(row, "started_at"),
    ...(finishedAt ? { finishedAt } : {}),
    ...(sessionId
      ? {
          sessionId: sessionId as NonNullable<ScheduledExecution["sessionId"]>,
        }
      : {}),
    ...(error ? { error } : {}),
  };
}

function queueItemFromRow(
  row: Record<string, unknown>,
): SessionPromptQueueItem {
  const status = requiredString(row, "status") as SessionPromptQueueStatus;
  const mode = requiredString(row, "mode") as SessionPromptMode;
  return {
    sessionId: requiredString(
      row,
      "session_id",
    ) as SessionPromptQueueItem["sessionId"],
    turnId: requiredString(row, "turn_id") as SessionPromptQueueItem["turnId"],
    message: requiredString(row, "message"),
    mode,
    status,
    createdAt: requiredString(row, "created_at"),
    updatedAt: requiredString(row, "updated_at"),
    ...(optionalString(row, "error_message")
      ? { errorMessage: optionalString(row, "error_message")! }
      : {}),
  };
}

function encodeTaskCursor(task: Pick<TaskRecord, "id" | "updatedAt">): string {
  return Buffer.from(
    JSON.stringify({ id: task.id, updatedAt: task.updatedAt }),
    "utf8",
  ).toString("base64url");
}

function decodeTaskCursor(
  cursor: string,
): Pick<TaskRecord, "id" | "updatedAt"> {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (
      typeof value !== "object" ||
      value === null ||
      typeof (value as { id?: unknown }).id !== "string" ||
      typeof (value as { updatedAt?: unknown }).updatedAt !== "string" ||
      (value as { id: string }).id.length === 0 ||
      (value as { updatedAt: string }).updatedAt.length === 0
    ) {
      throw new Error("invalid cursor shape");
    }
    return value as Pick<TaskRecord, "id" | "updatedAt">;
  } catch {
    throw new InvalidCursorError();
  }
}

export class AppDatabase
  implements
    SessionTaskStore,
    SessionDeletionStore,
    SessionRuntimeStore,
    SessionPromptQueueStore,
    ScheduledTaskStore,
    SettingsStore,
    ContextSettingsStore,
    SkillPreferenceStore,
    RemoteDeviceStore
{
  readonly #database: DatabaseSync;
  #closed = false;

  constructor(path: string) {
    if (path !== ":memory:")
      mkdirSync(dirname(path), { mode: 0o700, recursive: true });
    const existed = path !== ":memory:" && existsSync(path);
    this.#database = new DatabaseSync(path, {
      allowBareNamedParameters: false,
      allowExtension: false,
      allowUnknownNamedParameters: false,
      enableDoubleQuotedStringLiterals: false,
      enableForeignKeyConstraints: true,
      timeout: DATABASE_TIMEOUT_MS,
    });

    try {
      this.#initializeOrValidateSchema();
      this.#database.exec(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;",
      );
      this.#database.enableDefensive(true);
      if (!existed && path !== ":memory:") chmodSync(path, 0o600);
    } catch (error) {
      this.#database.close();
      this.#closed = true;
      throw error;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#database.close();
    this.#closed = true;
  }

  transaction<Result>(operation: () => Result): Result {
    this.#assertOpen();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      if (result instanceof Promise) {
        throw new Error(
          "Application database transactions must be synchronous",
        );
      }
      this.#database.exec("COMMIT");
      return result;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  upsertTask(task: TaskRecord): void {
    this.#assertOpen();
    this.#database
      .prepare(
        `INSERT INTO tasks (
           id, title, cwd, pi_session_file, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           cwd = excluded.cwd,
           pi_session_file = excluded.pi_session_file,
           updated_at = excluded.updated_at`,
      )
      .run(
        task.id,
        task.title,
        task.cwd,
        task.piSessionFile,
        task.createdAt,
        task.updatedAt,
      );
  }

  listTasks(): TaskRecord[] {
    this.#assertOpen();
    return this.#database
      .prepare(
        `SELECT id, title, cwd, pi_session_file, created_at, updated_at
         FROM tasks
         ORDER BY updated_at DESC, id ASC`,
      )
      .all()
      .map((row) => taskFromRow(row));
  }

  getScheduledTask(id: string): ScheduledTask | undefined {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        `SELECT id, title, instruction, cwd, schedule_json, status,
                next_run_at, last_run_at, last_execution_status, last_error,
                created_at, updated_at
         FROM scheduled_tasks WHERE id = ?`,
      )
      .get(id);
    return row === undefined ? undefined : scheduledTaskFromRow(row);
  }

  listScheduledTasks(): ScheduledTask[] {
    this.#assertOpen();
    return this.#database
      .prepare(
        `SELECT id, title, instruction, cwd, schedule_json, status,
                next_run_at, last_run_at, last_execution_status, last_error,
                created_at, updated_at
         FROM scheduled_tasks
         ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END,
                  next_run_at IS NULL, next_run_at ASC, updated_at DESC, id ASC`,
      )
      .all()
      .map((row) => scheduledTaskFromRow(row));
  }

  upsertScheduledTask(task: ScheduledTask): void {
    this.#assertOpen();
    this.#database
      .prepare(
        `INSERT INTO scheduled_tasks (
           id, title, instruction, cwd, schedule_json, status, next_run_at,
           last_run_at, last_execution_status, last_error, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           instruction = excluded.instruction,
           cwd = excluded.cwd,
           schedule_json = excluded.schedule_json,
           status = excluded.status,
           next_run_at = excluded.next_run_at,
           last_run_at = excluded.last_run_at,
           last_execution_status = excluded.last_execution_status,
           last_error = excluded.last_error,
           updated_at = excluded.updated_at`,
      )
      .run(
        task.id,
        task.title,
        task.instruction,
        task.cwd,
        JSON.stringify(task.schedule),
        task.status,
        task.nextRunAt,
        task.lastRunAt,
        task.lastExecutionStatus ?? null,
        task.lastError ?? null,
        task.createdAt,
        task.updatedAt,
      );
  }

  deleteScheduledTask(id: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare("DELETE FROM scheduled_tasks WHERE id = ?"),
      id,
    );
  }

  claimScheduledTask(
    id: string,
    expectedNextRunAt: string,
    now: string,
    nextRunAt: string | null,
  ): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `UPDATE scheduled_tasks
         SET last_run_at = ?, next_run_at = ?, last_execution_status = 'running',
             last_error = NULL, updated_at = ?
         WHERE id = ? AND status = 'active' AND next_run_at = ?`,
      ),
      now,
      nextRunAt,
      now,
      id,
      expectedNextRunAt,
    );
  }

  claimTriggeredScheduledTask(id: string, now: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `UPDATE scheduled_tasks
         SET last_run_at = ?, last_execution_status = 'running',
             last_error = NULL, updated_at = ?
         WHERE id = ? AND status = 'active' AND next_run_at IS NULL
           AND (last_execution_status IS NULL OR last_execution_status <> 'running')`,
      ),
      now,
      now,
      id,
    );
  }

  recoverScheduledExecutions(now: string): number {
    this.#assertOpen();
    const recoveryMessage = "Execution interrupted by process restart";
    return this.transaction(() => {
      const runningTasks = this.#database
        .prepare(
          `SELECT id, status, schedule_json
           FROM scheduled_tasks WHERE last_execution_status = 'running'`,
        )
        .all();
      const executionResult = this.#database
        .prepare(
          `UPDATE scheduled_executions
           SET status = 'unknown', finished_at = ?, error_message = ?
           WHERE status = 'running'`,
        )
        .run(now, recoveryMessage);
      const updateTask = this.#database.prepare(
        `UPDATE scheduled_tasks
         SET last_execution_status = 'unknown', last_error = ?,
             status = ?, updated_at = ?
         WHERE id = ? AND last_execution_status = 'running'`,
      );
      for (const row of runningTasks) {
        const schedule = JSON.parse(
          requiredString(row as Record<string, unknown>, "schedule_json"),
        ) as ScheduledTask["schedule"];
        const previousStatus = requiredString(
          row as Record<string, unknown>,
          "status",
        ) as ScheduledTask["status"];
        updateTask.run(
          recoveryMessage,
          schedule.kind === "once" ? "error" : previousStatus,
          now,
          requiredString(row as Record<string, unknown>, "id"),
        );
      }
      const executionChanges = Number(executionResult.changes);
      return Math.max(executionChanges, runningTasks.length);
    });
  }

  addScheduledExecution(execution: ScheduledExecution): void {
    this.#assertOpen();
    this.#database
      .prepare(
        `INSERT INTO scheduled_executions (
           id, task_id, status, started_at, finished_at, session_id, error_message
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        execution.id,
        execution.taskId,
        execution.status,
        execution.startedAt,
        execution.finishedAt ?? null,
        execution.sessionId ?? null,
        execution.error ?? null,
      );
  }

  finishScheduledExecution(
    id: string,
    status: Exclude<ScheduledExecutionStatus, "running">,
    finishedAt: string,
    error?: string,
    sessionId?: string,
    completeTask = true,
  ): boolean {
    this.#assertOpen();
    return this.transaction(() => {
      const row = this.#database
        .prepare("SELECT task_id FROM scheduled_executions WHERE id = ?")
        .get(id);
      if (row === undefined) return false;
      const taskId = requiredString(row, "task_id");
      const updated = changedOne(
        this.#database.prepare(
          `UPDATE scheduled_executions
           SET status = ?, finished_at = ?, session_id = COALESCE(?, session_id),
               error_message = ?
           WHERE id = ? AND status = 'running'`,
        ),
        status,
        finishedAt,
        sessionId ?? null,
        error ?? null,
        id,
      );
      if (!updated) return false;
      this.#database
        .prepare(
          `UPDATE scheduled_tasks
           SET last_execution_status = ?, last_error = ?,
               status = CASE
                 WHEN status = 'active' AND next_run_at IS NULL AND ? = 1 THEN 'completed'
                 ELSE status
               END,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(status, error ?? null, completeTask ? 1 : 0, finishedAt, taskId);
      return true;
    });
  }

  listScheduledExecutions(taskId: string, limit = 20): ScheduledExecution[] {
    this.#assertOpen();
    const boundedLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    return this.#database
      .prepare(
        `SELECT id, task_id, status, started_at, finished_at, session_id, error_message
         FROM scheduled_executions
         WHERE task_id = ?
         ORDER BY started_at DESC, id DESC
         LIMIT ?`,
      )
      .all(taskId, boundedLimit)
      .map((row) => scheduledExecutionFromRow(row));
  }

  listRemoteDevices(): RemoteDeviceRecord[] {
    this.#assertOpen();
    return this.#database
      .prepare(
        `SELECT id, name, platform, token_hash, session_expires_at,
                created_at, last_seen_at, revoked_at
         FROM remote_devices ORDER BY created_at ASC, id ASC`,
      )
      .all()
      .map((row) => this.#remoteDeviceFromRow(row));
  }

  getRemoteDevice(id: string): RemoteDeviceRecord | undefined {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        `SELECT id, name, platform, token_hash, session_expires_at,
                created_at, last_seen_at, revoked_at
         FROM remote_devices WHERE id = ?`,
      )
      .get(id);
    return row === undefined ? undefined : this.#remoteDeviceFromRow(row);
  }

  getRemoteDeviceByTokenHash(
    tokenHash: string,
  ): RemoteDeviceRecord | undefined {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        `SELECT id, name, platform, token_hash, session_expires_at,
                created_at, last_seen_at, revoked_at
         FROM remote_devices WHERE token_hash = ?`,
      )
      .get(tokenHash);
    return row === undefined ? undefined : this.#remoteDeviceFromRow(row);
  }

  upsertRemoteDevice(device: RemoteDeviceRecord): void {
    this.#assertOpen();
    this.#database
      .prepare(
        `INSERT INTO remote_devices (
           id, name, platform, token_hash, session_expires_at, created_at,
           last_seen_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           platform = excluded.platform,
           token_hash = excluded.token_hash,
           session_expires_at = excluded.session_expires_at,
           last_seen_at = excluded.last_seen_at,
           revoked_at = excluded.revoked_at`,
      )
      .run(
        device.id,
        device.name,
        device.platform,
        device.tokenHash,
        device.sessionExpiresAt,
        device.createdAt,
        device.lastSeenAt,
        device.revokedAt,
      );
  }

  touchRemoteDevice(id: string, lastSeenAt: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `UPDATE remote_devices SET last_seen_at = ?
         WHERE id = ? AND revoked_at IS NULL`,
      ),
      lastSeenAt,
      id,
    );
  }

  revokeRemoteDevice(id: string, revokedAt: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `UPDATE remote_devices SET revoked_at = ?
         WHERE id = ? AND revoked_at IS NULL`,
      ),
      revokedAt,
      id,
    );
  }

  createRemotePairing(pairing: RemotePairingRecord): void {
    this.#assertOpen();
    this.#database
      .prepare(
        `INSERT INTO remote_pairings (
           token_hash, created_at, expires_at, consumed_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        pairing.tokenHash,
        pairing.createdAt,
        pairing.expiresAt,
        pairing.consumedAt,
        pairing.revokedAt,
      );
  }

  consumeRemotePairing(tokenHash: string, now: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `UPDATE remote_pairings
         SET consumed_at = ?
         WHERE token_hash = ? AND consumed_at IS NULL AND revoked_at IS NULL
           AND expires_at > ?`,
      ),
      now,
      tokenHash,
      now,
    );
  }

  listTaskPage(query: TaskPageQuery): TaskPage {
    this.#assertOpen();
    if (!Number.isInteger(query.pageSize) || query.pageSize < 1) {
      throw new RangeError("Task page size must be a positive integer");
    }

    const cursor = query.cursor ? decodeTaskCursor(query.cursor) : undefined;
    const rows = this.#database
      .prepare(
        `SELECT id, title, cwd, pi_session_file, created_at, updated_at
         FROM tasks
         WHERE (
           ? IS NULL OR
           updated_at < ? OR
           (updated_at = ? AND id > ?)
         )
         ORDER BY updated_at DESC, id ASC
         LIMIT ?`,
      )
      .all(
        cursor?.updatedAt ?? null,
        cursor?.updatedAt ?? null,
        cursor?.updatedAt ?? null,
        cursor?.id ?? null,
        query.pageSize + 1,
      )
      .map((row) => taskFromRow(row));

    const hasNextPage = rows.length > query.pageSize;
    const items = hasNextPage ? rows.slice(0, query.pageSize) : rows;
    return {
      items,
      nextCursor: hasNextPage ? encodeTaskCursor(items.at(-1)!) : null,
    };
  }

  setSetting(key: string, value: unknown, updatedAt: string): void {
    this.#assertOpen();
    if (SENSITIVE_SETTING_KEY.test(key)) {
      throw new Error("Sensitive settings must use the Pi credential store");
    }
    const serialized = JSON.stringify(value);
    if (serialized === undefined)
      throw new Error("Setting value is not JSON serializable");

    this.#database
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      )
      .run(key, serialized, updatedAt);
  }

  getSetting(key: string): unknown {
    this.#assertOpen();
    const row = this.#database
      .prepare("SELECT value_json FROM settings WHERE key = ?")
      .get(key);
    if (row === undefined) return undefined;
    return JSON.parse(requiredString(row, "value_json")) as unknown;
  }

  getSkillPreferences(): Record<string, boolean> {
    const value = this.getSetting(SKILL_PREFERENCES_SETTING_KEY);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }

    const preferences: Record<string, boolean> = {};
    for (const [skillId, enabled] of Object.entries(value)) {
      if (typeof enabled === "boolean") preferences[skillId] = enabled;
    }
    return preferences;
  }

  setSkillPreference(
    skillId: string,
    enabled: boolean,
    updatedAt: string,
  ): void {
    this.transaction(() => {
      const preferences = this.getSkillPreferences();
      preferences[skillId] = enabled;
      this.setSetting(SKILL_PREFERENCES_SETTING_KEY, preferences, updatedAt);
    });
  }

  getTask(id: string): TaskRecord | undefined {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        `SELECT id, title, cwd, pi_session_file, created_at, updated_at
         FROM tasks WHERE id = ?`,
      )
      .get(id);
    if (row === undefined) return undefined;
    return {
      id: requiredString(row, "id"),
      title: requiredString(row, "title"),
      cwd: requiredString(row, "cwd"),
      piSessionFile: optionalString(row, "pi_session_file"),
      createdAt: requiredString(row, "created_at"),
      updatedAt: requiredString(row, "updated_at"),
    };
  }

  upsertSessionRuntime(record: SessionRuntimeRecord): void {
    this.#assertOpen();
    const liveTurnJson = record.liveTurn
      ? JSON.stringify(record.liveTurn)
      : null;
    this.#database
      .prepare(
        `INSERT INTO session_runtime (
           session_id, execution_state, attention_state, active_turn_id,
           attention_turn_id, attention_occurred_at, live_turn_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           execution_state = excluded.execution_state,
           attention_state = excluded.attention_state,
           active_turn_id = excluded.active_turn_id,
           attention_turn_id = excluded.attention_turn_id,
           attention_occurred_at = excluded.attention_occurred_at,
           live_turn_json = excluded.live_turn_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        record.sessionId,
        record.executionState,
        record.attentionState,
        record.activeTurnId,
        record.attentionTurnId ?? null,
        record.attentionOccurredAt ?? null,
        liveTurnJson,
        record.updatedAt,
      );
  }

  getSessionRuntime(sessionId: string): SessionRuntimeRecord | undefined {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        `SELECT session_id, execution_state, attention_state, active_turn_id,
                attention_turn_id, attention_occurred_at, live_turn_json, updated_at
         FROM session_runtime WHERE session_id = ?`,
      )
      .get(sessionId);
    return row === undefined ? undefined : this.#sessionRuntimeFromRow(row);
  }

  deleteSessionRuntime(sessionId: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        "DELETE FROM session_runtime WHERE session_id = ?",
      ),
      sessionId,
    );
  }

  listSessionRuntimes(): SessionRuntimeRecord[] {
    this.#assertOpen();
    return this.#database
      .prepare(
        `SELECT session_id, execution_state, attention_state, active_turn_id,
                attention_turn_id, attention_occurred_at, live_turn_json, updated_at
         FROM session_runtime ORDER BY updated_at DESC, session_id ASC`,
      )
      .all()
      .map((row) => this.#sessionRuntimeFromRow(row));
  }

  markSessionAttentionRead(
    sessionId: string,
    turnId: string | undefined,
    updatedAt: string,
  ): boolean {
    this.#assertOpen();
    const statement = this.#database.prepare(
      `UPDATE session_runtime
       SET attention_state = 'none', attention_turn_id = NULL,
           attention_occurred_at = NULL, updated_at = ?
       WHERE session_id = ?
         AND attention_state <> 'none'
         AND (? IS NULL OR attention_turn_id = ?)`,
    );
    const result = statement.run(
      updatedAt,
      sessionId,
      turnId ?? null,
      turnId ?? null,
    );
    return result.changes === 1 || result.changes === 1n;
  }

  enqueueSessionPrompt(input: SessionPromptQueueInput): SessionPromptQueueItem {
    this.#assertOpen();
    return this.transaction(() => {
      const sequenceRow = this.#database
        .prepare(
          `SELECT COALESCE(MAX(sequence), -1) + 1 AS next_sequence
           FROM session_prompt_queue WHERE session_id = ?`,
        )
        .get(input.sessionId);
      const sequence = Number(sequenceRow?.next_sequence ?? 0);
      this.#database
        .prepare(
          `INSERT INTO session_prompt_queue (
             session_id, turn_id, message, mode, priority, sequence,
             status, error_message, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'queued', NULL, ?, ?)`,
        )
        .run(
          input.sessionId,
          input.turnId,
          input.message,
          input.mode,
          input.mode === "interrupt" ? 1 : 0,
          sequence,
          input.createdAt,
          input.updatedAt,
        );
      return {
        sessionId: input.sessionId as SessionPromptQueueItem["sessionId"],
        turnId: input.turnId as SessionPromptQueueItem["turnId"],
        message: input.message,
        mode: input.mode,
        status: "queued",
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      };
    });
  }

  listSessionPromptQueue(sessionId: string): SessionPromptQueueItem[] {
    this.#assertOpen();
    return this.#database
      .prepare(
        `SELECT session_id, turn_id, message, mode, status,
                error_message, created_at, updated_at
         FROM session_prompt_queue
         WHERE session_id = ?
         ORDER BY
           CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
           CASE WHEN status = 'queued' THEN priority ELSE 0 END DESC,
           CASE WHEN status IN ('running', 'queued') THEN sequence ELSE 0 END ASC,
           updated_at DESC, sequence DESC`,
      )
      .all(sessionId)
      .map((row) => queueItemFromRow(row));
  }

  claimNextSessionPrompt(
    sessionId: string,
    updatedAt = new Date().toISOString(),
  ): SessionPromptQueueItem | undefined {
    this.#assertOpen();
    return this.transaction(() => {
      const row = this.#database
        .prepare(
          `SELECT session_id, turn_id, message, mode, status,
                  error_message, created_at, updated_at
           FROM session_prompt_queue
           WHERE session_id = ? AND status = 'queued'
           ORDER BY priority DESC, sequence ASC
           LIMIT 1`,
        )
        .get(sessionId);
      if (row === undefined) return undefined;
      const item = queueItemFromRow(row);
      const result = this.#database
        .prepare(
          `UPDATE session_prompt_queue
           SET status = 'running', updated_at = ?
           WHERE session_id = ? AND turn_id = ? AND status = 'queued'`,
        )
        .run(updatedAt, sessionId, item.turnId);
      if (!(result.changes === 1 || result.changes === 1n)) return undefined;
      return { ...item, status: "running", updatedAt };
    });
  }

  markSessionPromptCompleted(
    sessionId: string,
    turnId: string,
    updatedAt: string,
  ): boolean {
    return this.#markSessionPromptTerminal(
      sessionId,
      turnId,
      "completed",
      null,
      updatedAt,
    );
  }

  markSessionPromptFailed(
    sessionId: string,
    turnId: string,
    errorMessage: string,
    updatedAt: string,
  ): boolean {
    return this.#markSessionPromptTerminal(
      sessionId,
      turnId,
      "failed",
      errorMessage,
      updatedAt,
    );
  }

  markSessionPromptInterrupted(
    sessionId: string,
    turnId: string,
    updatedAt: string,
  ): boolean {
    return this.#markSessionPromptTerminal(
      sessionId,
      turnId,
      "interrupted",
      null,
      updatedAt,
    );
  }

  deleteQueuedSessionPrompt(sessionId: string, turnId: string): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `DELETE FROM session_prompt_queue
         WHERE session_id = ? AND turn_id = ? AND status = 'queued'`,
      ),
      sessionId,
      turnId,
    );
  }

  recoverSessionPromptQueue(updatedAt: string): string[] {
    this.#assertOpen();
    return this.transaction(() => {
      this.#database
        .prepare(
          `UPDATE session_prompt_queue
           SET status = 'unknown', error_message = NULL, updated_at = ?
           WHERE status = 'running'`,
        )
        .run(updatedAt);
      return this.#database
        .prepare(
          `SELECT DISTINCT session_id
           FROM session_prompt_queue
           WHERE status = 'queued'
           ORDER BY session_id ASC`,
        )
        .all()
        .map((row) => requiredString(row, "session_id"));
    });
  }

  deleteTask(id: string): boolean {
    this.#assertOpen();
    const statement = this.#database.prepare("DELETE FROM tasks WHERE id = ?");
    return changedOne(statement, id);
  }

  deleteSession(sessionId: string): boolean {
    return this.transaction(() => {
      const deleted = this.deleteTask(sessionId);
      this.deleteSessionRuntime(sessionId);
      return deleted;
    });
  }

  getAllSettings(): Record<string, string | boolean> {
    this.#assertOpen();
    const rows = this.#database
      .prepare("SELECT key, value_json FROM settings")
      .all();
    const result: Record<string, string | boolean> = {};
    for (const row of rows) {
      const key = requiredString(row, "key");
      if (PRIVATE_CONTEXT_SETTING_KEYS.has(key)) continue;
      const val = JSON.parse(requiredString(row, "value_json"));
      if (typeof val === "string" || typeof val === "boolean") {
        result[key] = val;
      }
    }
    return result;
  }

  completeCommand(
    commandId: string,
    status: "succeeded" | "failed" | "unknown",
    result: unknown,
    updatedAt: string,
  ): void {
    this.#assertOpen();
    const resultJson = result !== undefined ? JSON.stringify(result) : null;
    this.#database
      .prepare(
        `UPDATE command_receipts
         SET status = ?, result_json = ?, updated_at = ?
         WHERE client_command_id = ?`,
      )
      .run(status, resultJson, updatedAt, commandId);
  }

  getCommandReceipt(commandId: string): StoredCommandReceipt | undefined {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        "SELECT payload_hash, status, result_json FROM command_receipts WHERE client_command_id = ?",
      )
      .get(commandId);
    if (row === undefined) return undefined;
    const status = requiredString(row, "status") as CommandStatus;
    return {
      status,
      payloadHash: requiredString(row, "payload_hash"),
      resultJson: optionalString(row, "result_json"),
    };
  }

  claimCommand(
    commandId: string,
    payloadHash: string,
    createdAt: string,
  ): CommandClaimResult {
    this.#assertOpen();
    const inserted = changedOne(
      this.#database.prepare(
        `INSERT INTO command_receipts (
           client_command_id, payload_hash, status, result_json, created_at, updated_at
         ) VALUES (?, ?, 'accepted', NULL, ?, ?)
         ON CONFLICT(client_command_id) DO NOTHING`,
      ),
      commandId,
      payloadHash,
      createdAt,
      createdAt,
    );
    if (inserted) return { kind: "claimed", status: "accepted" };

    const row = this.#database
      .prepare(
        "SELECT payload_hash, status FROM command_receipts WHERE client_command_id = ?",
      )
      .get(commandId);
    if (row === undefined)
      throw new Error("Command receipt disappeared after conflict");
    if (requiredString(row, "payload_hash") !== payloadHash)
      return { kind: "conflict" };

    const status = requiredString(row, "status");
    if (
      status !== "accepted" &&
      status !== "succeeded" &&
      status !== "failed" &&
      status !== "unknown"
    ) {
      throw new Error("Invalid command status in application database");
    }
    return { kind: "duplicate", status };
  }

  #remoteDeviceFromRow(row: Record<string, unknown>): RemoteDeviceRecord {
    return {
      id: requiredString(row, "id"),
      name: requiredString(row, "name"),
      platform: requiredString(row, "platform"),
      tokenHash: requiredString(row, "token_hash"),
      sessionExpiresAt: requiredString(row, "session_expires_at"),
      createdAt: requiredString(row, "created_at"),
      lastSeenAt: optionalString(row, "last_seen_at"),
      revokedAt: optionalString(row, "revoked_at"),
    };
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("Application database is closed");
  }

  getDatabaseHealth(): {
    schemaVersion: number;
    expectedSchemaVersion: number;
    integrity: "ok" | "error";
  } {
    this.#assertOpen();
    const versionRow = this.#database
      .prepare("SELECT version FROM app_schema WHERE singleton = 1")
      .get();
    const schemaVersion =
      typeof versionRow?.version === "number" &&
      Number.isInteger(versionRow.version)
        ? versionRow.version
        : 0;
    const integrityRow = this.#database.prepare("PRAGMA integrity_check").get();
    const integrityValue =
      integrityRow && typeof integrityRow === "object"
        ? Object.values(integrityRow)[0]
        : undefined;
    return {
      schemaVersion,
      expectedSchemaVersion: APPLICATION_SCHEMA_VERSION,
      integrity: integrityValue === "ok" ? "ok" : "error",
    };
  }

  repairDatabase(): {
    schemaVersion: number;
    expectedSchemaVersion: number;
    integrity: "ok" | "error";
  } {
    this.#assertOpen();
    this.#database.exec("PRAGMA optimize");
    return this.getDatabaseHealth();
  }

  #initializeOrValidateSchema(): void {
    const schemaTable = this.#database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_schema'",
      )
      .get();

    if (schemaTable === undefined) {
      this.#database.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE app_schema (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          version INTEGER NOT NULL
        ) STRICT;
        INSERT INTO app_schema (singleton, version) VALUES (1, ${APPLICATION_SCHEMA_VERSION});

        CREATE TABLE tasks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          cwd TEXT NOT NULL,
          pi_session_file TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE command_receipts (
          client_command_id TEXT PRIMARY KEY,
          payload_hash TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('accepted', 'succeeded', 'failed', 'unknown')),
          result_json TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE session_runtime (
          session_id TEXT PRIMARY KEY,
          execution_state TEXT NOT NULL
            CHECK (execution_state IN ('idle', 'running', 'aborting')),
          attention_state TEXT NOT NULL
            CHECK (attention_state IN ('none', 'completed', 'error', 'interrupted', 'unknown')),
          active_turn_id TEXT,
          attention_turn_id TEXT,
          attention_occurred_at TEXT,
          live_turn_json TEXT,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE session_prompt_queue (
          session_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          turn_id TEXT NOT NULL,
          message TEXT NOT NULL,
          mode TEXT NOT NULL CHECK (mode IN ('queue', 'interrupt')),
          priority INTEGER NOT NULL CHECK (priority IN (0, 1)),
          sequence INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (
            status IN ('queued', 'running', 'completed', 'failed', 'interrupted', 'unknown')
          ),
          error_message TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (session_id, turn_id),
          UNIQUE (session_id, sequence)
        ) STRICT;
        CREATE INDEX session_prompt_queue_order
          ON session_prompt_queue (session_id, status, priority, sequence);

        CREATE TABLE scheduled_tasks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          instruction TEXT NOT NULL,
          cwd TEXT NOT NULL,
          schedule_json TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'completed', 'error')),
          next_run_at TEXT,
          last_run_at TEXT,
          last_execution_status TEXT CHECK (
            last_execution_status IS NULL OR
            last_execution_status IN ('running', 'succeeded', 'failed', 'skipped', 'unknown')
          ),
          last_error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE scheduled_executions (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL REFERENCES scheduled_tasks(id) ON DELETE CASCADE,
          status TEXT NOT NULL CHECK (
            status IN ('running', 'succeeded', 'failed', 'skipped', 'unknown')
          ),
          started_at TEXT NOT NULL,
          finished_at TEXT,
          session_id TEXT,
          error_message TEXT
        ) STRICT;
        CREATE INDEX scheduled_tasks_due
          ON scheduled_tasks (status, next_run_at);
        CREATE INDEX scheduled_executions_task
          ON scheduled_executions (task_id, started_at DESC);

        CREATE TABLE remote_devices (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          platform TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          session_expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_seen_at TEXT,
          revoked_at TEXT
        ) STRICT;

        CREATE TABLE remote_pairings (
          token_hash TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          consumed_at TEXT,
          revoked_at TEXT
        ) STRICT;
        CREATE INDEX remote_devices_status
          ON remote_devices (revoked_at, last_seen_at);
        CREATE INDEX remote_pairings_expiry
          ON remote_pairings (expires_at, consumed_at, revoked_at);
        COMMIT;
      `);
      return;
    }

    const versionRow = this.#database
      .prepare("SELECT version FROM app_schema WHERE singleton = 1")
      .get();
    const version = versionRow?.version;
    if (typeof version !== "number" || !Number.isInteger(version)) {
      throw new Error("Invalid application database schema version");
    }
    if (version !== APPLICATION_SCHEMA_VERSION) {
      throw new Error(
        `Unsupported application database schema version: ${version}`,
      );
    }

    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS session_prompt_queue (
        session_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        turn_id TEXT NOT NULL,
        message TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('queue', 'interrupt')),
        priority INTEGER NOT NULL CHECK (priority IN (0, 1)),
        sequence INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (
          status IN ('queued', 'running', 'completed', 'failed', 'interrupted', 'unknown')
        ),
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (session_id, turn_id),
        UNIQUE (session_id, sequence)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS session_prompt_queue_order
        ON session_prompt_queue (session_id, status, priority, sequence);

      CREATE TABLE IF NOT EXISTS scheduled_tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        instruction TEXT NOT NULL,
        cwd TEXT NOT NULL,
        schedule_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'completed', 'error')),
        next_run_at TEXT,
        last_run_at TEXT,
        last_execution_status TEXT CHECK (
          last_execution_status IS NULL OR
          last_execution_status IN ('running', 'succeeded', 'failed', 'skipped', 'unknown')
        ),
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS scheduled_executions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES scheduled_tasks(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (
          status IN ('running', 'succeeded', 'failed', 'skipped', 'unknown')
        ),
        started_at TEXT NOT NULL,
        finished_at TEXT,
        session_id TEXT,
        error_message TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS scheduled_tasks_due
        ON scheduled_tasks (status, next_run_at);
      CREATE INDEX IF NOT EXISTS scheduled_executions_task
        ON scheduled_executions (task_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS remote_devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        session_expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT,
        revoked_at TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS remote_pairings (
        token_hash TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        revoked_at TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS remote_devices_status
        ON remote_devices (revoked_at, last_seen_at);
      CREATE INDEX IF NOT EXISTS remote_pairings_expiry
        ON remote_pairings (expires_at, consumed_at, revoked_at);
    `);

    const rows = this.#database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all();
    const names = new Set(rows.map((row) => requiredString(row, "name")));
    for (const table of REQUIRED_TABLES) {
      if (!names.has(table))
        throw new Error(`Application database is missing table: ${table}`);
    }
  }

  #sessionRuntimeFromRow(row: Record<string, unknown>): SessionRuntimeRecord {
    const executionState = requiredString(
      row,
      "execution_state",
    ) as SessionExecutionState;
    const attentionState = requiredString(
      row,
      "attention_state",
    ) as SessionAttentionState;
    const liveTurnJson = optionalString(row, "live_turn_json");
    return {
      sessionId: requiredString(row, "session_id"),
      executionState,
      attentionState,
      activeTurnId: optionalString(row, "active_turn_id"),
      ...(optionalString(row, "attention_turn_id")
        ? { attentionTurnId: optionalString(row, "attention_turn_id") }
        : {}),
      ...(optionalString(row, "attention_occurred_at")
        ? { attentionOccurredAt: optionalString(row, "attention_occurred_at") }
        : {}),
      liveTurn: liveTurnJson
        ? (JSON.parse(liveTurnJson) as SessionLiveTurn)
        : null,
      updatedAt: requiredString(row, "updated_at"),
    };
  }

  #markSessionPromptTerminal(
    sessionId: string,
    turnId: string,
    status: "completed" | "failed" | "interrupted",
    errorMessage: string | null,
    updatedAt: string,
  ): boolean {
    this.#assertOpen();
    return changedOne(
      this.#database.prepare(
        `UPDATE session_prompt_queue
         SET status = ?, error_message = ?, updated_at = ?
         WHERE session_id = ? AND turn_id = ? AND status = 'running'`,
      ),
      status,
      errorMessage,
      updatedAt,
      sessionId,
      turnId,
    );
  }
}
