import { readFileSync } from "node:fs";

/**
 * The MyDrops tool contract: the hosted server's instructions and tools/list, made from its source
 * by the MyDrops codebase and copied to tools.contract.json at this package's root
 * (`npm run contract:update`). This server lists exactly these tools, so an agent sees the same
 * tools here as at https://mydrops.io/mcp. The file ships in the package; src/ and dist/ both sit
 * one folder below it.
 */
export interface ContractTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: JsonSchema & { type: "object" };
  outputSchema?: JsonSchema & { type: "object" };
  annotations?: Record<string, unknown>;
  execution?: Record<string, unknown>;
}

export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  additionalProperties?: boolean | JsonSchema;
  [key: string]: unknown;
}

export interface Contract {
  instructions: string;
  tools: ContractTool[];
  /** resources/list and prompts/list, as the hosted server lists them. */
  resources: { name: string; uri: string; title?: string; description?: string; mimeType?: string }[];
  prompts: { name: string; title?: string; description?: string }[];
  /** Each error code's HTTP status, whether to retry, and the hosted server's fix. */
  errors: Record<string, { status: number; retryable: boolean; fix: string }>;
}

export const CONTRACT = JSON.parse(readFileSync(new URL("../tools.contract.json", import.meta.url), "utf8")) as Contract;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A value cut down to what its schema lists: an object keeps only the properties the schema names
 * (when it sets additionalProperties false), each cut down in turn, and so does every item of a
 * list. REST answers can carry fields the tool doesn't (a card's app_url in a fetch's metadata);
 * the tool answers only its own.
 */
export function shapeTo(schema: JsonSchema | undefined, value: unknown): unknown {
  if (!schema) return value;
  if (schema.anyOf) {
    // The branch whose type the value has: an object branch for an object, and so on.
    const branch = schema.anyOf.find((s) =>
      value === null ? s.type === "null" : Array.isArray(value) ? s.type === "array" : isObject(value) ? s.type === "object" : s.type !== "object" && s.type !== "array",
    );
    return shapeTo(branch, value);
  }
  if (Array.isArray(value)) return schema.items ? value.map((item) => shapeTo(schema.items, item)) : value;
  if (!isObject(value) || !schema.properties) return value;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    const known = schema.properties[key];
    if (known) out[key] = shapeTo(known, field);
    else if (schema.additionalProperties !== false) out[key] = field;
  }
  return out;
}
