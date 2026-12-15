import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { invalidRequest } from "./client.js";
import type { ApiContext } from "./context.js";
import { CONTRACT, shapeTo, type JsonSchema } from "./contract.js";
import { TOOL_INPUTS, withoutRetiredInputs } from "./inputs.js";
import * as tools from "./tools.js";
import type { Outcome } from "./tools.js";
import { validationError } from "./validation.js";
import { SERVER_NAME, VERSION } from "./version.js";

/** The hosted server's instructions, from the contract. */
export const INSTRUCTIONS = CONTRACT.instructions;

/**
 * The result for an Outcome. A success is its JSON in structuredContent and, the same, as text, cut
 * down to the tool's output schema so it carries only the contract's fields. An error is
 * isError with the text "Error: <message>", then its JSON on the next line, and no
 * structuredContent: MCP clients check structuredContent against the tool's output schema even on
 * an error, and would answer "does not match the output schema" instead of the error and its fix.
 */
export function toResult(outcome: Outcome, output?: JsonSchema): CallToolResult {
  if (!outcome.ok) {
    return { isError: true, content: [{ type: "text", text: `Error: ${outcome.error.message}\n${JSON.stringify(outcome.error)}` }] };
  }
  const value = shapeTo(output, outcome.value) as Record<string, unknown>;
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
}

type Run = (ctx: ApiContext, args: never) => Promise<Outcome>;

/** Each contract tool's call over the REST API (tools.ts). */
const RUN: Readonly<Record<string, Run>> = {
  search: tools.search,
  ask: tools.ask,
  fetch: tools.fetchDrop,
  list_drops: tools.listDrops,
  digest: tools.digest,
  related: tools.related,
  get_context: tools.getContext,
  get_profile: tools.getProfile,
  get_library: tools.getLibrary,
  save: tools.save,
  upload_file: tools.uploadFile,
  update_drops: tools.updateDrops,
  delete_drops: tools.deleteDrops,
  manage_projects: tools.manageProjects,
  manage_categories: tools.manageCategories,
  list_colors: tools.listColors,
  create_color: tools.createColor,
  list_views: tools.listViews,
  edit_drop: tools.editDrop,
  history: tools.history,
  restore_revision: tools.restoreRevision,
};

/** The MCP server with the contract's MyDrops tools, bound to one key. */
export function createServer(ctx: ApiContext): Server {
  const server = new Server(
    { name: SERVER_NAME, version: VERSION },
    { capabilities: { tools: {}, resources: {}, prompts: {} }, instructions: INSTRUCTIONS },
  );
  const byName = new Map(CONTRACT.tools.map((tool) => [tool.name, tool]));

  // tools/list is the contract as it is: the same names, titles, descriptions, schemas and hints.
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: CONTRACT.tools }) as never);

  // tools/call checks inputs here, so a bad input answers as every other failure does:
  // { ok: false, code: "invalid_request", ..., fix }, never bare text.
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const tool = byName.get(name);
    const run = RUN[name];
    const input = TOOL_INPUTS[name];
    if (!tool || !run || !input) {
      return toResult({
        ok: false,
        error: invalidRequest(`There is no tool named ${name}.`, `Use one of: ${[...byName.keys()].join(", ")}. Start with get_context for a new task. Use get_library for categories, projects and tags.`),
      });
    }
    const parsed = input.safeParse(withoutRetiredInputs(name, request.params.arguments ?? {}), { reportInput: true });
    if (!parsed.success) return toResult({ ok: false, error: validationError(name, parsed.error) });
    return toResult(await run(ctx, parsed.data as never), tool.outputSchema);
  });

  // The profile and "From your library" as resources, and the profile as a prompt, as the hosted
  // server serves them (resources/list and prompts/list are the contract's). They read
  // GET /profile and GET /resurface; a failure is a protocol error with the message and its fix,
  // since resources and prompts have no isError result.
  const read = async (run: () => Promise<Outcome>) => {
    const out = await run();
    if (!out.ok) throw new McpError(ErrorCode.InvalidRequest, `${out.error.message}${out.error.fix ? ` Fix: ${String(out.error.fix)}` : ""}`);
    return out.value;
  };
  const profile = async () => {
    const value = await read(() => tools.getProfile(ctx));
    return { brief: String(value.brief ?? ""), off: value.status === "off" };
  };
  /** Each resource's Markdown: the profile's brief, the resurface answer's markdown, byte for byte. */
  const RESOURCE_TEXT: Readonly<Record<string, () => Promise<string>>> = {
    "mydrops://profile": async () => (await profile()).brief,
    "mydrops://resurface": async () => String((await read(() => tools.resurface(ctx))).markdown ?? ""),
  };
  server.setRequestHandler(ListResourcesRequestSchema, () => ({ resources: CONTRACT.resources }) as never);
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const known = CONTRACT.resources.find((r) => r.uri === request.params.uri);
    const text = known && RESOURCE_TEXT[known.uri];
    if (!known || !text) throw new McpError(ErrorCode.InvalidParams, `There is no resource ${request.params.uri}. Use one of: ${CONTRACT.resources.map((r) => r.uri).join(", ")}.`);
    return { contents: [{ uri: known.uri, mimeType: known.mimeType ?? "text/markdown", text: await text() }] };
  });
  server.setRequestHandler(ListPromptsRequestSchema, () => ({ prompts: CONTRACT.prompts }) as never);
  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (!CONTRACT.prompts.some((p) => p.name === request.params.name)) {
      throw new McpError(ErrorCode.InvalidParams, `There is no prompt ${request.params.name}. Use one of: ${CONTRACT.prompts.map((p) => p.name).join(", ")}.`);
    }
    // Turned off in Settings, AI apps: say so, and nothing else (as the hosted server does).
    const got = await profile();
    const text = got.off
      ? "I turned my MyDrops profile off, so there's nothing to load."
      : `Here is my profile from MyDrops. Keep it in mind for this conversation.\n\n${got.brief}`;
    return { messages: [{ role: "user" as const, content: { type: "text" as const, text } }] };
  });

  return server;
}
