import type {
  ApiSuccess,
  ErrorEnvelope,
  PublicErrorCode,
} from "@kiss-worker/protocol";
import { AppError, type AppErrorStatusCode } from "../errors.js";
import { RequestIdSchema } from "@kiss-worker/protocol";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Value } from "typebox/value";

export interface HttpErrorDescriptor {
  statusCode: AppErrorStatusCode;
  code: PublicErrorCode;
  message: string;
}

function hasCode(value: object): value is { code: string } {
  return "code" in value && typeof value.code === "string";
}

export function mapHttpError(error: unknown): HttpErrorDescriptor {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
    };
  }

  if (typeof error === "object" && error !== null) {
    if (hasCode(error) && error.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return {
        statusCode: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body too large",
      };
    }
    if (hasCode(error) && error.code === "FST_ERR_CTP_INVALID_JSON_BODY") {
      return {
        statusCode: 400,
        code: "BAD_REQUEST",
        message: "Malformed JSON body",
      };
    }
    if ("validation" in error) {
      return {
        statusCode: 422,
        code: "VALIDATION_ERROR",
        message: "Invalid request",
      };
    }
  }

  return {
    statusCode: 500,
    code: "INTERNAL_ERROR",
    message: "Internal server error",
  };
}

export function apiSuccess<T>(
  request: Pick<FastifyRequest, "id">,
  data: T,
): ApiSuccess<T> {
  return {
    data,
    meta: {
      requestId: Value.Parse(RequestIdSchema, request.id),
    },
  };
}

export function apiErrorEnvelope(
  request: Pick<FastifyRequest, "id">,
  code: PublicErrorCode,
  message: string,
): ErrorEnvelope {
  return {
    error: {
      code,
      message: message.slice(0, 500),
      requestId: Value.Parse(RequestIdSchema, request.id),
    },
  };
}

export function sendApiError(
  request: Pick<FastifyRequest, "id">,
  reply: FastifyReply,
  statusCode: number,
  code: PublicErrorCode,
  message: string,
): FastifyReply {
  return reply
    .code(statusCode)
    .type("application/json")
    .send(apiErrorEnvelope(request, code, message));
}
