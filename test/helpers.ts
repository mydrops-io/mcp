import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ApiContext } from "../src/context.js";
import { createServer } from "../src/server.js";

export const TEST_BASE_URL = "https://api.example.test/v1";
export const TEST_KEY = "mdk_your_key_here";

/** One request the fake fetch received, with header names lower-cased and the body parsed. */
export interface Recorded {
  method: string;
  url: URL;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
}

/** What the fake answers: a status, an optional JSON (or raw string) body and headers. */
export interface FakeAnswer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * A fetch that never touches the network. Answers are taken in order; when
 * they run out, the last one repeats. Pass an Error to make the call reject.
 */
export function fakeFetch(...answers: Array<FakeAnswer | Error>) {
  const calls: Recorded[] = [];
  const queue = answers.length > 0 ? answers : [{ status: 200, body: {} }];
  const fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
    const raw = typeof init.body === "string" ? init.body : undefined;
    calls.push({
      method: init.method ?? "GET",
      url,
      path: url.pathname.replace(new URL(TEST_BASE_URL).pathname, ""),
      query: Object.fromEntries(url.searchParams.entries()),
      headers,
      body: raw === undefined ? undefined : JSON.parse(raw),
    });
    const answer = queue[Math.min(calls.length - 1, queue.length - 1)]!;
    if (answer instanceof Error) throw answer;
    const status = answer.status ?? 200;
    const text = answer.body === undefined ? null : typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body);
    return new Response(status === 204 ? null : text, { status, headers: answer.headers });
  };
  return { fetch, calls };
}

let keySeq = 0;
/** Deterministic idempotency keys for tests: key-0001, key-0002, ... */
export function sequentialKeys(): () => string {
  keySeq = 0;
  return () => `key-${String(++keySeq).padStart(4, "0")}`;
}

export function testContext(fetch: ApiContext["fetch"], overrides: Partial<ApiContext> = {}): ApiContext {
  return { apiKey: TEST_KEY, baseUrl: TEST_BASE_URL, fetch, newKey: sequentialKeys(), ...overrides };
}

/** An MCP client connected in memory to a fresh server for this context. */
export async function connect(ctx: ApiContext): Promise<Client> {
  const server = createServer(ctx);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientTransport);
  return client;
}

/** Call one tool and return the result, typed. */
export async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<CallToolResult> {
  return (await client.callTool({ name, arguments: args })) as CallToolResult;
}

/** The text twin of a result, parsed. */
export function textJson(result: CallToolResult): unknown {
  const first = result.content[0];
  if (!first || first.type !== "text") throw new Error("first content block is not text");
  // An error's text is "Error: <message>" on its first line, then the same JSON.
  return JSON.parse(result.isError ? first.text.slice(first.text.indexOf("\n") + 1) : first.text);
}
