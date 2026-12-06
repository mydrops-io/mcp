export const DEFAULT_API_URL = "https://mydrops.io/api/v1";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiContext {
  /** An `mdk_` key. Empty means no key: every tool refuses without calling the API. */
  apiKey: string;
  /** The REST API's base, no trailing slash. */
  baseUrl: string;
  /** The fetch to use; the global one when unset (tests pass a fake). */
  fetch?: FetchLike;
  /** Makes an Idempotency-Key for a write that has none; a random UUID when unset. */
  newKey?: () => string;
  /** How long one request may take, in milliseconds. */
  timeoutMs?: number;
}

/** The context for the stdio server, from MYDROPS_API_KEY and MYDROPS_API_URL. */
export function contextFromEnv(env: Record<string, string | undefined> = process.env): ApiContext {
  const url = env.MYDROPS_API_URL?.trim() || DEFAULT_API_URL;
  return {
    apiKey: env.MYDROPS_API_KEY?.trim() ?? "",
    baseUrl: url.replace(/\/+$/, ""),
  };
}
