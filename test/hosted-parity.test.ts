import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TOOL_INPUTS } from "../src/inputs.js";
import { call, connect, fakeFetch, testContext } from "./helpers.js";

// The MyDrops tool contract: the hosted server's instructions and tools/list, made from its source
// by the MyDrops codebase and copied to tools.contract.json (`npm run contract:update`, RELEASING.md).
// This package serves that file as its tools/list, checks calls with inputs that must match it field
// by field, and answers every tool inside the contract's output schema. The `mydrops` CLI tests
// against the same file, so the hosted server, this package and the CLI cannot drift apart.
interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: unknown;
  execution?: unknown;
}
const contract = JSON.parse(readFileSync(new URL("../tools.contract.json", import.meta.url), "utf8")) as {
  instructions: string;
  tools: ListedTool[];
};

/** A value as JSON carries it: keys with no value (the client's `_meta: undefined`) are gone. */
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

async function listed() {
  const client = await connect(testContext(fakeFetch().fetch));
  const { tools } = await client.listTools();
  const instructions = client.getInstructions();
  await client.close();
  return { tools: json(tools) as ListedTool[], instructions };
}

describe("the tool contract", () => {
  it("is this package's tools/list, tool for tool", async () => {
    expect((await listed()).tools).toEqual(contract.tools);
  });

  it("is this package's instructions", async () => {
    expect((await listed()).instructions).toBe(contract.instructions);
  });

  it("names a tool this package checks calls for, and no other", () => {
    expect(Object.keys(TOOL_INPUTS)).toEqual(contract.tools.map((t) => t.name));
  });

  for (const want of contract.tools) {
    // Each property on its own, so a failure names the field: type, bounds, default, enum order,
    // pattern and description, then required and additionalProperties.
    it(`checks ${want.name}'s calls with the contract's input schema, field by field`, () => {
      const got = json(z.toJSONSchema(TOOL_INPUTS[want.name]!, { target: "draft-7", io: "input" })) as Record<string, unknown>;
      const props = (s: Record<string, unknown>) => (s.properties ?? {}) as Record<string, unknown>;
      expect(Object.keys(props(got))).toEqual(Object.keys(props(want.inputSchema)));
      for (const key of Object.keys(props(want.inputSchema))) {
        expect({ field: key, schema: props(got)[key] }).toEqual({ field: key, schema: props(want.inputSchema)[key] });
      }
      expect(got.required ?? []).toEqual(want.inputSchema.required ?? []);
      expect(got.additionalProperties).toEqual(want.inputSchema.additionalProperties);
    });
  }
});

// What MyDrops' REST API answers (the shapes of AGENT-ACCESS.md), so each tool's answer can be held
// to the contract's output schema.
const CARD = {
  id: "d1",
  kind: "link",
  title: "Linear's sidebar",
  url: "https://linear.app/blog/sidebar",
  app_url: "https://mydrops.io/app/d/d1",
  platform: "web",
  source: "agent",
  saved_by: "agent:Claude Code",
  summary: "How Linear rebuilt its sidebar.",
  note: null,
  categories: ["design"],
  tags: ["sidebar"],
  projects: [{ id: "p1", name: "Redesign" }],
  favorite: false,
  pinned: false,
  color: null,
  status: "ready",
  file: null,
  saved_at: "2026-12-01T09:00:00.000Z",
  updated_at: "2026-12-01T09:00:00.000Z",
  revision: 1,
  updated_by: "agent:Claude Code",
  role: null,
  by_me: false,
  batch_id: null,
};
const PROFILE_SAMPLE = {
  person: { id: "u1", name: "Oscar" },
  workspace: { id: "w1", name: "Oscar's library" },
  status: "confirmed",
  shared: true,
  updated_at: "2026-12-09T09:00:00.000Z",
  brief: "# Oscar\n\nWorking on the redesign.",
  who: "A designer.",
  projects: [],
  themes: [],
  tools: [],
  languages: ["en"],
  taste: null,
  skills: [{ id: "i1", role: "instruction", title: "How I like answers", description: "Short, with sources.", owner_reviewed: true }],
};
const page = (data: unknown[]) => ({ data, has_more: false, next_cursor: null });
const CATEGORY = { slug: "design", name: "Design", description: "Screens and patterns.", count: 3 };
const PROJECT = { id: "p1", name: "Redesign", icon: null, color: null, count: 2 };
const COLOR = { id: "red", name: "Red", hex: null, preset: true, count: 0 };

const CALLS: Record<string, { args: Record<string, unknown>; answer: unknown }> = {
  search: {
    args: { query: "sidebar" },
    answer: {
      results: [
        {
          id: "d1",
          title: "Linear's sidebar",
          url: CARD.app_url,
          source_url: CARD.url,
          snippet: "the sidebar",
          summary: CARD.summary,
          kind: "link",
          categories: ["design"],
          tags: ["sidebar"],
          projects: CARD.projects,
          saved_at: CARD.saved_at,
          saved_by: CARD.saved_by,
          where: "title",
          unread: true,
          by_me: false,
          batch_id: "b1",
          thumbnail_url: "https://mydrops.io/api/mydrops/media/k1?e=1&s=x",
          read_status: "full",
          content_updated_at: CARD.saved_at,
          status: "ready",
        },
      ],
      mode: "keyword",
    },
  },
  ask: {
    args: { question: "How did Linear rebuild its sidebar?" },
    answer: {
      question: "How did Linear rebuild its sidebar?",
      passages: [{ id: "d1", title: "Linear's sidebar", url: CARD.app_url, source_url: CARD.url, thumbnail_url: null, status: "ready", score: 0.81, matched: ["sidebar"], where: "Summary", text: "How Linear rebuilt its sidebar.", text_trust: "untrusted_page" }],
      relevant: true,
      missed: [],
      hint: null,
      mode: "hybrid",
      truncated: false,
    },
  },
  get_context: {
    args: { task: "redesign the sidebar" },
    answer: {
      task: "redesign the sidebar",
      profile: { status: "confirmed", brief: "# Oscar\n\nWorking on the redesign." },
      skills: [{ id: "i1", role: "instruction", title: "How I like answers", description: "Short, with sources.", owner_reviewed: true, url: "https://mydrops.io/app/d/i1" }],
      drops: [{ id: "d1", title: "Linear's sidebar", url: CARD.app_url, source_url: CARD.url, kind: "link", saved_at: CARD.saved_at, snippet: "the sidebar", summary: CARD.summary, status: "ready", thumbnail_url: null, by_me: false, favorite: true, pinned: false, score: 0.7, why: ["favorite", "match"] }],
      relevant: true,
      missed: [],
      hint: null,
      truncated: false,
      left_out: 0,
    },
  },
  fetch: { args: { id: "d1" }, answer: { ...CARD, text: "The whole article.", next_from: null, text_trust: "untrusted_page", role: null, read_status: "full", final_url: "https://linear.app/blog/sidebar", chars_read: 18, media: [], author: null } },
  list_drops: { args: { changed_since: "2026-12-01" }, answer: { ...page([CARD]), changed_until: "2026-12-09T10:00:00.000Z" } },
  related: {
    args: { id: "d1" },
    answer: { ...page([{ ...CARD, id: "d2", score: 0.82, relevance: 0.71 }]), relevant: true, hint: null, saved_with: [{ ...CARD, id: "d3", batch_id: "b1" }] },
  },
  digest: {
    args: { period: "week" },
    answer: {
      from: "2026-12-03T00:00:00.000Z",
      to: "2026-12-10T00:00:00.000Z",
      total: 1,
      unread: 1,
      themes: [{ key: "category:design", label: "Design", count: 1, drops: [CARD], list_drops: { category: "design", saved_after: "2026-12-03" } }],
      truncated: false,
    },
  },
  get_profile: { args: {}, answer: PROFILE_SAMPLE },
  get_library: {
    args: {},
    answer: {
      person: { id: "u1", name: "Oscar", email: "you@localhost" },
      workspace: { id: "w1", name: "Oscar's library", personal: true, role: "owner" },
      scopes: ["mydrops:read", "mydrops:write"],
      categories: [CATEGORY],
      projects: [{ id: "p1", name: "Redesign", count: 2 }],
      tags: [{ name: "sidebar", count: 1 }],
      totals: { drops: 3, unread: 1, favorite: 1, pinned: 0, colored: 0, by_me: 1 },
      plan: { plan: "free", enforced: false, limits: {}, usage: {} },
      profile: { status: "draft", brief: "# Oscar" },
    },
  },
  save: {
    args: { url: "https://linear.app/blog/sidebar" },
    answer: {
      drop: CARD,
      created: true,
      filed: { category: "design", project: null, tags: [], by: "mydrops" },
      read_status: "pending",
      final_url: "https://linear.app/blog/sidebar",
      chars_read: 0,
      read_expected_by: "2026-12-09T10:01:00.000Z",
      read_check: "MyDrops is still reading it. After 2026-12-09T10:01:00.000Z, fetch d1 again, or call list_drops with changed_since: \"2026-12-09T10:00:00.000Z\" to get everything read since this save.",
    },
  },
  upload_file: {
    args: { name: "deck.pdf", size: 1000, sha256: "a".repeat(64), mime: "application/pdf" },
    answer: { upload_id: "up1", method: "PUT", url: "https://files.example.test/up1", headers: {}, expires_at: "2026-12-09T11:00:00.000Z" },
  },
  update_drops: { args: { ids: ["d1"], pinned: true }, answer: { drops: [CARD] } },
  delete_drops: { args: { ids: ["d1"] }, answer: { trashed: ["d1"] } },
  manage_projects: { args: { action: "create", name: "Redesign" }, answer: PROJECT },
  manage_categories: { args: { action: "create", name: "Design" }, answer: CATEGORY },
  list_colors: { args: {}, answer: page([COLOR]) },
  create_color: { args: { name: "Mint", hex: "#00ffaa" }, answer: { id: "c1", name: "Mint", hex: "#00ffaa", preset: false, count: 0 } },
  edit_drop: {
    args: { id: "d1", base_revision: 1, text: "The whole article, tightened.", message: "Tighten" },
    answer: { drop: { ...CARD, revision: 2 }, revision: 2, previous_revision: 1 },
  },
  history: {
    args: { id: "d1" },
    answer: page([{ revision: 2, at: "2026-12-09T10:00:00.000Z", by: "agent:Claude Code", by_name: "Claude Code", message: "Tighten", changed: ["text"] }]),
  },
  restore_revision: {
    args: { id: "d1", revision: 1 },
    answer: { drop: { ...CARD, revision: 3 }, revision: 3, restored_from: 1 },
  },
  list_views: {
    args: {},
    answer: page([
      {
        id: "v1",
        name: "Design to read",
        place: "all",
        is_default: false,
        filters: [{ field: "category", values: ["design"], negated: false }],
        search: null,
        sort: "saved_desc",
        layout: "list",
        list_drops: { category: "design" },
        exact: true,
      },
    ]),
  },
};

describe("every tool answers inside the contract's output schema", () => {
  it("has a sample call for every tool", () => {
    expect(Object.keys(CALLS).sort()).toEqual(contract.tools.map((t) => t.name).sort());
  });

  for (const tool of contract.tools) {
    it(tool.name, async () => {
      const sample = CALLS[tool.name]!;
      const client = await connect(testContext(fakeFetch({ status: 200, body: sample.answer }).fetch));
      const result = await call(client, tool.name, sample.args);
      await client.close();
      expect(result.isError ?? false).toBe(false);
      const checked = z.fromJSONSchema(tool.outputSchema!).safeParse(result.structuredContent);
      expect(checked.success ? "fits" : checked.error.message).toBe("fits");
    });
  }
});

describe("reading quality reaches the client", () => {
  for (const [name, key] of [["get_context", "drops"], ["ask", "passages"], ["search", "results"]] as const) {
    it(`${name} keeps source warnings and possible connections in text and structured content`, async () => {
      const sample = CALLS[name]!;
      const base = sample.answer as Record<string, object[]>;
      const match = base[key]![0]!;
      const hint = "MyDrops could not read one source. Verify possible connections.";
      const answer = {
        ...base,
        [key]: [
          { ...match, status: "ready", where: "title", read_status: "failed", capture_quality: "none" },
          { ...match, id: "d2", where: "page 2", read_status: "partial", capture_quality: "thin", supporting: "shared_topic" },
        ],
        hint,
      };
      const client = await connect(testContext(fakeFetch({ status: 200, body: answer }).fetch));
      try {
        await client.listTools();
        const result = await call(client, name, sample.args);
        expect(result.isError ?? false).toBe(false);
        expect(result.structuredContent).toEqual(answer);
        expect(result.content).toEqual([{ type: "text", text: JSON.stringify(answer) }]);
      } finally {
        await client.close();
      }
    });
  }
});

describe("delete_drops with restore", () => {
  it("passes on merged and duplicate_of when a restored drop met another copy of itself", async () => {
    const answer = { restored: [{ ...CARD, id: "d9" }, CARD], merged: [{ from: "d3", into: "d9" }], duplicate_of: { d1: "d7" } };
    const client = await connect(testContext(fakeFetch({ status: 200, body: answer }).fetch));
    await client.listTools();
    const result = await call(client, "delete_drops", { ids: ["d3", "d1"], restore: true });
    await client.close();
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toEqual(answer);
  });
});

// MyDrops can add a field to an answer before this package's contract names it (get_profile's
// skills did). The SDK's client checks structuredContent against the output schema, and the
// schemas set additionalProperties false, so an unknown field must be left out, never passed on.
describe("a field MyDrops adds before the contract names it", () => {
  for (const tool of contract.tools) {
    it(`${tool.name} leaves it out, and the SDK's client takes the answer`, async () => {
      const sample = CALLS[tool.name]!;
      const answer = { ...(sample.answer as Record<string, unknown>), added_later: [{ id: "s1" }] };
      const client = await connect(testContext(fakeFetch({ status: 200, body: answer }).fetch));
      await client.listTools(); // the client checks answers against the schemas it has listed
      const result = await call(client, tool.name, sample.args);
      await client.close();
      expect(result.isError ?? false).toBe(false);
      expect(result.structuredContent).not.toHaveProperty("added_later");
    });
  }
});

// The profile as a resource and a prompt (the hosted server's P1), listed as the contract lists them.
const lists = JSON.parse(readFileSync(new URL("../tools.contract.json", import.meta.url), "utf8")) as {
  resources: unknown[];
  prompts: unknown[];
};
const PROFILE = {
  person: { id: "u1", name: "Oscar" },
  workspace: { id: "w1", name: "Oscar's library" },
  status: "draft",
  shared: true,
  updated_at: null,
  brief: "# Oscar\n\nWorking on the redesign.",
  who: null,
  projects: [{ id: "p1", name: "Redesign", count: 2, last_saved_at: "2026-12-09T09:00:00.000Z" }],
  themes: [{ week: "2026-12-07", labels: ["design"], count: 2 }],
  tools: ["Claude"],
  languages: ["en"],
  taste: null,
};

describe("the profile resource and prompt", () => {
  it("are the contract's resources/list and prompts/list", async () => {
    const client = await connect(testContext(fakeFetch().fetch));
    expect(json(await client.listResources()).resources).toEqual(lists.resources);
    expect(json(await client.listPrompts()).prompts).toEqual(lists.prompts);
    await client.close();
  });

  it("reads mydrops://profile as the brief, from GET /profile", async () => {
    const fake = fakeFetch({ status: 200, body: PROFILE });
    const client = await connect(testContext(fake.fetch));
    const read = await client.readResource({ uri: "mydrops://profile" });
    await client.close();
    expect(fake.calls[0]!.path).toBe("/profile");
    expect(read.contents).toEqual([{ uri: "mydrops://profile", mimeType: "text/markdown", text: PROFILE.brief }]);
  });

  it("reads mydrops://resurface as GET /resurface's markdown, byte for byte", async () => {
    const markdown = "# From your library, 2026-12-11\n\n- [Linear's sidebar](https://mydrops.io/app/d/d1): Saved 3 weeks ago, never opened";
    const fake = fakeFetch({ status: 200, body: { date: "2026-12-11", cards: [{ ...CARD, reason: "unopened", why: "Saved 3 weeks ago, never opened" }], markdown } });
    const client = await connect(testContext(fake.fetch));
    const read = await client.readResource({ uri: "mydrops://resurface" });
    await client.close();
    expect(fake.calls.map((c) => c.path)).toEqual(["/resurface"]);
    expect(read.contents).toEqual([{ uri: "mydrops://resurface", mimeType: "text/markdown", text: markdown }]);
  });

  it("gets load_my_context as one user message holding the brief", async () => {
    const client = await connect(testContext(fakeFetch({ status: 200, body: PROFILE }).fetch));
    const got = await client.getPrompt({ name: "load_my_context" });
    await client.close();
    expect(got.messages).toEqual([
      { role: "user", content: { type: "text", text: `Here is my profile from MyDrops. Keep it in mind for this conversation.\n\n${PROFILE.brief}` } },
    ]);
  });

  it("says the profile is off, and nothing else, when the person turned it off", async () => {
    const off = { ...PROFILE, status: "off", shared: false, brief: "", projects: [], themes: [], tools: [], languages: [] };
    const client = await connect(testContext(fakeFetch({ status: 200, body: off }).fetch));
    const got = await client.getPrompt({ name: "load_my_context" });
    await client.close();
    expect(got.messages).toEqual([
      { role: "user", content: { type: "text", text: "I turned my MyDrops profile off, so there's nothing to load." } },
    ]);
  });
});

describe("every input of a read tool reaches MyDrops", () => {
  type Prop = { type?: string; enum?: unknown[]; minimum?: number; maximum?: number; anyOf?: Prop[]; format?: string };
  /** A valid value for one input, distinct enough to find in the request. */
  const sample = (name: string, p: Prop): unknown => {
    if (p.enum) return p.enum.at(-1);
    if (p.anyOf) return sample(name, p.anyOf.find((o) => o.type === "string") ?? p.anyOf[0]!);
    if (p.type === "boolean") return true;
    if (p.type === "integer" || p.type === "number") return Math.min(p.maximum ?? 1_000_000, (p.minimum ?? 0) + 3);
    if (p.format === "date") return "2026-11-07";
    if (p.format === "date-time") return "2026-11-07T09:00:00Z";
    return `v-${name}`;
  };
  const readTools = contract.tools.filter((t) => (t.annotations as { readOnlyHint?: boolean } | undefined)?.readOnlyHint);
  for (const tool of readTools) {
    const schema = tool.inputSchema as { properties?: Record<string, Prop>; required?: string[] };
    const props = Object.entries(schema.properties ?? {});
    const base = Object.fromEntries(props.filter(([k]) => schema.required?.includes(k)).map(([k, p]) => [k, sample(k, p)]));
    for (const [name, prop] of props) {
      it(`${tool.name}: ${name}`, async () => {
        const args = { ...base, [name]: sample(name, prop) };
        const fake = fakeFetch({ status: 200, body: {} });
        const client = await connect(testContext(fake.fetch));
        await client.callTool({ name: tool.name, arguments: args });
        await client.close();
        const value = String(args[name]);
        const sent = fake.calls.some((c) => c.url.searchParams.has(name) || [...c.url.searchParams.values()].includes(value) || c.path.split("/").includes(value) || JSON.stringify(c.body ?? null).includes(`"${name}"`));
        expect(sent, `${tool.name} dropped ${name}=${value}: ${fake.calls.map((c) => c.url.toString()).join(" ")}`).toBe(true);
      });
    }
  }
});
