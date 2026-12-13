// The tool contract this package serves (tools.contract.json): the hosted server's instructions,
// tools/list and error fixes, made from its source by the MyDrops codebase.
// (Node 22.18 or later runs this file as it is.)
//
//   node tools/contract.ts --from <the codebase's tools.contract.json>
//       copies the codebase's file here; then npm test shows what this package must change.
//   node tools/contract.ts --check [--url https://mydrops.io/mcp]   (MYDROPS_API_KEY set in the environment)
//       lists the live server's tools and says whether they are the contract's, tool for tool.
//
// RELEASING.md runs both before every release. Listing tools reads nothing from the library.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "tools.contract.json");
const { values } = parseArgs({
  options: { from: { type: "string" }, check: { type: "boolean", default: false }, url: { type: "string", default: "https://mydrops.io/mcp" } },
});

if (values.from) {
  const text = readFileSync(path.resolve(values.from), "utf8");
  const contract = JSON.parse(text) as { instructions?: unknown; tools?: unknown; errors?: unknown };
  if (typeof contract.instructions !== "string" || !Array.isArray(contract.tools) || typeof contract.errors !== "object") {
    console.error(`${values.from} is not a tool contract: it needs instructions, tools and errors.`);
    process.exit(1);
  }
  writeFileSync(file, text);
  console.log(`Copied ${contract.tools.length} tools to tools.contract.json. Run npm test: it shows what this package must change.`);
} else if (values.check) {
  const key = process.env.MYDROPS_API_KEY ?? "";
  if (!key) {
    console.error("Set MYDROPS_API_KEY to a MyDrops API key (Settings › AI apps › API keys) and run it again.");
    process.exit(1);
  }
  const want = (JSON.parse(readFileSync(file, "utf8")) as { tools: { name: string }[] }).tools;
  const client = new Client({ name: "mydrops-mcp-contract", version: "0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(values.url!), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
    const live = JSON.parse(JSON.stringify((await client.listTools()).tools)) as { name: string }[];
    const differs = [...new Set([...live, ...want].map((t) => t.name))].filter(
      (name) => !isDeepStrictEqual(live.find((t) => t.name === name), want.find((t) => t.name === name)),
    );
    if (differs.length) {
      console.error(`The live tools differ from tools.contract.json in: ${differs.join(", ")}. Copy the codebase's contract of the deployed commit with --from.`);
      process.exitCode = 1;
    } else {
      console.log(`The live server lists the contract's ${want.length} tools.`);
    }
  } catch (error) {
    // The message never holds the key: the SDK reports the status and the server's words.
    console.error(`Could not list the hosted tools: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
  }
} else {
  console.error("Use --from <codebase contract file> to copy it, or --check to compare the live server with it.");
  process.exit(1);
}
