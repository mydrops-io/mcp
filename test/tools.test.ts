import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { call, connect, fakeFetch, testContext, textJson, TEST_KEY, type FakeAnswer } from "./helpers.js";
import { USER_AGENT } from "../src/version.js";

/**
 * Every tool against a fake REST API: the method, path, query, body and
 * headers it sends, and the result it hands back. No network.
 */

const card = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: "link",
  title: `Drop ${id}`,
  url: `https://example.com/${id}`,
  app_url: `https://mydrops.io/app?drop=${id}`,
  platform: "web",
  source: "agent",
  summary: "A summary.",
  note: null,
  categories: ["design"],
  tags: ["sidebar"],
  projects: [{ id: "p1", name: "Redesign" }],
  favorite: false,
  pinned: false,
  color: null,
  status: "ready",
  file: null,
  saved_at: "2026-12-04T09:12:00Z",
  updated_at: "2026-12-04T09:12:05Z",
  ...extra,
});

let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});

async function run(name: string, args: Record<string, unknown>, ...answers: FakeAnswer[]) {
  const fake = fakeFetch(...answers);
  client = await connect(testContext(fake.fetch));
  const result = await call(client, name, args);
  return { result, calls: fake.calls };
}

function expectReadHeaders(headers: Record<string, string>) {
  expect(headers.authorization).toBe(`Bearer ${TEST_KEY}`);
  expect(headers["user-agent"]).toBe(USER_AGENT);
  expect(headers["x-mydrops-client"]).toBe("mcp-stdio");
  expect(headers.accept).toBe("application/json");
  expect(headers["idempotency-key"]).toBeUndefined();
}

function expectWriteHeaders(headers: Record<string, string>, key: string) {
  expect(headers.authorization).toBe(`Bearer ${TEST_KEY}`);
  expect(headers["user-agent"]).toBe(USER_AGENT);
  expect(headers["x-mydrops-client"]).toBe("mcp-stdio");
  expect(headers["idempotency-key"]).toBe(key);
}

describe("search", () => {
  it("calls GET /search with q and the filters given, and hands back the answer", async () => {
    const body = { results: [{ id: "d1", title: "Onboarding", url: "https://mydrops.io/app?drop=d1", snippet: "...", kind: "link", categories: ["design"], projects: [], saved_at: "2026-11-02T00:00:00Z", where: "title" }], mode: "hybrid" };
    const { result, calls } = await run(
      "search",
      { query: "onboarding design", category: "design", project: "p1", tag: "ux", kind: "link", saved_after: "2026-11-01", saved_before: "2026-11-30", include_archived: true, limit: 5 },
      { body },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.path).toBe("/search");
    expect(calls[0]!.query).toEqual({
      q: "onboarding design",
      category: "design",
      project: "p1",
      tag: "ux",
      kind: "link",
      saved_after: "2026-11-01",
      saved_before: "2026-11-30",
      limit: "5",
    });
    expect(calls[0]!.body).toBeUndefined();
    expectReadHeaders(calls[0]!.headers);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(body);
    expect(textJson(result)).toEqual(body);
  });

  it("sends every filter the contract gives search, favorite, pinned and by_me included", async () => {
    const { result, calls } = await run("search", { query: "pricing", favorite: true, pinned: false, by_me: true, unread: true, source: ["agent", "kakao"], color: "red" }, { body: { results: [], mode: "keyword" } });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.query).toEqual({ q: "pricing", favorite: "true", pinned: "false", by_me: "true", unread: "true", source: "agent,kakao", color: "red", limit: "10" });
  });

  it("takes a full ISO 8601 time as well as a date, as the hosted server does", async () => {
    const { calls } = await run(
      "search",
      { query: "q", saved_after: "2026-11-01T09:00Z", saved_before: "2026-11-30T18:30:00.5+09:00" },
      { body: { results: [], mode: "keyword" } },
    );
    expect(calls[0]!.query).toMatchObject({ saved_after: "2026-11-01T09:00Z", saved_before: "2026-11-30T18:30:00.5+09:00" });
  });

  it("sends the query and the default limit when no filter is given", async () => {
    const { calls } = await run("search", { query: "sidebar" }, { body: { results: [], mode: "keyword" } });
    expect(calls[0]!.query).toEqual({ q: "sidebar", limit: "10" });
  });

  it("refuses an empty query before calling MyDrops", async () => {
    const { result, calls } = await run("search", { query: "" });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("fetch", () => {
  it("calls GET /drops/:id with from and shapes the drop as id, title, text, url and metadata", async () => {
    const body = { ...card("d 1"), text: "Full text.", next_from: 3, author: "Ada" };
    const { result, calls } = await run("fetch", { id: "d 1", from: 2 }, { body });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.url.pathname).toBe("/v1/drops/d%201");
    expect(calls[0]!.query).toEqual({ from: "2" });
    expectReadHeaders(calls[0]!.headers);
    const out = result.structuredContent as Record<string, unknown>;
    expect(out.id).toBe("d 1");
    expect(out.title).toBe("Drop d 1");
    expect(out.text).toBe("Full text.");
    expect(out.url).toBe("https://mydrops.io/app?drop=d 1");
    const metadata = out.metadata as Record<string, unknown>;
    expect(metadata.source_url).toBe("https://example.com/d 1");
    expect(metadata.next_from).toBe(3);
    expect(metadata.author).toBe("Ada");
    expect(metadata.kind).toBe("link");
    expect(metadata.categories).toEqual(["design"]);
    expect(metadata.saved_at).toBe("2026-12-04T09:12:00Z");
    expect(metadata).not.toHaveProperty("download_url");
    expect(textJson(result)).toEqual(out);
  });

  it("adds a signed download_url for a file drop from GET /drops/:id/file", async () => {
    const file = { id: "f1", name: "deck.pdf", ext: "pdf", size: 1200, mime: "application/pdf" };
    const { result, calls } = await run(
      "fetch",
      { id: "d2" },
      { body: { ...card("d2", { kind: "file", file }), text: "Page 1", next_from: null } },
      { body: { url: "https://files.example.test/signed", expires_at: "2026-12-06T10:10:00Z" } },
    );
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /drops/d2", "GET /drops/d2/file"]);
    const metadata = (result.structuredContent as { metadata: Record<string, unknown> }).metadata;
    expect(metadata.file).toEqual(file);
    expect(metadata.download_url).toBe("https://files.example.test/signed");
    expect(metadata.next_from).toBeNull();
  });

  it("still answers when the signed download link cannot be made", async () => {
    const file = { id: "f1", name: "deck.pdf", ext: "pdf", size: 1200, mime: "application/pdf" };
    const { result } = await run(
      "fetch",
      { id: "d2" },
      { body: { ...card("d2", { kind: "file", file }), text: "Page 1" } },
      { status: 503, body: { error: { code: "not_configured", message: "Files storage is not set up.", retryable: false } } },
    );
    expect(result.isError).toBeFalsy();
    expect((result.structuredContent as { metadata: Record<string, unknown> }).metadata).not.toHaveProperty("download_url");
  });
});

describe("list_drops", () => {
  it("calls GET /drops with the filters and answers drops, has_more and next_cursor", async () => {
    const { result, calls } = await run(
      "list_drops",
      { category: "design", project: "p1", tag: "ux", kind: "image", platform: "x", favorite: true, archived: false, saved_after: "2026-01-01", saved_before: "2026-12-31", sort: "updated_desc", limit: 50, cursor: "abc" },
      { body: { data: [card("d1")], has_more: true, next_cursor: "def" } },
    );
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.path).toBe("/drops");
    expect(calls[0]!.query).toEqual({
      category: "design",
      project: "p1",
      tag: "ux",
      kind: "image",
      platform: "x",
      favorite: "true",
      saved_after: "2026-01-01",
      saved_before: "2026-12-31",
      sort: "updated_desc",
      limit: "50",
      cursor: "abc",
    });
    expectReadHeaders(calls[0]!.headers);
    expect(result.structuredContent).toEqual({ drops: [card("d1")], has_more: true, next_cursor: "def" });
  });

  it("sends source, one or a list, as one comma-separated query value", async () => {
    const { calls } = await run("list_drops", { source: ["agent", "kakao"] }, { body: { data: [], has_more: false, next_cursor: null } });
    expect(calls[0]!.query).toMatchObject({ source: "agent,kakao" });
    const one = await run("search", { query: "sidebar", source: "manual" }, { body: { results: [], mode: "keyword" } });
    expect(one.calls[0]!.query).toMatchObject({ q: "sidebar", source: "manual" });
  });

  it("keeps the tool's own cap of 50 a page", async () => {
    const { result, calls } = await run("list_drops", { limit: 51 });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("get_library", () => {
  it("calls GET /library and hands the answer back as it is", async () => {
    const body = {
      person: { id: "u1", name: "Ada", email: null },
      workspace: { id: "w1", name: "Ada's drops", personal: true, role: "owner" },
      scopes: ["mydrops:read", "mydrops:write"],
      categories: [{ slug: "design", name: "Design", description: "UI work", count: 3 }],
      projects: [{ id: "p1", name: "Redesign", count: 2 }],
      tags: [{ name: "sidebar", count: 2 }],
      totals: { drops: 3, unread: 1 },
      plan: { plan: "free", limits: {}, usage: {} },
    };
    const { result, calls } = await run("get_library", {}, { body });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /library"]);
    expect(calls[0]!.query).toEqual({});
    expectReadHeaders(calls[0]!.headers);
    expect(result.structuredContent).toEqual(body);
  });
});

describe("save", () => {
  it("calls POST /drops with the filing fields and the caller's idempotency key", async () => {
    const body = { drop: card("d9"), created: true, filed: { category: "research", project: "Redesign", tags: ["ai"], by: "you" } };
    const { result, calls } = await run(
      "save",
      { url: "https://example.com/post", title: "A post", note: "Read later", category: "research", project: "Redesign", tags: ["ai"], idempotency_key: "save-2026-12-06-001" },
      { status: 201, body },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/drops");
    expect(calls[0]!.query).toEqual({});
    expect(calls[0]!.body).toEqual({ url: "https://example.com/post", title: "A post", note: "Read later", category: "research", project: "Redesign", tags: ["ai"] });
    expectWriteHeaders(calls[0]!.headers, "save-2026-12-06-001");
    expect(calls[0]!.headers["content-type"]).toBe("application/json");
    expect(result.structuredContent).toEqual(body);
  });

  it("makes its own idempotency key when the caller has none", async () => {
    const { calls } = await run("save", { text: "Notes from the call" }, { status: 201, body: { drop: card("d1"), created: true, filed: {} } });
    expect(calls[0]!.body).toEqual({ text: "Notes from the call" });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
  });

  it("finishes an upload with upload_id", async () => {
    const { calls } = await run("save", { upload_id: "up1", title: "Deck" }, { status: 201, body: { drop: card("d1"), created: true, filed: {} } });
    expect(calls[0]!.body).toEqual({ upload_id: "up1", title: "Deck" });
  });

  it("answers an existing link with created false", async () => {
    const body = { drop: card("d1"), created: false, filed: { category: "design", project: null, tags: [], by: "mydrops" } };
    const { result } = await run("save", { url: "https://example.com/1" }, { status: 200, body });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(body);
  });

  it("refuses a save with no url, text or upload_id before calling MyDrops", async () => {
    const { result, calls } = await run("save", { title: "Nothing to save" });
    expect(calls).toHaveLength(0);
    expect(result.isError).toBe(true);
    expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request", retryable: false });
    expect((textJson(result) as { fix: string }).fix).toMatch(/url, text or upload_id/);
  });

  it("sends items in the body, each with its own idempotency key, and hands back results", async () => {
    const body = {
      results: [
        { index: 0, ok: true, drop: card("d1"), created: true, filed: { category: "design", project: null, tags: [], by: "mydrops" } },
        { index: 1, ok: false, error: { code: "not_found", message: "No such upload.", retryable: false } },
      ],
      saved: 1,
      failed: 1,
    };
    const items = [
      { url: "https://example.com/1", idempotency_key: "item-2026-12-06-1" },
      { upload_id: "up-gone", title: "Deck", idempotency_key: "item-2026-12-06-2" },
    ];
    const { result, calls } = await run("save", { items }, { status: 200, body });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/drops");
    // Each item keeps its own key in the body; the request has a key of its own.
    expect(calls[0]!.body).toEqual({ items });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(body);
  });

  it("leaves items beside other fields for MyDrops to refuse, with its fix", async () => {
    const error = { code: "invalid_request", message: "A field is missing or wrong.", retryable: false, fix: "url: with items, send url on each item, not beside items" };
    const { result, calls } = await run("save", { url: "https://example.com", items: [{ text: "a" }] }, { status: 400, body: { error } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ url: "https://example.com", items: [{ text: "a" }] });
    expect(result.isError).toBe(true);
    expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request" });
  });

  it("refuses more than 20 items before calling MyDrops", async () => {
    const items = Array.from({ length: 21 }, (_, i) => ({ text: `note ${i}` }));
    const { result, calls } = await run("save", { items });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("refuses more than 20 tags", async () => {
    const tags = Array.from({ length: 21 }, (_, i) => `t${i}`);
    const { result, calls } = await run("save", { url: "https://example.com", tags });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("upload_file", () => {
  const sha256 = "a".repeat(64);

  it("calls POST /uploads and hands back the signed URL to PUT the bytes to", async () => {
    const body = { upload_id: "up1", method: "PUT", url: "https://files.example.test/put?sig=1", headers: { "Content-Type": "application/pdf" }, expires_at: "2026-12-06T10:10:00Z" };
    const { result, calls } = await run("upload_file", { name: "deck.pdf", size: 1200, sha256, mime: "application/pdf" }, { status: 201, body });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/uploads");
    expect(calls[0]!.body).toEqual({ name: "deck.pdf", size: 1200, sha256, mime: "application/pdf" });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual(body);
  });

  it("answers a duplicate as it comes", async () => {
    const body = { duplicate: card("d1") };
    const { result } = await run("upload_file", { name: "deck.pdf", size: 1200, sha256, mime: "application/pdf" }, { body });
    expect(result.structuredContent).toEqual(body);
  });

  it("refuses a file over 64 MB before calling, and points to the REST parts routes and the CLI", async () => {
    const { result, calls } = await run("upload_file", { name: "talk.mov", size: 64 * 1024 * 1024 + 1, sha256, mime: "video/quicktime" });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
    const error = textJson(result) as { code: string; fix: string };
    expect(error.code).toBe("invalid_request");
    expect(error.fix).toMatch(/\/uploads.*\/parts.*\/complete/);
    expect(error.fix).toMatch(/npx mydrops/);
  });

  it("refuses a sha256 that is not 64 hex characters", async () => {
    const { result, calls } = await run("upload_file", { name: "deck.pdf", size: 1200, sha256: "abc", mime: "application/pdf" });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("update_drops", () => {
  it("calls POST /drops/bulk with the ids and every change as the patch", async () => {
    const { result, calls } = await run(
      "update_drops",
      { ids: ["d1", "d2"], categories: ["design"], add_tags: ["ux"], remove_tags: ["old"], add_to_project: "p1", remove_from_project: "p2", favorite: true, archived: false, pinned: true },
      { body: { drops: [card("d1"), card("d2")] } },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/drops/bulk");
    expect(calls[0]!.body).toEqual({
      ids: ["d1", "d2"],
      patch: { categories: ["design"], add_tags: ["ux"], remove_tags: ["old"], add_to_project: "p1", remove_from_project: "p2", favorite: true, pinned: true },
    });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual({ drops: [card("d1"), card("d2")] });
  });

  it("sends title and note for one drop", async () => {
    const { calls } = await run("update_drops", { ids: ["d1"], title: "New title", note: "A note" }, { body: { drops: [card("d1")] } });
    expect(calls[0]!.body).toEqual({ ids: ["d1"], patch: { title: "New title", note: "A note" } });
  });

  it("still reads a list-shaped { data } answer as drops (fallback)", async () => {
    const { result } = await run("update_drops", { ids: ["d1"], favorite: true }, { body: { data: [card("d1")] } });
    expect(result.structuredContent).toEqual({ drops: [card("d1")] });
  });

  it("refuses a title for more than one drop before calling MyDrops", async () => {
    const { result, calls } = await run("update_drops", { ids: ["d1", "d2"], title: "Same title" });
    expect(calls).toHaveLength(0);
    expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request" });
  });

  it("refuses an update with nothing to change", async () => {
    const { result, calls } = await run("update_drops", { ids: ["d1"] });
    expect(calls).toHaveLength(0);
    expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request" });
  });

  it("refuses more than 100 ids", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `d${i}`);
    const { result, calls } = await run("update_drops", { ids, favorite: true });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("delete_drops", () => {
  it("calls POST /drops/bulk-delete once with the ids and one key, and hands back trashed", async () => {
    const { result, calls } = await run("delete_drops", { ids: ["d1", "d2"] }, { body: { trashed: ["d1", "d2"] } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/drops/bulk-delete");
    expect(calls[0]!.query).toEqual({});
    expect(calls[0]!.body).toEqual({ ids: ["d1", "d2"], restore: false });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual({ trashed: ["d1", "d2"] });
  });

  it("sends restore true and hands back the restored cards", async () => {
    const { result, calls } = await run("delete_drops", { ids: ["d1"], restore: true }, { body: { restored: [card("d1")] } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe("/drops/bulk-delete");
    expect(calls[0]!.body).toEqual({ ids: ["d1"], restore: true });
    expect(result.structuredContent).toEqual({ restored: [card("d1")] });
  });

  it("answers a failure as the error, with nothing else sent", async () => {
    const { result, calls } = await run(
      "delete_drops",
      { ids: ["d1", "d2"] },
      { status: 429, body: { error: { code: "rate_limited", message: "Too many requests.", retryable: true } }, headers: { "Retry-After": "20" } },
    );
    expect(calls).toHaveLength(1);
    expect(result.isError).toBe(true);
    expect(textJson(result)).toMatchObject({ ok: false, code: "rate_limited", retryable: true });
  });

  it("refuses more than 100 ids", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `d${i}`);
    const { result, calls } = await run("delete_drops", { ids });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("manage_projects", () => {
  it("creates with POST /projects", async () => {
    const project = { id: "p9", name: "Redesign", icon: "palette", color: "blue", count: 0 };
    const { result, calls } = await run("manage_projects", { action: "create", name: "Redesign", icon: "palette", color: "blue" }, { status: 201, body: { project } });
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/projects");
    expect(calls[0]!.body).toEqual({ name: "Redesign", icon: "palette", color: "blue" });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual({ project });
  });

  it("renames with PATCH /projects/:id", async () => {
    const project = { id: "p9", name: "Redesign 2", icon: null, color: null, count: 4 };
    const { result, calls } = await run("manage_projects", { action: "rename", id: "p9", name: "Redesign 2" }, { body: project });
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.path).toBe("/projects/p9");
    expect(calls[0]!.body).toEqual({ name: "Redesign 2" });
    expect(result.structuredContent).toEqual({ project });
  });

  it("deletes with DELETE /projects/:id and answers deleted", async () => {
    const { result, calls } = await run("manage_projects", { action: "delete", id: "p9" }, { status: 204 });
    expect(calls[0]!.method).toBe("DELETE");
    expect(calls[0]!.path).toBe("/projects/p9");
    expect(calls[0]!.body).toBeUndefined();
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual({ deleted: "p9" });
  });

  it("refuses create without a name and rename or delete without an id", async () => {
    for (const args of [{ action: "create" }, { action: "rename", name: "X" }, { action: "delete" }]) {
      const { result, calls } = await run("manage_projects", args);
      expect(calls).toHaveLength(0);
      expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request" });
      await client?.close();
    }
  });
});

describe("manage_categories", () => {
  it("creates with POST /categories", async () => {
    const category = { slug: "research", name: "Research", description: "Papers and reports", count: 0 };
    const { result, calls } = await run(
      "manage_categories",
      { action: "create", name: "Research", description: "Papers and reports", auto_archive: false },
      { status: 201, body: { category } },
    );
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/categories");
    expect(calls[0]!.body).toEqual({ name: "Research", description: "Papers and reports" });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual({ category });
  });

  it("updates with PATCH /categories/:slug", async () => {
    const category = { slug: "research", name: "Research", description: "Papers", count: 3 };
    const { result, calls } = await run("manage_categories", { action: "update", slug: "research", description: "Papers", auto_archive: true }, { body: { category } });
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.path).toBe("/categories/research");
    expect(calls[0]!.body).toEqual({ description: "Papers" });
    expect(result.structuredContent).toEqual({ category });
  });

  it("deletes with DELETE /categories/:slug and says its drops moved to other", async () => {
    const { result, calls } = await run("manage_categories", { action: "delete", slug: "research" }, { status: 204 });
    expect(calls[0]!.method).toBe("DELETE");
    expect(calls[0]!.path).toBe("/categories/research");
    expect(result.structuredContent).toEqual({ deleted: "research", moved_to: "other" });
  });

  it("refuses update or delete without a slug, and an update with nothing to change", async () => {
    for (const args of [{ action: "update", name: "X" }, { action: "delete" }, { action: "update", slug: "research" }, { action: "create" }]) {
      const { result, calls } = await run("manage_categories", args);
      expect(calls).toHaveLength(0);
      expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request" });
      await client?.close();
    }
  });
});

// Row colours (hosted server 1.1.0): two tools, a filter on search and list_drops, and a field on
// update_drops. Names resolve on MyDrops; a list goes as one comma-separated value.
describe("colors", () => {
  const red = { id: "red", name: "Red", hex: null, preset: true, count: 2 };
  const client = { id: "6f1c", name: "Client work", hex: "#3366ff", preset: false, count: 0 };

  it("list_colors calls GET /colors and answers colors", async () => {
    const { result, calls } = await run("list_colors", {}, { body: { data: [red, client], has_more: false, next_cursor: null } });
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.path).toBe("/colors");
    expectReadHeaders(calls[0]!.headers);
    expect(result.structuredContent).toEqual({ colors: [red, client] });
  });

  it("create_color calls POST /colors with name and hex, and answers the color", async () => {
    const { result, calls } = await run("create_color", { name: "Client work", hex: "#3366FF" }, { status: 201, body: { color: client } });
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/colors");
    expect(calls[0]!.body).toEqual({ name: "Client work", hex: "#3366FF" });
    expectWriteHeaders(calls[0]!.headers, "key-0001");
    expect(result.structuredContent).toEqual({ color: client });
  });

  it("create_color refuses a hex that is not #rrggbb before calling MyDrops", async () => {
    const { result, calls } = await run("create_color", { name: "Teal-ish", hex: "teal" });
    expect(calls).toHaveLength(0);
    expect(textJson(result)).toMatchObject({ ok: false, code: "invalid_request" });
  });

  it("search and list_drops send color, a list as one comma-separated value", async () => {
    const one = await run("search", { query: "pricing", color: "red" }, { body: { results: [], mode: "keyword" } });
    expect(one.calls[0]!.query).toEqual({ q: "pricing", color: "red", limit: "10" });
    await client_close();
    const many = await run("list_drops", { color: ["red", "Client work"] }, { body: { data: [], has_more: false, next_cursor: null } });
    expect(many.calls[0]!.query).toEqual({ color: "red,Client work", limit: "20" });
  });

  it("update_drops sends color, and null takes it off", async () => {
    const set = await run("update_drops", { ids: ["d1"], color: "red" }, { body: { drops: [card("d1", { color: "red" })] } });
    expect(set.calls[0]!.body).toEqual({ ids: ["d1"], patch: { color: "red" } });
    await client_close();
    const off = await run("update_drops", { ids: ["d1"], color: null }, { body: { drops: [card("d1", { color: null })] } });
    expect(off.calls[0]!.body).toEqual({ ids: ["d1"], patch: { color: null } });
  });
});

async function client_close() {
  await client?.close();
  client = undefined;
}

// Saved views: read-only, each with the list_drops arguments that show its drops.
describe("list_views", () => {
  it("calls GET /views and answers views", async () => {
    const view = { id: "v1", name: "To read", place: "all", filters: [], sort: "saved_desc", layout: "list", list_drops: { tag: "later" }, exact: true };
    const { result, calls } = await run("list_views", {}, { body: { data: [view], has_more: false, next_cursor: null } });
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.path).toBe("/views");
    expectReadHeaders(calls[0]!.headers);
    expect(result.structuredContent).toEqual({ views: [view] });
  });

  it("is named in the instructions, with its list_drops arguments", async () => {
    const fake = fakeFetch();
    client = await connect(testContext(fake.fetch));
    expect(client.getInstructions() ?? "").toMatch(/list_views gives the saved views as list_drops arguments/);
  });
});
