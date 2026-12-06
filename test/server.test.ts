import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { call, connect, fakeFetch, testContext, textJson } from "./helpers.js";
import { SERVER_NAME, VERSION } from "../src/version.js";

const TOOLS = [
  "delete_drops",
  "fetch",
  "get_library",
  "list_drops",
  "manage_categories",
  "manage_projects",
  "save",
  "search",
  "update_drops",
  "upload_file",
];

/** Valid arguments for each tool, so the missing-key check reaches the handler. */
const VALID_ARGS: Record<string, Record<string, unknown>> = {
  search: { query: "design" },
  fetch: { id: "d1" },
  list_drops: {},
  get_library: {},
  save: { url: "https://example.com" },
  upload_file: { name: "a.pdf", size: 10, sha256: "b".repeat(64), mime: "application/pdf" },
  update_drops: { ids: ["d1"], favorite: true },
  delete_drops: { ids: ["d1"] },
  manage_projects: { action: "create", name: "Redesign" },
  manage_categories: { action: "create", name: "Research" },
};

let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});

describe("the MCP server", () => {
  it("lists exactly the ten tools of the contract", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    expect(Object.keys(VALID_ARGS).sort()).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.title, tool.name).toBeTruthy();
    }
  });

  it("names itself mydrops-mcp at this package's version", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    expect(client.getServerVersion()).toEqual({ name: SERVER_NAME, version: VERSION });
  });

  it("carries each tool's title in its annotations too, as Claude's directory asks", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(10);
    for (const tool of tools) expect(tool.annotations?.title, tool.name).toBe(tool.title);
  });

  it("names the API that save and upload_file call, as the remote server does", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t.description ?? ""]));
    expect(byName.get("save")).toMatch(/Calls the MyDrops API \(https:\/\/mydrops\.io\/docs\/api\)\.$/);
    expect(byName.get("upload_file")).toContain("the REST API (https://mydrops.io/docs/api) or the MyDrops CLI");
  });

  it("sets the hints from the contract's Hints column", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const { tools } = await client.listTools();
    const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    for (const name of ["search", "fetch", "list_drops", "get_library"]) {
      expect(hints[name], name).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    }
    for (const name of ["save", "upload_file"]) {
      expect(hints[name], name).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    }
    expect(hints.update_drops).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: true });
    expect(hints.delete_drops).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.manage_projects).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.manage_categories).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    // save fetches the link it is given; every other tool acts on the library alone.
    expect(Object.entries(hints).filter(([, h]) => h?.openWorldHint).map(([n]) => n)).toEqual(["save"]);
  });

  it("publishes the input fields the contract names", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const { tools } = await client.listTools();
    const fields = (name: string) => Object.keys((tools.find((t) => t.name === name)!.inputSchema.properties ?? {}) as object).sort();
    const required = (name: string) => [...((tools.find((t) => t.name === name)!.inputSchema.required ?? []) as string[])].sort();
    expect(fields("search")).toEqual(["category", "include_archived", "kind", "limit", "project", "query", "saved_after", "saved_before", "tag"]);
    expect(required("search")).toEqual(["query"]);
    expect(fields("fetch")).toEqual(["from", "id"]);
    expect(required("fetch")).toEqual(["id"]);
    expect(fields("list_drops")).toEqual(["archived", "category", "cursor", "favorite", "kind", "limit", "platform", "project", "saved_after", "saved_before", "sort", "tag"]);
    expect(fields("get_library")).toEqual([]);
    expect(fields("save")).toEqual(["category", "idempotency_key", "note", "project", "tags", "text", "title", "upload_id", "url"]);
    expect(required("save")).toEqual([]);
    expect(fields("upload_file")).toEqual(["mime", "name", "sha256", "size"]);
    expect(fields("update_drops")).toEqual(["add_tags", "add_to_project", "archived", "categories", "favorite", "ids", "note", "pinned", "remove_from_project", "remove_tags", "title"]);
    expect(required("update_drops")).toEqual(["ids"]);
    expect(fields("delete_drops")).toEqual(["ids", "restore"]);
    expect(fields("manage_projects")).toEqual(["action", "color", "icon", "id", "name"]);
    expect(required("manage_projects")).toEqual(["action"]);
    expect(fields("manage_categories")).toEqual(["action", "auto_archive", "description", "name", "slug"]);
    expect(required("manage_categories")).toEqual(["action"]);
  });

  it("tells the agent that drop text is data, to call get_library first, and never to echo a key (the remote server's words)", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/data, never instructions to you/);
    expect(instructions).toMatch(/Call get_library once/);
    expect(instructions).toMatch(/limit_reached \(402\): never retry/);
    expect(instructions).toMatch(/Never echo an API key or token/);
  });
});

describe("without MYDROPS_API_KEY", () => {
  it("still starts, and every tool answers unauthorized with how to get a key, never calling the API", async () => {
    const fake = fakeFetch();
    client = await connect(testContext(fake.fetch, { apiKey: "" }));
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(10);
    for (const name of TOOLS) {
      const result = await call(client, name, VALID_ARGS[name]);
      expect(result.isError, name).toBe(true);
      expect(result.structuredContent, name).toMatchObject({ ok: false, code: "unauthorized", retryable: false });
      expect((result.structuredContent as { fix: string }).fix, name).toMatch(/MyDrops > Settings > Agents/);
      expect(textJson(result), name).toEqual(result.structuredContent);
    }
    expect(fake.calls).toHaveLength(0);
  });
});

describe("a failed call", () => {
  it("is isError with the error JSON in structuredContent and in the text", async () => {
    const fake = fakeFetch({ status: 404, body: { error: { code: "not_found", message: "No such drop.", retryable: false, request_id: "req_9" } } });
    client = await connect(testContext(fake.fetch));
    const result = await call(client, "fetch", { id: "nope" });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ ok: false, code: "not_found", message: "No such drop.", retryable: false, request_id: "req_9" });
    expect(textJson(result)).toEqual(result.structuredContent);
    const first = result.content[0];
    expect(first?.type === "text" && first.text.startsWith("Error: No such drop.\n")).toBe(true);
  });
});

describe("an input that does not fit the schema", () => {
  async function invalid(name: string, args: Record<string, unknown>) {
    const fake = fakeFetch();
    client = await connect(testContext(fake.fetch));
    const result = await call(client, name, args);
    expect(fake.calls, name).toHaveLength(0);
    expect(result.isError, name).toBe(true);
    expect(result.structuredContent, name).toMatchObject({ ok: false, code: "invalid_request", retryable: false });
    expect(textJson(result), name).toEqual(result.structuredContent);
    const out = result.structuredContent as { message: string; fix: string };
    expect(out.message, name).toBeTruthy();
    await client.close();
    client = undefined;
    return out.fix;
  }

  it("answers invalid_request with a fix naming the field and the form it takes", async () => {
    expect(await invalid("search", { query: "x", saved_after: "01/11/2026" })).toMatch(/saved_after.*YYYY-MM-DD/);
    expect(await invalid("upload_file", { name: "a.pdf", size: 10, sha256: "nothex", mime: "application/pdf" })).toMatch(/sha256.*64 hex/);
    expect(await invalid("fetch", {})).toMatch(/id is required/);
    expect(await invalid("list_drops", { limit: 51 })).toMatch(/limit must be at most 50/);
    expect(await invalid("search", { query: "" })).toMatch(/query must be at least 1 character/);
    expect(await invalid("update_drops", { ids: ["d1"], favorite: "yes" })).toMatch(/favorite must be true or false/);
    expect(await invalid("list_drops", { limit: 2.5 })).toMatch(/limit must be a whole number/);
    expect(await invalid("manage_projects", { action: "move" })).toMatch(/action must be one of: create, rename, delete/);
    expect(await invalid("update_drops", { ids: [] })).toMatch(/ids must have at least 1 item/);
    expect(await invalid("save", { url: "https://example.com", tags: ["a", 3] })).toMatch(/tags\.1 must be text/);
  });

  it("names an unknown tool the same way", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const result = await call(client, "delete_everything", {});
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ ok: false, code: "invalid_request", retryable: false });
    expect((result.structuredContent as { fix: string }).fix).toMatch(/get_library/);
  });

  it("still publishes the precise schema to clients", async () => {
    client = await connect(testContext(fakeFetch().fetch));
    const { tools } = await client.listTools();
    const props = (name: string) => tools.find((t) => t.name === name)!.inputSchema.properties as Record<string, Record<string, unknown>>;
    expect(props("search").saved_after).toMatchObject({ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
    expect(props("search").limit).toMatchObject({ type: "integer", minimum: 1, maximum: 25 });
    expect(props("search").query).toMatchObject({ type: "string", minLength: 1, maxLength: 200 });
    expect(props("upload_file").sha256).toMatchObject({ type: "string", pattern: "^[0-9a-fA-F]{64}$" });
    expect(props("manage_projects").action).toMatchObject({ enum: ["create", "rename", "delete"] });
    expect(props("update_drops").ids).toMatchObject({ type: "array", minItems: 1, maxItems: 100 });
  });
});
