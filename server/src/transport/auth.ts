import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  ApiSuccessSchema,
  AuthSessionResponseSchema,
  RemotePairingExchangeRequestSchema,
  RemotePairingExchangeResponseSchema,
  type AuthSessionResponse,
  type ErrorEnvelope,
  type RemotePairingExchangeRequest,
} from "@kiss-worker/protocol";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { Type, type Static } from "typebox";
import type { RemoteAuthAuthority } from "../application/remote-device-service.js";
import { apiErrorEnvelope, apiSuccess } from "./api-response.js";

const BOOTSTRAP_TOKEN_BYTES = 32;
const SESSION_TOKEN_BYTES = 32;
const DEFAULT_BOOTSTRAP_TTL_MS = 60_000;
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1_000;
const DEFAULT_MAX_FAILURES = 5;
const SESSION_COOKIE_NAME = "kiss_worker_session";

const BootstrapRequestSchema = Type.Object(
  {
    token: Type.String({ minLength: 32, maxLength: 128 }),
  },
  { additionalProperties: false },
);
type BootstrapRequest = Static<typeof BootstrapRequestSchema>;

export interface BootstrapAuthorityOptions {
  bootstrapTtlMs?: number;
  maxFailures?: number;
  now?: () => number;
  sessionTtlMs?: number;
}

export type BootstrapExchange =
  | { ok: true; sessionToken: string; sessionTtlSeconds: number }
  | { ok: false; reason: "invalid" | "rate_limited" };

export interface LocalAuthGuard {
  requireSession(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply | void>;
}

function generateToken(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

function digest(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export class BootstrapAuthority {
  readonly #bootstrapDigest: Buffer;
  readonly #bootstrapExpiresAt: number;
  readonly #maxFailures: number;
  readonly #now: () => number;
  readonly #sessionTtlMs: number;
  readonly #sessions = new Map<string, number>();
  #consumed = false;
  #failures = 0;

  constructor(token: string, options: BootstrapAuthorityOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES;
    this.#sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.#bootstrapDigest = digest(token);
    this.#bootstrapExpiresAt =
      this.#now() + (options.bootstrapTtlMs ?? DEFAULT_BOOTSTRAP_TTL_MS);
  }

  exchange(candidate: string): BootstrapExchange {
    if (this.#consumed || this.#now() >= this.#bootstrapExpiresAt) {
      return { ok: false, reason: "invalid" };
    }
    if (this.#failures >= this.#maxFailures) {
      return { ok: false, reason: "rate_limited" };
    }

    const candidateDigest = digest(candidate);
    if (!timingSafeEqual(candidateDigest, this.#bootstrapDigest)) {
      this.#failures += 1;
      return {
        ok: false,
        reason:
          this.#failures >= this.#maxFailures ? "rate_limited" : "invalid",
      };
    }

    this.#consumed = true;
    const sessionToken = generateToken(SESSION_TOKEN_BYTES);
    this.#sessions.set(
      digest(sessionToken).toString("hex"),
      this.#now() + this.#sessionTtlMs,
    );
    return {
      ok: true,
      sessionToken,
      sessionTtlSeconds: Math.floor(this.#sessionTtlMs / 1_000),
    };
  }

  authenticate(sessionToken: string): boolean {
    const key = digest(sessionToken).toString("hex");
    const expiresAt = this.#sessions.get(key);
    if (expiresAt === undefined) return false;
    if (this.#now() >= expiresAt) {
      this.#sessions.delete(key);
      return false;
    }
    return true;
  }
}

export function createBootstrapAuthority(
  options: BootstrapAuthorityOptions = {},
): {
  authority: BootstrapAuthority;
  token: string;
} {
  const token = generateToken(BOOTSTRAP_TOKEN_BYTES);
  return { authority: new BootstrapAuthority(token, options), token };
}

function publicError(
  request: FastifyRequest,
  reply: FastifyReply,
  statusCode: number,
  code: ErrorEnvelope["error"]["code"],
  message: string,
) {
  return reply
    .code(statusCode)
    .type("application/json")
    .send(apiErrorEnvelope(request, code, message));
}

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (hostHeader === undefined || hostHeader.length > 300) return false;
  try {
    const hostname = new URL(`http://${hostHeader}`).hostname.toLowerCase();
    return (
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname === "localhost"
    );
  } catch {
    return false;
  }
}

function hasMatchingOrigin(request: FastifyRequest): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (origin === undefined || host === undefined || Array.isArray(origin))
    return false;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.host.toLowerCase() === host.toLowerCase() &&
      isAllowedHost(parsed.host)
    );
  } catch {
    return false;
  }
}

function readCookieToken(
  cookieHeader: string | undefined,
  cookieName: string,
): string | undefined {
  if (cookieHeader === undefined || cookieHeader.length > 4_096)
    return undefined;
  const matches = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.startsWith(`${cookieName}=`) ||
        part.startsWith(`__Host-${cookieName}=`),
    );
  if (matches.length !== 1) return undefined;
  const match = matches[0]!;
  const eqIdx = match.indexOf("=");
  const token = eqIdx >= 0 ? match.slice(eqIdx + 1) : undefined;
  return token !== undefined && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? token
    : undefined;
}

function readSessionToken(request: FastifyRequest): string | undefined {
  const cookieToken = readCookieToken(
    request.headers.cookie,
    SESSION_COOKIE_NAME,
  );
  if (cookieToken) return cookieToken;

  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const candidate = authHeader.slice(7).trim();
    if (/^[A-Za-z0-9_-]{43}$/.test(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

export async function registerLocalAuth(
  app: FastifyInstance,
  authority: BootstrapAuthority,
): Promise<LocalAuthGuard> {
  app.addHook("onRequest", async (request, reply) => {
    reply
      .header(
        "content-security-policy",
        "default-src 'self'; base-uri 'none'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'",
      )
      .header("x-content-type-options", "nosniff")
      .header("x-frame-options", "DENY")
      .header("referrer-policy", "no-referrer")
      .header("permissions-policy", "camera=(), microphone=(), geolocation=()");

    if (!isAllowedHost(request.headers.host)) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Authentication required",
      );
    }
    if (request.headers.origin !== undefined && !hasMatchingOrigin(request)) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Authentication required",
      );
    }
    if (
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      request.method !== "OPTIONS" &&
      !hasMatchingOrigin(request)
    ) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Authentication required",
      );
    }
  });

  app.post<{ Body: BootstrapRequest }>(
    "/api/auth/bootstrap",
    {
      schema: {
        body: BootstrapRequestSchema,
        response: { 200: ApiSuccessSchema(AuthSessionResponseSchema) },
      },
    },
    async (request, reply) => {
      if (!hasMatchingOrigin(request)) {
        return publicError(
          request,
          reply,
          401,
          "UNAUTHORIZED",
          "Authentication required",
        );
      }

      const result = authority.exchange(request.body.token);
      if (!result.ok) {
        return publicError(
          request,
          reply,
          result.reason === "rate_limited" ? 429 : 401,
          result.reason === "rate_limited" ? "RATE_LIMITED" : "UNAUTHORIZED",
          result.reason === "rate_limited"
            ? "Too many attempts"
            : "Authentication required",
        );
      }

      const isSecure =
        request.protocol === "https" ||
        request.headers["x-forwarded-proto"] === "https";
      reply.header(
        "set-cookie",
        `${SESSION_COOKIE_NAME}=${result.sessionToken}; Path=/; HttpOnly; ${isSecure ? "Secure; " : ""}SameSite=Strict; Max-Age=${result.sessionTtlSeconds}`,
      );
      return apiSuccess(request, {
        authenticated: true,
        sessionToken: result.sessionToken,
      } satisfies AuthSessionResponse);
    },
  );

  const requireSession = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const token = readSessionToken(request);
    if (token === undefined || !authority.authenticate(token)) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Authentication required",
      );
    }
  };

  app.get(
    "/api/auth/session",
    {
      preHandler: requireSession,
      schema: {
        response: { 200: ApiSuccessSchema(AuthSessionResponseSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, {
        authenticated: true,
      } satisfies AuthSessionResponse),
  );

  return { requireSession };
}

function normalizeHost(hostname: string): string {
  return hostname.replace(/^\[/u, "").replace(/\]$/u, "").toLowerCase();
}

function isAllowedRemoteHost(
  hostHeader: string | undefined,
  allowedHosts: readonly string[],
): boolean {
  if (hostHeader === undefined || hostHeader.length > 300) return false;
  try {
    const hostname = normalizeHost(new URL(`http://${hostHeader}`).hostname);
    return allowedHosts.some((allowed) => normalizeHost(allowed) === hostname);
  } catch {
    return false;
  }
}

function hasMatchingRemoteOrigin(
  request: FastifyRequest,
  allowedHosts: readonly string[],
): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (origin === undefined || host === undefined || Array.isArray(origin)) {
    return false;
  }
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.host.toLowerCase() === host.toLowerCase() &&
      isAllowedRemoteHost(parsed.host, allowedHosts)
    );
  } catch {
    return false;
  }
}

function readRemoteToken(request: FastifyRequest): string | undefined {
  const cookieToken = readCookieToken(
    request.headers.cookie,
    "kiss_worker_remote_session",
  );
  if (cookieToken) return cookieToken;
  const authHeader = request.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const candidate = authHeader.slice(7).trim();
    if (/^[A-Za-z0-9_-]{43}$/u.test(candidate)) return candidate;
  }
  return undefined;
}

export async function registerRemoteAuth(
  app: FastifyInstance,
  authority: RemoteAuthAuthority,
): Promise<LocalAuthGuard> {
  app.addHook("onRequest", async (request, reply) => {
    reply
      .header(
        "content-security-policy",
        "default-src 'self'; base-uri 'none'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'",
      )
      .header("x-content-type-options", "nosniff")
      .header("x-frame-options", "DENY")
      .header("referrer-policy", "no-referrer")
      .header("permissions-policy", "camera=(), microphone=(), geolocation=()");

    const allowedHosts = authority.allowedHosts();
    if (!isAllowedRemoteHost(request.headers.host, allowedHosts)) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Remote authentication required",
      );
    }
    if (
      request.headers.origin !== undefined &&
      !hasMatchingRemoteOrigin(request, allowedHosts)
    ) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Remote authentication required",
      );
    }

    const isPairingExchange =
      request.method === "POST" &&
      request.url === "/api/remote/pairing/exchange";
    if (isPairingExchange) return;

    const isPublicAsset =
      (request.method === "GET" || request.method === "HEAD") &&
      !request.url.startsWith("/api/");
    if (isPublicAsset || request.method === "OPTIONS") return;

    if (
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      request.method !== "OPTIONS" &&
      !hasMatchingRemoteOrigin(request, allowedHosts)
    ) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Remote authentication required",
      );
    }
  });

  app.post<{ Body: RemotePairingExchangeRequest }>(
    "/api/remote/pairing/exchange",
    {
      schema: {
        body: RemotePairingExchangeRequestSchema,
        response: {
          200: ApiSuccessSchema(RemotePairingExchangeResponseSchema),
        },
      },
    },
    async (request, reply) => {
      try {
        const result = authority.exchangePairing(request.body);
        const isSecure =
          request.protocol === "https" ||
          request.headers["x-forwarded-proto"] === "https";
        reply.header(
          "set-cookie",
          `kiss_worker_remote_session=${result.sessionToken}; Path=/; HttpOnly; ${isSecure ? "Secure; " : ""}SameSite=Lax; Max-Age=${result.sessionTtlSeconds}`,
        );
        return apiSuccess(request, result);
      } catch {
        return publicError(
          request,
          reply,
          401,
          "UNAUTHORIZED",
          "Pairing token is invalid or expired",
        );
      }
    },
  );

  const requireSession = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const token = readRemoteToken(request);
    if (token === undefined || !authority.authenticateRemote(token)) {
      return publicError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Remote authentication required",
      );
    }
  };

  app.get(
    "/api/auth/session",
    {
      preHandler: requireSession,
      schema: {
        response: { 200: ApiSuccessSchema(AuthSessionResponseSchema) },
      },
    },
    async (request) =>
      apiSuccess(request, {
        authenticated: true,
      } satisfies AuthSessionResponse),
  );

  return { requireSession };
}
