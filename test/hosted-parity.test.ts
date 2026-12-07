import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { connect, fakeFetch, testContext } from "./helpers.js";

// The hosted server's tools/list, saved by `npm run fixture:hosted` (RELEASING.md refreshes it
// before every release). This package must list the same tools, field for field, so an agent
// sees the same tools whether it runs the package or connects to https://mydrops.io/mcp.
interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: unknown;
  outputSchema?: unknown;
  annotations?: unknown;
  execution?: unknown;
}
const hosted = (JSON.parse(readFileSync(new URL("./fixtures/hosted-tools.json", import.meta.url), "utf8")) as { tools: ListedTool[] }).tools;

async function listed(): Promise<ListedTool[]> {
  const client = await connect(testContext(fakeFetch().fetch));
  const { tools } = await client.listTools();
  await client.close();
  return tools as ListedTool[];
}

describe("tools/list matches the hosted server's", () => {
  it("has the same tools, in the same order", async () => {
    expect((await listed()).map((t) => t.name)).toEqual(hosted.map((t) => t.name));
  });

  for (const want of hosted) {
    describe(want.name, () => {
      it("has the same title, description, annotations and execution", async () => {
        const got = (await listed()).find((t) => t.name === want.name)!;
        expect({ title: got.title, description: got.description, annotations: got.annotations, execution: got.execution }).toEqual({
          title: want.title,
          description: want.description,
          annotations: want.annotations,
          execution: want.execution,
        });
      });

      // Each property on its own, so a failure names the field: type, bounds, default, enum
      // order, pattern and description, then required and additionalProperties.
      it("has the same input schema, field by field", async () => {
        const got = (await listed()).find((t) => t.name === want.name)!.inputSchema as Record<string, unknown>;
        const exp = want.inputSchema as Record<string, unknown>;
        const props = (s: Record<string, unknown>) => (s.properties ?? {}) as Record<string, unknown>;
        expect(Object.keys(props(got))).toEqual(Object.keys(props(exp)));
        for (const key of Object.keys(props(exp))) {
          expect({ field: key, schema: props(got)[key] }).toEqual({ field: key, schema: props(exp)[key] });
        }
        expect(got.required ?? []).toEqual(exp.required ?? []);
        expect(got.additionalProperties).toEqual(exp.additionalProperties);
        expect(got).toEqual(exp);
      });
    });
  }

  it("leaves out only the output schemas, which this package does not declare yet", async () => {
    const got = await listed();
    for (const tool of got) expect(tool.outputSchema).toBeUndefined();
    // The client fills in `_meta: undefined`; a key with no value is not a difference.
    const keys = (t: ListedTool) =>
      Object.entries(t)
        .filter(([k, v]) => k !== "outputSchema" && v !== undefined)
        .map(([k]) => k)
        .sort();
    for (const want of hosted) expect(keys(got.find((t) => t.name === want.name)!)).toEqual(keys(want));
  });
});
