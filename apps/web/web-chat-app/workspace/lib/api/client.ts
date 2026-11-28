import {
  assertGatewayAvailable,
  GatewayCircuitOpenError,
  recordGatewayResponse,
} from "@/lib/api/gateway-circuit";
import { clearSession, readSession, saveSession } from "@/workspace/lib/auth/session";
import { abortError, isAbortError } from "@/workspace/lib/api/abort";
import type { Tokens } from "./contracts";
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code = "REQUEST_FAILED",
    public readonly fields: Record<string, string> = {},
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}
type Options = RequestInit & {
  public?: boolean;
  query?: Record<string, string | number | undefined>;
};
let refreshing: Promise<Tokens> | null = null;

function rotateSession(refreshToken: string): Promise<Tokens> {
  refreshing ??= request<Tokens>(
    "/api/v1/auth/refresh",
    {
      public: true,
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
    false,
  )
    .then((tokens) => {
      saveSession(tokens);
      return tokens;
    })
    .catch((error: unknown) => {
      if (
        error instanceof ApiError &&
        [401, 403, 422].includes(error.status ?? 0)
      )
        clearSession();
      throw error;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function freshAccessToken(forceRefresh = false): Promise<string> {
  const session = readSession();
  if (!session) throw new ApiError("Sign in to reconnect.", 401, "SESSION_EXPIRED");
  let expiresAt: number | null = null;
  try {
    const claims = JSON.parse(
      atob(session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: unknown };
    if (typeof claims.exp === "number") expiresAt = claims.exp;
  } catch {
    // A malformed token will be rejected by realtime; refresh it when credentials permit.
  }
  if (
    !forceRefresh &&
    (expiresAt === null || expiresAt - Math.floor(Date.now() / 1000) > 60)
  )
    return session.access_token;
  if (!session.refresh_token) {
    clearSession();
    throw new ApiError("Sign in again to reconnect.", 401, "SESSION_EXPIRED");
  }
  return (await rotateSession(session.refresh_token)).access_token;
}

export function gatewayPath(path: string): string {
  const parsed = new URL(path, "http://gateway.local");
  if (
    !parsed.pathname.startsWith("/api/v1/") &&
    !/^\/health\/(live|ready)$/.test(parsed.pathname)
  )
    throw new ApiError("Unsupported Gateway route.");
  return parsed.pathname + parsed.search;
}
async function request<T>(
  path: string,
  options: Options,
  retry: boolean,
): Promise<T> {
  const { public: isPublic = false, query, ...init } = options;
  const route = new URL(gatewayPath(path), "http://gateway.local");
  Object.entries(query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== "") route.searchParams.set(k, String(v));
  });
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const session = readSession();
  if (!isPublic && session)
    headers.set("Authorization", `Bearer ${session.access_token}`);
  try {
    assertGatewayAvailable();
  } catch (error) {
    if (error instanceof GatewayCircuitOpenError) {
      throw new ApiError(error.message, error.status, error.code);
    }
    throw error;
  }
  let response: Response;
  try {
    response = await fetch(`/api/gateway${route.pathname}${route.search}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (isAbortError(error) || init.signal?.aborted) {
      throw error instanceof Error ? error : abortError();
    }
    recordGatewayResponse(502);
    throw new ApiError(
      "Cannot reach GlobalChat. Check your connection and retry.",
      undefined,
      "NETWORK_ERROR",
    );
  }
  recordGatewayResponse(response.status);
  if (response.status === 401 && !isPublic && retry && session?.refresh_token) {
    try {
      await rotateSession(session.refresh_token);
    } catch (error) {
      throw error;
    }
    return request<T>(path, options, false);
  }
  if (response.status === 401 && !isPublic) clearSession();
  const data: unknown =
    response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const fields: Record<string, string> = {};
    const retryHeader = response.headers.get("Retry-After");
    const retryDate = retryHeader && !/^\d+$/.test(retryHeader)
      ? Date.parse(retryHeader)
      : NaN;
    let retryAfter: number | undefined = retryHeader && /^\d+$/.test(retryHeader)
      ? Number(retryHeader)
      : Number.isFinite(retryDate)
        ? Math.max(0, Math.ceil((retryDate - Date.now()) / 1000))
        : undefined;
    let code = "REQUEST_FAILED",
      message =
        response.status === 403
          ? "You do not have permission to perform this action."
          : response.status === 429 ? "Too many requests. Please wait before retrying." : response.status === 409 ? "This change conflicts with the current resource state." : response.status === 422 ? "Please check the form values." : response.status === 503 ? "GlobalChat services are unavailable. Start the local gateway and dependent services, then retry." : response.status >= 500 ? "Service temporarily unavailable. Please retry." : "Request failed. Please retry.";
    if (data && typeof data === "object") {
      const issue =
        "error" in data && data.error && typeof data.error === "object"
          ? data.error
          : data;
      if ("details" in issue && issue.details && typeof issue.details === "object" && "retry_after" in issue.details && typeof issue.details.retry_after === "number") retryAfter = issue.details.retry_after;
      if ("code" in issue && typeof issue.code === "string") code = issue.code;
      if ("message" in issue && typeof issue.message === "string")
        message = issue.message;
      if ("detail" in issue && typeof issue.detail === "string")
        message = issue.detail;
      if ("detail" in issue && Array.isArray(issue.detail)) {
        message = issue.detail
          .map((entry) => {
            if (entry && typeof entry === "object" && "msg" in entry)
              return String((entry as { msg: string }).msg);
            return String(entry);
          })
          .join("; ");
      }
      for (const [key, value] of Object.entries(issue))
        if (Array.isArray(value) && value.every((x) => typeof x === "string"))
          fields[key] = value.join(" ");
      if (Object.keys(fields).length)
        message = Object.entries(fields)
          .map(([k, v]) => `${k}: ${v}`)
          .join("; ");
    }
    throw new ApiError(message, response.status, code, fields, retryAfter);
  }
  return data as T;
}
export function apiRequest<T>(path: string, options: Options = {}): Promise<T> {
  return request<T>(path, options, true);
}
export function jsonBody(value: object): RequestInit {
  return { body: JSON.stringify(value) };
}
