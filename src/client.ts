import { randomUUID } from "node:crypto";
import { CONTRACT } from "./contract.js";
import type { ApiContext } from "./context.js";
import { USER_AGENT } from "./version.js";

export type Method = "GET" | "POST" | "PATCH" | "DELETE";
export type Query = Record<string, string | number | boolean | undefined>;

export interface ApiCall {
  method: Method;
  /** Under the base URL, starting with a slash. Encode path segments with `segment()`. */
  path: string;
  query?: Query;
  body?: unknown;
  /** Sent as Idempotency-Key on a write. One is made when it is unset. */
  idempotencyKey?: string;
}

/** A failure, in the shape every tool returns it: the REST error body plus `ok: false`. */
export interface ToolError {
  ok: false;
  code: string;
  message: string;
  retryable: boolean;
  fix?: unknown;
  limit?: unknown;
  request_id?: string;
  [extra: string]: unknown;
}

export type ApiResponse = { ok: true; status: number; data: unknown; requestId?: string } | { ok: false; error: ToolError };

export const DEFAULT_TIMEOUT_MS = 30_000;

const KEY_FIX =
  "Make a key in MyDrops > Settings > AI apps and set it as MYDROPS_API_KEY in this MCP server's env config. " +
  "Clients that support OAuth can connect to https://mydrops.io/mcp and sign in instead.";

/** The answer for every tool when MYDROPS_API_KEY is not set. */
export function missingKeyError(): ToolError {
  return {
    ok: false,
    code: "unauthorized",
    message: "No MyDrops API key is set, so this server cannot read or save drops.",
    retryable: false,
    fix: KEY_FIX,
  };
}

/** A request this server refuses before it reaches MyDrops. */
export function invalidRequest(message: string, fix: string): ToolError {
  return { ok: false, code: "invalid_request", message, retryable: false, fix };
}

/** One path segment, encoded. */
export function segment(value: string): string {
  return encodeURIComponent(value);
}

/** The code for a status when the body carries none (the contract's Errors table). */
const CODE_FOR_STATUS: Record<number, string> = {
  400: "invalid_request",
  401: "unauthorized",
  402: "limit_reached",
  403: "insufficient_scope",
  404: "not_found",
  409: "conflict",
  410: "upload_expired",
  413: "file_too_large",
  429: "rate_limited",
  503: "not_configured",
};

/** Codes worth retrying when the body does not say (the contract's Retry column). */
const RETRYABLE = new Set(["idempotency_in_progress", "rate_limited", "internal", "network_error", "timeout"]);

const DEFAULT_FIX: Record<string, string> = {
  unauthorized: "The key is missing, revoked or expired, or its person left the workspace. Make a new key in MyDrops > Settings > AI apps. Do not retry with the same key.",
  insufficient_scope: "This key can only read. Make a read and write key in MyDrops > Settings > AI apps.",
  account_suspended: "MyDrops suspended this account, so its keys and sign-ins stopped working. Tell the person to contact mydrops@ridio.io if they think it's a mistake. Do not retry.",
};

/** What to do about a failure no table knows. */
const GENERIC_FIX = "Make the same call once more. If it fails again, tell the person what the message says.";

function codeFor(status: number): string {
  return CODE_FOR_STATUS[status] ?? (status >= 500 ? "internal" : "invalid_request");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** `Retry-After` as seconds, when it is a plain number. */
function retryAfterSeconds(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value.trim())) return undefined;
  return Number(value.trim());
}

/** The tool error for a non-2xx answer, from the REST error body when there is one. */
export function errorFromResponse(status: number, body: unknown, requestId?: string, retryAfter?: number): ToolError {
  const raw = isObject(body) ? body.error : undefined;
  // REST answers { error: { code, ... } }; the app's own routes answer { error: "code" }.
  const envelope = isObject(raw) ? raw : typeof raw === "string" ? { code: raw } : {};
  const code = typeof envelope.code === "string" && envelope.code ? envelope.code : codeFor(status);
  const error: ToolError = {
    ok: false,
    code,
    message: typeof envelope.message === "string" && envelope.message ? envelope.message : `MyDrops answered HTTP ${status} (${code}).`,
    retryable: typeof envelope.retryable === "boolean" ? envelope.retryable : RETRYABLE.has(code),
  };
  const requestIdOut = typeof envelope.request_id === "string" ? envelope.request_id : requestId;
  if (requestIdOut) error.request_id = requestIdOut;

  if (envelope.fix !== undefined) {
    error.fix = envelope.fix;
  } else if (code === "rate_limited" && retryAfter !== undefined) {
    error.fix = `Wait ${retryAfter} second${retryAfter === 1 ? "" : "s"}, then retry.`;
  } else if (DEFAULT_FIX[code]) {
    error.fix = DEFAULT_FIX[code];
  } else if (status === 404 && !isObject(raw)) {
    error.fix = "If every call answers not_found, MyDrops may not have agent access on yet, or MYDROPS_API_URL points at the wrong server.";
  } else {
    // The hosted server's own fix for the code, so the package says what https://mydrops.io/mcp says.
    error.fix = CONTRACT.errors[code]?.fix ?? GENERIC_FIX;
  }
  if (envelope.limit !== undefined) error.limit = envelope.limit;
  return error;
}

function buildUrl(ctx: ApiContext, path: string, query?: Query): string {
  const url = new URL(`${ctx.baseUrl}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * One call to the MyDrops REST API. Never throws: a failure comes back as a
 * ToolError. Without a key it answers `unauthorized` and sends nothing.
 */
export async function apiRequest(ctx: ApiContext, call: ApiCall): Promise<ApiResponse> {
  if (!ctx.apiKey) return { ok: false, error: missingKeyError() };

  const headers: Record<string, string> = {
    Authorization: `Bearer ${ctx.apiKey}`,
    Accept: "application/json",
    "User-Agent": USER_AGENT,
    "X-MyDrops-Client": "mcp-stdio",
  };
  if (call.method !== "GET") headers["Idempotency-Key"] = call.idempotencyKey ?? (ctx.newKey ?? randomUUID)();
  let body: string | undefined;
  if (call.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(call.body);
  }

  const doFetch = ctx.fetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timeoutMs = ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  let text: string;
  try {
    response = await doFetch(buildUrl(ctx, call.path, call.query), { method: call.method, headers, body, signal: controller.signal });
    text = await response.text();
  } catch (err) {
    const timedOut = controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
    const retryHint = call.method === "GET" ? "Retry once." : "Retry once; a retry with the same idempotency_key cannot save twice.";
    return {
      ok: false,
      error: timedOut
        ? { ok: false, code: "timeout", message: `MyDrops did not answer within ${timeoutMs / 1000} seconds.`, retryable: true, fix: retryHint }
        : {
            ok: false,
            code: "network_error",
            message: `Could not reach MyDrops at ${ctx.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
            retryable: true,
            fix: `Check the network connection and MYDROPS_API_URL, then retry.`,
          },
    };
  } finally {
    clearTimeout(timer);
  }

  const requestId = response.headers.get("x-request-id") ?? undefined;
  const parsed = text ? parseJson(text) : ({ ok: true, value: null } as const);

  if (!response.ok) {
    return {
      ok: false,
      error: errorFromResponse(response.status, parsed.ok ? parsed.value : undefined, requestId, retryAfterSeconds(response.headers.get("retry-after"))),
    };
  }
  if (!parsed.ok) {
    const error: ToolError = {
      ok: false,
      code: "internal",
      message: `MyDrops answered HTTP ${response.status} with something other than JSON.`,
      retryable: false,
      fix: "Check that MYDROPS_API_URL points at the MyDrops API (https://mydrops.io/api/v1).",
    };
    if (requestId) error.request_id = requestId;
    return { ok: false, error };
  }
  return requestId ? { ok: true, status: response.status, data: parsed.value, requestId } : { ok: true, status: response.status, data: parsed.value };
}
