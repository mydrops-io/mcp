// Saves the hosted server's tools/list to test/fixtures/hosted-tools.json, which
// test/hosted-parity.test.ts compares this package with, field by field.
// (Node 22.18 or later runs this file as it is.)
//
//   node tools/hosted-tools.ts [--url https://mydrops.io/mcp]   (MYDROPS_API_KEY set in the environment)
//
// Run it before every release (RELEASING.md): when the hosted tools changed, the parity test
// fails until this package catches up. Listing tools reads nothing from the library.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: { url: { type: "string", default: "https://mydrops.io/mcp" } } });
const key = process.env.MYDROPS_API_KEY ?? "";
if (!key) {
  console.error("Set MYDROPS_API_KEY to a MyDrops API key (Settings › Agents › API keys) and run it again.");
  process.exit(1);
}

const transport = new StreamableHTTPClientTransport(new URL(values.url!), {
  requestInit: { headers: { Authorization: `Bearer ${key}` } },
});
const client = new Client({ name: "mydrops-mcp-fixture", version: "0" });
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const file = path.join(root, "test/fixtures/hosted-tools.json");
  writeFileSync(file, `${JSON.stringify({ source: `${values.url} tools/list`, tools }, null, 2)}\n`);
  console.log(`Saved ${tools.length} tools to ${path.relative(root, file)}. Run npm test: the parity test shows what changed.`);
} catch (error) {
  // The message never holds the key: the SDK reports the status and the server's words.
  console.error(`Could not list the hosted tools: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
}
