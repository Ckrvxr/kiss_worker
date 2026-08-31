import type {
  PaginatedSessionSummary,
  SessionId,
  SessionSummary,
} from "@kiss-worker/protocol";

import type { SessionStateService } from "./session-state-service.js";
import type { TaskPage, TaskPageQuery, TaskRecord } from "./storage-ports.js";
import type { SessionListQuery, SessionQueryPort } from "./transport-ports.js";
export type { SessionListQuery, SessionQueryPort } from "./transport-ports.js";

export interface SessionPageReader {
  listTaskPage(query: TaskPageQuery): TaskPage;
}

export class SessionQueryService implements SessionQueryPort {
  readonly #sessions: SessionPageReader;
  readonly #state: Pick<SessionStateService, "getSummary">;

  constructor(
    sessions: SessionPageReader,
    state: Pick<SessionStateService, "getSummary">,
  ) {
    this.#sessions = sessions;
    this.#state = state;
  }

  list(query: SessionListQuery = {}): PaginatedSessionSummary {
    const page = this.#sessions.listTaskPage({
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      pageSize: query.pageSize ?? 50,
    });
    return {
      items: page.items.map((task: TaskRecord) =>
        this.#state.getSummary(task.id as SessionId, task),
      ),
      nextCursor: page.nextCursor,
    };
  }
}
