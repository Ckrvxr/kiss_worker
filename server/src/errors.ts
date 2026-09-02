import type { PublicErrorCode } from "@kiss-worker/protocol";

export type AppErrorStatusCode =
  400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 503;

export class AppError extends Error {
  readonly code: PublicErrorCode;
  readonly statusCode: AppErrorStatusCode;

  constructor(
    statusCode: AppErrorStatusCode,
    code: PublicErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class InvalidCursorError extends AppError {
  constructor() {
    super(422, "VALIDATION_ERROR", "Invalid session cursor");
    this.name = "InvalidCursorError";
  }
}
