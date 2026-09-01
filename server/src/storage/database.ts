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

const SCHEMA_VERSION = 2;
const DATABASE_TIMEOUT_MS = 5_000;
const REQUIRED_TABLES = [
  "app_schema",
  "command_receipts",
  "settings",
  "session_runtime",
  "session_prompt_queue",
  "tasks",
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
    SettingsStore,
    ContextSettingsStore,
    SkillPreferenceStore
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

  #assertOpen(): void {
    if (this.#closed) throw new Error("Application database is closed");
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
        INSERT INTO app_schema (singleton, version) VALUES (1, ${SCHEMA_VERSION});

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
    if (version !== SCHEMA_VERSION) {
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
