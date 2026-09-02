import { describe, expect, it } from "vitest";

import { AppError, InvalidCursorError } from "../src/errors.js";
import { mapHttpError } from "../src/transport/api-response.js";

describe("application HTTP errors", () => {
  it("preserves the public status, code, and safe message", () => {
    const error = new AppError(409, "CONFLICT", "Command already exists");

    expect(error).toMatchObject({
      statusCode: 409,
      code: "CONFLICT",
      message: "Command already exists",
    });
  });

  it("classifies invalid cursors as validation errors", () => {
    const error = new InvalidCursorError();

    expect(error).toMatchObject({
      statusCode: 422,
      code: "VALIDATION_ERROR",
      message: "Invalid session cursor",
    });
  });

  it("does not expose unexpected exception messages", () => {
    expect(mapHttpError(new Error("database password=secret"))).toEqual({
      statusCode: 500,
      code: "INTERNAL_ERROR",
      message: "Internal server error",
    });
    expect(mapHttpError({ validation: [] })).toEqual({
      statusCode: 422,
      code: "VALIDATION_ERROR",
      message: "Invalid request",
    });
    expect(mapHttpError({ code: "FST_ERR_CTP_INVALID_JSON_BODY" })).toEqual({
      statusCode: 400,
      code: "BAD_REQUEST",
      message: "Malformed JSON body",
    });
  });
});
