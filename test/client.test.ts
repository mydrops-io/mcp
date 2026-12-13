import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apiRequest, errorFromResponse } from "../src/client.js";
import { contextFromEnv, DEFAULT_API_URL } from "../src/context.js";
import { fakeFetch, testContext, TEST_BASE_URL } from "./helpers.js";

describe("contextFromEnv", () => {
  it("reads MYDROPS_API_KEY and defaults the API to mydrops.io", () => {
    expect(contextFromEnv({ MYDROPS_API_KEY: " mdk_abc \n" })).toMatchObject({ apiKey: "mdk_abc", baseUrl: DEFAULT_API_URL });
    expect(DEFAULT_API_URL).toBe("https://mydrops.io/api/v1");
  });

  it("takes MYDROPS_API_URL without its trailing slashes", () => {
    expect(contextFromEnv({ MYDROPS_API_URL: "http://localhost:3000/api/v1//" }).baseUrl).toBe("http://localhost:3000/api/v1");
  });

  it("treats an unset or blank key as no key", () => {
    expect(contextFromEnv({}).apiKey).toBe("");
    expect(contextFromEnv({ MYDROPS_API_KEY: "   " }).apiKey).toBe("");
    expect(contextFromEnv({ MYDROPS_API_URL: "" }).baseUrl).toBe(DEFAULT_API_URL);
  });
});

describe("apiRequest", () => {
  it("never calls the API without a key and answers unauthorized with how to get one", async () => {
    const fake = fakeFetch();
    const res = await apiRequest(testContext(fake.fetch, { apiKey: "" }), { method: "GET", path: "/library" });
    expect(fake.calls).toHaveLength(0);
    expect(res).toMatchObject({ ok: false, error: { ok: false, code: "unauthorized", retryable: false } });
    if (res.ok) throw new Error("expected a failure");
    expect(res.error.fix).toMatch(/Settings > AI apps/);
    expect(res.error.fix).toMatch(/MYDROPS_API_KEY/);
  });

  it("builds the URL under the base and drops undefined query values", async () => {
    const fake = fakeFetch({ body: {} });
    await apiRequest(testContext(fake.fetch), { method: "GET", path: "/drops", query: { tag: "a b", kind: undefined, favorite: false, limit: 5 } });
    expect(fake.calls[0]!.url.toString()).toBe(`${TEST_BASE_URL}/drops?tag=a+b&favorite=false&limit=5`);
  });

  it("sends a JSON body only on writes, with Content-Type", async () => {
    const fake = fakeFetch({ body: {} });
    await apiRequest(testContext(fake.fetch), { method: "GET", path: "/library" });
    await apiRequest(testContext(fake.fetch), { method: "POST", path: "/projects", body: { name: "A" } });
    expect(fake.calls[0]!.headers["content-type"]).toBeUndefined();
    expect(fake.calls[1]!.headers["content-type"]).toBe("application/json");
    expect(fake.calls[1]!.body).toEqual({ name: "A" });
  });

  it("puts an Idempotency-Key on every POST, PATCH and DELETE, and none on GET", async () => {
    const fake = fakeFetch({ status: 204 });
    const ctx = testContext(fake.fetch);
    await apiRequest(ctx, { method: "GET", path: "/library" });
    await apiRequest(ctx, { method: "POST", path: "/projects", body: {} });
    await apiRequest(ctx, { method: "PATCH", path: "/projects/p1", body: {} });
    await apiRequest(ctx, { method: "DELETE", path: "/projects/p1" });
    await apiRequest(ctx, { method: "POST", path: "/drops", body: {}, idempotencyKey: "mine-123456" });
    expect(fake.calls.map((c) => c.headers["idempotency-key"])).toEqual([undefined, "key-0001", "key-0002", "key-0003", "mine-123456"]);
  });

  it("makes a random key by default", async () => {
    const fake = fakeFetch({ status: 204 });
    const ctx = { ...testContext(fake.fetch), newKey: undefined };
    await apiRequest(ctx, { method: "DELETE", path: "/drops/d1" });
    await apiRequest(ctx, { method: "DELETE", path: "/drops/d1" });
    const [a, b] = fake.calls.map((c) => c.headers["idempotency-key"]);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });

  it("answers a 204 as null and keeps X-Request-Id", async () => {
    const fake = fakeFetch({ status: 204, headers: { "X-Request-Id": "req_1" } });
    const res = await apiRequest(testContext(fake.fetch), { method: "DELETE", path: "/drops/d1" });
    expect(res).toEqual({ ok: true, status: 204, data: null, requestId: "req_1" });
  });
});

describe("error mapping", () => {
  async function failWith(status: number, body: unknown, headers: Record<string, string> = {}) {
    const fake = fakeFetch({ status, body, headers });
    const res = await apiRequest(testContext(fake.fetch), { method: "POST", path: "/drops", body: { url: "https://example.com" } });
    if (res.ok) throw new Error("expected a failure");
    return res.error;
  }

  it("keeps a 402 limit_reached's message, request_id and limit, and never marks it retryable", async () => {
    const limit = { code: "limit_reached", meter: "drops", limit: 1000, usage: 1000, adding: 1, plan: "free", upgrade: { plan: "starter", path: "/app?settings=billing" } };
    const error = await failWith(402, {
      error: { code: "limit_reached", message: "This workspace has used its drops on the Free plan.", retryable: false, request_id: "req_402", limit },
    });
    expect(error).toEqual({
      ok: false,
      code: "limit_reached",
      message: "This workspace has used its drops on the Free plan.",
      retryable: false,
      request_id: "req_402",
      limit,
      fix: expect.stringMatching(/Don't retry/) as string,
    });
  });

  it("maps a 401 to unauthorized, not retryable, with a fix pointing at Settings > AI apps", async () => {
    const error = await failWith(401, { error: { code: "unauthorized", message: "The key was revoked.", retryable: false } });
    expect(error).toMatchObject({ ok: false, code: "unauthorized", message: "The key was revoked.", retryable: false });
    expect(error.fix).toMatch(/Settings > AI apps/);
  });

  it("keeps the server's own fix when it sends one", async () => {
    const error = await failWith(400, { error: { code: "invalid_request", message: "Unknown category.", retryable: false, fix: "Use one of: design, research, other." } });
    expect(error.fix).toBe("Use one of: design, research, other.");
  });

  it("maps a 429 rate_limited to retryable and says when from Retry-After", async () => {
    const error = await failWith(429, { error: { code: "rate_limited", message: "Too many requests." } }, { "Retry-After": "30" });
    expect(error).toMatchObject({ ok: false, code: "rate_limited", retryable: true });
    expect(error.fix).toMatch(/30 seconds/);
  });

  it("says one second in the singular", async () => {
    const error = await failWith(429, { error: { code: "rate_limited", message: "Too many requests." } }, { "Retry-After": "1" });
    expect(error.fix).toBe("Wait 1 second, then retry.");
  });

  it("keeps a 429 key_limit_reached not retryable", async () => {
    const error = await failWith(429, { error: { code: "key_limit_reached", message: "This key's daily drops are used.", retryable: false } });
    expect(error).toMatchObject({ code: "key_limit_reached", retryable: false });
  });

  it("marks idempotency_in_progress retryable when the body does not say", async () => {
    const error = await failWith(409, { error: { code: "idempotency_in_progress", message: "Still running." } });
    expect(error.retryable).toBe(true);
  });

  it("maps a status with no error body by its HTTP code and takes request_id from X-Request-Id", async () => {
    const error = await failWith(500, "<html>Bad gateway</html>", { "X-Request-Id": "req_500" });
    expect(error).toMatchObject({ ok: false, code: "internal", retryable: true, request_id: "req_500" });
    const forbidden = await failWith(403, "");
    expect(forbidden).toMatchObject({ code: "insufficient_scope", retryable: false });
    expect(forbidden.fix).toMatch(/read and write/);
    const missing = await failWith(404, "Not Found");
    expect(missing).toMatchObject({ code: "not_found", retryable: false });
  });

  it("answers a suspended account as final: not retryable, and points to MyDrops support", async () => {
    const error = await failWith(403, { error: { code: "account_suspended", message: "This account is suspended." } });
    expect(error).toMatchObject({ ok: false, code: "account_suspended", message: "This account is suspended.", retryable: false });
    expect(error.fix).toMatch(/mydrops@ridio\.io/);
    expect(error.fix).not.toMatch(/owner|admin can/);
    expect(error.fix).toMatch(/Do not retry/);
  });

  it("reads the app-style { error: code } body too", async () => {
    const error = await failWith(413, { error: "file_too_large" });
    expect(error).toMatchObject({ code: "file_too_large", retryable: false });
  });

  it("answers a network failure as network_error, retryable", async () => {
    const fake = fakeFetch(new TypeError("fetch failed"));
    const res = await apiRequest(testContext(fake.fetch), { method: "GET", path: "/library" });
    expect(res).toMatchObject({ ok: false, error: { code: "network_error", retryable: true } });
  });

  it("answers a 200 that is not JSON as an error, so a wrong MYDROPS_API_URL shows", async () => {
    const fake = fakeFetch({ status: 200, body: "<html>Welcome</html>" });
    const res = await apiRequest(testContext(fake.fetch), { method: "GET", path: "/library" });
    if (res.ok) throw new Error("expected a failure");
    expect(res.error.code).toBe("internal");
    expect(res.error.fix).toMatch(/MYDROPS_API_URL/);
  });

  it("gives up after the timeout and says so", async () => {
    const hang = (_url: string, init: RequestInit = {}) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const res = await apiRequest(testContext(hang, { timeoutMs: 20 }), { method: "GET", path: "/library" });
    expect(res).toMatchObject({ ok: false, error: { code: "timeout", retryable: true } });
  });
});

describe("a fix on every error", () => {
  const contract = JSON.parse(readFileSync(new URL("../tools.contract.json", import.meta.url), "utf8")) as {
    errors: Record<string, { status: number; fix: string }>;
  };

  it("for each code MyDrops can send, even when its answer carries no fix", () => {
    for (const [code, { status }] of Object.entries(contract.errors)) {
      const error = errorFromResponse(status, { error: { code, message: "Something." } });
      expect(typeof error.fix, code).toBe("string");
      expect(String(error.fix).length, code).toBeGreaterThan(20);
    }
  });

  it("in the hosted server's words where this package has none of its own", () => {
    const error = errorFromResponse(404, { error: { code: "not_found", message: "No such drop." } });
    expect(error.fix).toBe(contract.errors.not_found!.fix);
  });

  it("for a code no table knows", () => {
    expect(errorFromResponse(418, { error: { code: "teapot", message: "I'm a teapot." } }).fix).toMatch(/\w/);
  });
});
