import { describe, expect, it } from "vitest";
import { Value } from "typebox/value";
import {
  ApiSuccessSchema,
  ErrorEnvelopeSchema,
  HealthResponseSchema,
} from "@kiss-worker/protocol";

import { apiErrorEnvelope, apiSuccess } from "../src/transport/api-response.js";

describe("official HTTP response contract", () => {
  it("wraps successful payloads with the request ID", () => {
    const response = apiSuccess(
      { id: "request-1" },
      {
        status: "ok" as const,
        serverInstanceId: "server-1",
        version: "0.1.0",
        uptimeSeconds: 0,
      },
    );

    expect(response).toEqual({
      data: {
        status: "ok",
        serverInstanceId: "server-1",
        version: "0.1.0",
        uptimeSeconds: 0,
      },
      meta: { requestId: "request-1" },
    });
    expect(Value.Check(ApiSuccessSchema(HealthResponseSchema), response)).toBe(
      true,
    );
  });

  it("creates the single public error shape", () => {
    const response = apiErrorEnvelope(
      { id: "request-2" },
      "NOT_FOUND",
      "Resource not found",
    );

    expect(response).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found",
        requestId: "request-2",
      },
    });
    expect(Value.Check(ErrorEnvelopeSchema, response)).toBe(true);
  });
});
