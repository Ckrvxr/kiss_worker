import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";

import {
  AppSnapshotSchema,
  CommandEnvelopeSchema,
  CommandReceiptSchema,
  ErrorEnvelopeSchema,
  HealthResponseSchema,
  OfficialCommandSchema,
  ServerEventSchema,
} from "../src/index.js";

const snapshot = {
  serverInstanceId: "server-1",
  stateRevision: 0,
  eventSequence: 0,
  recentSessions: { items: [], nextCursor: null },
  settings: {},
  modelCatalog: {
    providers: [],
    providerPresets: [],
    models: [],
    availableModels: [],
  },
  runtime: { activeSessionIds: [] },
};

describe("official protocol schemas", () => {
  it("accepts the minimal health and application snapshots", () => {
    expect(
      Value.Check(HealthResponseSchema, {
        status: "ok",
        serverInstanceId: "server-1",
        version: "0.1.0",
        uptimeSeconds: 0,
      }),
    ).toBe(true);
    expect(Value.Check(AppSnapshotSchema, snapshot)).toBe(true);
  });

  it("rejects unknown fields and invalid revision counters", () => {
    expect(Value.Check(AppSnapshotSchema, { ...snapshot, extra: true })).toBe(
      false,
    );
    expect(
      Value.Check(AppSnapshotSchema, { ...snapshot, stateRevision: -1 }),
    ).toBe(false);
    expect(
      Value.Check(AppSnapshotSchema, { ...snapshot, eventSequence: 1.5 }),
    ).toBe(false);
  });

  it("accepts known server events and rejects unknown variants", () => {
    expect(
      Value.Check(ServerEventSchema, {
        serverInstanceId: "server-1",
        stateRevision: 1,
        sequence: 1,
        eventId: "event-1",
        type: "runtime.updated",
        payload: { activeSessionIds: [] },
      }),
    ).toBe(true);
    expect(
      Value.Check(ServerEventSchema, {
        serverInstanceId: "server-1",
        stateRevision: 1,
        sequence: 1,
        eventId: "event-1",
        type: "unknown.event",
        payload: {},
      }),
    ).toBe(false);
  });

  it("keeps public errors bounded and rejects internal details", () => {
    expect(
      Value.Check(ErrorEnvelopeSchema, {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request",
          requestId: "request-1",
        },
      }),
    ).toBe(true);
    expect(
      Value.Check(ErrorEnvelopeSchema, {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failure",
          requestId: "request-1",
          stack: "secret path",
        },
      }),
    ).toBe(false);
  });

  it("validates official commands and receipts", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.create",
        title: "Test Session",
        cwd: "/path/to/project",
      }),
    ).toBe(true);

    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.prompt.enqueue",
        sessionId: "session-1",
        turnId: "turn-1",
        message: "hello",
      }),
    ).toBe(true);

    expect(
      Value.Check(CommandEnvelopeSchema, {
        clientCommandId: "cmd-1",
        command: {
          type: "session.abort",
          sessionId: "session-1",
        },
      }),
    ).toBe(true);

    expect(
      Value.Check(CommandReceiptSchema, {
        clientCommandId: "cmd-1",
        state: "succeeded",
        acceptedRevision: 1,
        result: { ok: true },
      }),
    ).toBe(true);
  });
});
