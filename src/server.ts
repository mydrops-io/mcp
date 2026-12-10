import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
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
  fetch: tools.fetchDrop,
  list_drops: tools.listDrops,
  digest: tools.digest,
  related: tools.related,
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
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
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
        error: invalidRequest(`There is no tool named ${name}.`, `Use one of: ${[...byName.keys()].join(", ")}. Start with get_library.`),
      });
    }
    const parsed = input.safeParse(withoutRetiredInputs(name, request.params.arguments ?? {}), { reportInput: true });
    if (!parsed.success) return toResult({ ok: false, error: validationError(name, parsed.error) });
    return toResult(await run(ctx, parsed.data as never), tool.outputSchema);
  });


  return server;
}
